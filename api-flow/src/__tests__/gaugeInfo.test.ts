import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
    getGaugeInfo, parseNormals, parsePeaks, resetGaugeInfoState,
    GaugeInfoUnavailable, GAUGE_INFO_MAX_AGE_MS, MIN_RATE_REMAINING, type GaugeInfo,
} from "../services/gaugeInfo";

const day = (mmdd: string, values: string[], sample = 18) => ({
    time_of_year: mmdd, time_of_year_type: "day_of_year", values,
    percentiles: ["5", "10", "25", "50", "75", "90", "95"], sample_count: sample,
});

const normalsBody = {
    features: [{ properties: { data: [{ values: [
        day("12-10", ["nan", "682", "981", "1600", "3340", "5150", "nan"]),
        day("12-11", ["nan", "nan", "nan", "nan", "nan", "nan", "nan"]),
        { time_of_year: "12", time_of_year_type: "month_of_year", values: ["1"], percentiles: ["50"] },
    ] }] } }],
};

const peaksBody = { features: [
    { properties: { value: "54200", time: "1937-04-26", water_year: 1937 } },
    { properties: { value: "82100", time: "1936-03-18", water_year: 1936 } },
    { properties: { value: "30100", time: "2004-09-18", water_year: 2004 } },
] };

const locationBody = { properties: {
    monitoring_location_name: "Youghiogheny River at Ohiopyle, PA", site_type: "Stream",
    county_name: "Fayette County", state_name: "Pennsylvania", drainage_area: "1062.0",
    altitude: "1164.2", vertical_datum: "NAVD88", hydrologic_unit_code: "050200060902",
} };

function json(body: unknown, remaining = 3000, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { "x-ratelimit-remaining": String(remaining) } });
}

function usgsFetch(remaining = 3000) {
    return vi.fn(async (url: string) => {
        if (url.includes("/monitoring-locations/")) return json(locationBody, remaining);
        if (url.includes("observationNormals")) return json(url.includes("00060") ? normalsBody : {}, remaining);
        if (url.includes("/peaks/")) return json(peaksBody, remaining);
        if (url.includes("/hydrologic-unit-codes/")) return json({ features: [{ properties: { hydrologic_unit_name: "Youghiogheny" } }] }, remaining);
        return json({}, remaining, 404);
    });
}

function storage(initial: Record<string, unknown> = {}) {
    const objects = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]));
    return {
        objects,
        get: vi.fn(async (key: string) => (objects.has(key) ? { json: async () => JSON.parse(objects.get(key)!) } : null)),
        put: vi.fn(async (key: string, body: string) => { objects.set(key, body); }),
    } as any;
}

describe("gauge info parsing", () => {
    it("keeps the 10th to 90th percentiles per day and drops empty days and monthly rows", () => {
        expect(parseNormals(normalsBody, "cfs")).toEqual({ unit: "cfs", years: 18, days: { "12-10": [682, 981, 1600, 3340, 5150] } });
        expect(parseNormals({}, "cfs")).toBeUndefined();
    });

    it("finds the record annual peak and the span of years", () => {
        expect(parsePeaks(peaksBody)).toEqual({ cfs: 82100, date: "1936-03-18", years: 3, firstYear: 1936 });
        expect(parsePeaks({ features: [] })).toBeUndefined();
    });
});

describe("getGaugeInfo", () => {
    beforeEach(() => resetGaugeInfoState());
    afterEach(() => vi.unstubAllGlobals());

    it("fetches from USGS once, stores the result, then serves it from R2", async () => {
        const fetchMock = usgsFetch();
        vi.stubGlobal("fetch", fetchMock);
        const env = { FLOW_STORAGE: storage() };

        const info = await getGaugeInfo("03081500", env);
        expect(info).toMatchObject({
            id: "USGS:03081500", county: "Fayette County", state: "Pennsylvania", drainageAreaSqMi: 1062,
            elevationFt: 1164.2, watershed: { code: "05020006", name: "Youghiogheny" },
            peak: { cfs: 82100, date: "1936-03-18" }, normals: { unit: "cfs" },
        });
        expect(env.FLOW_STORAGE.put).toHaveBeenCalledWith("gauge-info/v1/03081500.json", expect.any(String), expect.anything());

        const calls = fetchMock.mock.calls.length;
        await getGaugeInfo("03081500", env);
        expect(fetchMock.mock.calls.length).toBe(calls);
    });

    it("falls back to stage percentiles when a site has no flow statistics", async () => {
        const fetchMock = vi.fn(async (url: string) => {
            if (url.includes("observationNormals")) return json(url.includes("00065") ? normalsBody : {});
            if (url.includes("/monitoring-locations/")) return json(locationBody);
            return json({ features: [] });
        });
        vi.stubGlobal("fetch", fetchMock);
        const info = await getGaugeInfo("03081500", { FLOW_STORAGE: storage() });
        expect(info.normals?.unit).toBe("ft");
        expect(info.peak).toBeUndefined();
    });

    it("serves the stored copy when a refresh fails", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => json({}, 3000, 500)));
        const old: GaugeInfo = { id: "USGS:03081500", fetchedAt: Date.now() - GAUGE_INFO_MAX_AGE_MS - 1, county: "Fayette County" };
        const info = await getGaugeInfo("03081500", { FLOW_STORAGE: storage({ "gauge-info/v1/03081500.json": old }) });
        expect(info.county).toBe("Fayette County");
    });

    it("stops fetching new gauges when the shared USGS budget runs low", async () => {
        const fetchMock = usgsFetch(MIN_RATE_REMAINING - 1);
        vi.stubGlobal("fetch", fetchMock);
        await getGaugeInfo("03081500", { FLOW_STORAGE: storage() });
        const calls = fetchMock.mock.calls.length;
        await expect(getGaugeInfo("01646500", { FLOW_STORAGE: storage() })).rejects.toThrow(/budget/);
        expect(fetchMock.mock.calls.length).toBe(calls);
    });

    it("rejects ids that are not USGS site numbers and sites USGS does not know", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => json({}, 3000, 404)));
        await expect(getGaugeInfo("../etc", { FLOW_STORAGE: storage() })).rejects.toBeInstanceOf(GaugeInfoUnavailable);
        await expect(getGaugeInfo("99999999", { FLOW_STORAGE: storage() })).rejects.toBeInstanceOf(GaugeInfoUnavailable);
    });
});
