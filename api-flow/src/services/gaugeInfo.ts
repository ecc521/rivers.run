import { fetchWithTimeout, DEFAULT_HEADERS } from "../utils/timeout";

/**
 * Per-gauge reference details from USGS (location, drainage area, record peak and
 * flow percentiles for each day of the year), fetched when a gauge page asks for
 * them and kept in R2 for 90 days. These change about yearly, so each gauge costs a few USGS
 * requests a season at most.
 */

const OGC_BASE = "https://api.waterdata.usgs.gov/ogcapi/v0/collections";
const STATS_BASE = "https://api.waterdata.usgs.gov/statistics/v0";
const KEY_PREFIX = "gauge-info/v1/";
export const GAUGE_INFO_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 15000;

/**
 * Below this many USGS requests left in the hour, new gauges are not fetched: the
 * key is shared with the flow ingest, which needs the headroom more.
 */
export const MIN_RATE_REMAINING = 1000;
const RATE_PAUSE_MS = 15 * 60 * 1000;

/** Percentiles kept per day of year: 10th, 25th, 50th (median), 75th, 90th. */
export const NORMAL_PERCENTILES = ["10", "25", "50", "75", "90"] as const;
type Normal = (number | null)[];

export interface GaugeInfo {
    id: string;
    fetchedAt: number;
    name?: string;
    siteType?: string;
    county?: string;
    state?: string;
    drainageAreaSqMi?: number;
    elevationFt?: number;
    elevationDatum?: string;
    watershed?: { code: string; name?: string };
    /** Largest annual peak flow on record. */
    peak?: { cfs: number; date: string; years: number; firstYear: number };
    /** Percentiles of daily mean flow (cfs) or stage (ft) for each "MM-DD". */
    normals?: { unit: "cfs" | "ft"; years: number; days: Record<string, Normal> };
}

export class GaugeInfoUnavailable extends Error {}

let rateRemaining: number | null = null;
let rateSeenAt = 0;
const inFlight = new Map<string, Promise<GaugeInfo>>();

/** For tests. */
export function resetGaugeInfoState() {
    rateRemaining = null;
    rateSeenAt = 0;
    inFlight.clear();
}

function budgetExhausted(now: number) {
    return rateRemaining !== null && rateRemaining < MIN_RATE_REMAINING && now - rateSeenAt < RATE_PAUSE_MS;
}

async function usgsJson(url: string, env: { USGS_API_KEY?: string }): Promise<any | null> {
    const headers = env.USGS_API_KEY ? { ...DEFAULT_HEADERS, "X-Api-Key": env.USGS_API_KEY } : DEFAULT_HEADERS;
    const res = await fetchWithTimeout(url, { headers }, TIMEOUT_MS);
    const remaining = Number(res.headers.get("x-ratelimit-remaining") ?? NaN);
    if (Number.isFinite(remaining)) {
        rateRemaining = remaining;
        rateSeenAt = Date.now();
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`USGS HTTP ${res.status}`);
    return res.json();
}

const num = (v: unknown): number | undefined => {
    const n = typeof v === "number" ? v : parseFloat(String(v));
    return Number.isFinite(n) ? n : undefined;
};

export function parseNormals(raw: any, unit: "cfs" | "ft"): GaugeInfo["normals"] | undefined {
    const series = raw?.features?.[0]?.properties?.data?.[0];
    const days: Record<string, Normal> = {};
    let years = 0;
    for (const v of series?.values ?? []) {
        if (v?.time_of_year_type !== "day_of_year" || !Array.isArray(v.percentiles)) continue;
        const values = NORMAL_PERCENTILES.map(p => num(v.values?.[v.percentiles.indexOf(p)]) ?? null);
        if (values.every(x => x === null)) continue;
        days[v.time_of_year] = values;
        years = Math.max(years, num(v.sample_count) ?? 0);
    }
    return Object.keys(days).length ? { unit, years, days } : undefined;
}

export function parsePeaks(raw: any): GaugeInfo["peak"] | undefined {
    let best: { cfs: number; date: string } | undefined;
    const years = new Set<number>();
    for (const f of raw?.features ?? []) {
        const p = f?.properties;
        const cfs = num(p?.value);
        const year = num(p?.water_year);
        if (year !== undefined) years.add(year);
        if (cfs !== undefined && typeof p?.time === "string" && (!best || cfs > best.cfs)) best = { cfs, date: p.time };
    }
    return best && { ...best, years: years.size, firstYear: Math.min(...years) };
}

async function fetchFromUsgs(site: string, env: { USGS_API_KEY?: string }): Promise<GaugeInfo> {
    const loc = encodeURIComponent(`USGS-${site}`);
    const normalsUrl = (param: string) =>
        `${STATS_BASE}/observationNormals?monitoring_location_id=${loc}&parameter_code=${param}&computation_type=percentile`;
    const [location, flowNormals, peaks] = await Promise.all([
        usgsJson(`${OGC_BASE}/monitoring-locations/items/${loc}?f=json`, env),
        usgsJson(normalsUrl("00060"), env),
        usgsJson(`${OGC_BASE}/peaks/items?monitoring_location_id=${loc}&parameter_code=00060&limit=1000&f=json`, env),
    ]);
    const p = location?.properties;
    if (!p) throw new GaugeInfoUnavailable(`USGS has no monitoring location ${site}`);

    let normals = parseNormals(flowNormals, "cfs");
    if (!normals) normals = parseNormals(await usgsJson(normalsUrl("00065"), env), "ft");

    const huc8 = typeof p.hydrologic_unit_code === "string" ? p.hydrologic_unit_code.slice(0, 8) : "";
    const huc = huc8 ? await usgsJson(`${OGC_BASE}/hydrologic-unit-codes/items?id=${huc8}&f=json`, env).catch(() => null) : null;

    return {
        id: `USGS:${site}`,
        fetchedAt: Date.now(),
        name: p.monitoring_location_name || undefined,
        siteType: p.site_type || undefined,
        county: p.county_name || undefined,
        state: p.state_name || undefined,
        drainageAreaSqMi: num(p.drainage_area),
        elevationFt: num(p.altitude),
        elevationDatum: p.vertical_datum || undefined,
        watershed: huc8 ? { code: huc8, name: huc?.features?.[0]?.properties?.hydrologic_unit_name || undefined } : undefined,
        peak: parsePeaks(peaks),
        normals,
    };
}

/**
 * The stored details for a USGS site, refreshed from USGS when missing or 90 days
 * old. A failed refresh serves the stored copy. Throws GaugeInfoUnavailable when
 * there is nothing to serve.
 */
export async function getGaugeInfo(site: string, env: { FLOW_STORAGE: R2Bucket; USGS_API_KEY?: string }): Promise<GaugeInfo> {
    if (!/^\d{8,15}$/.test(site)) throw new GaugeInfoUnavailable("Not a USGS site number");
    const key = `${KEY_PREFIX}${site}.json`;
    const stored = await env.FLOW_STORAGE.get(key).then(o => o?.json<GaugeInfo>()).catch(() => undefined);
    const now = Date.now();
    if (stored && now - stored.fetchedAt < GAUGE_INFO_MAX_AGE_MS) return stored;
    if (budgetExhausted(now)) {
        if (stored) return stored;
        throw new GaugeInfoUnavailable("USGS request budget is low; try again later");
    }

    let pending = inFlight.get(site);
    if (!pending) {
        pending = fetchFromUsgs(site, env).then(async info => {
            await env.FLOW_STORAGE.put(key, JSON.stringify(info), { httpMetadata: { contentType: "application/json" } });
            return info;
        }).finally(() => inFlight.delete(site));
        inFlight.set(site, pending);
    }
    try {
        return await pending;
    } catch (e) {
        if (stored) return stored;
        if (e instanceof GaugeInfoUnavailable) throw e;
        throw new GaugeInfoUnavailable(e instanceof Error ? e.message : String(e));
    }
}
