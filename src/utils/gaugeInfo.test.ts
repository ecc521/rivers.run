import { describe, it, expect } from "vitest";
import { compareToNormal, detailsGaugeId, roundForDisplay, type GaugeInfo } from "./gaugeInfo";
import type { GaugeReading } from "../types/River";

const info: GaugeInfo = {
  id: "USGS:03081500",
  fetchedAt: 0,
  normals: {
    unit: "cfs",
    years: 18,
    days: {
      "12-10": [682, 981, 1600, 3340, 5150],
      "02-28": [100, 200, 300, 400, 500],
    },
  },
};

const at = (month: number, day: number) => new Date(2026, month - 1, day, 9, 15).getTime();
const reading = (cfs: number, time = at(12, 10), extra: Partial<GaugeReading> = {}): GaugeReading => ({ dateTime: time, cfs, ...extra });

describe("compareToNormal", () => {
  it.each([
    [500, "muchBelow"],
    [900, "below"],
    [981, "normal"],
    [1600, "normal"],
    [3340, "normal"],
    [4000, "above"],
    [6000, "muchAbove"],
  ])("classifies %s cfs on Dec 10 as %s", (cfs, verdict) => {
    const c = compareToNormal(info, [reading(cfs)]);
    expect(c?.verdict).toBe(verdict);
    expect(c?.median).toBe(1600);
    expect(c?.day).toBe("12-10");
  });

  it("uses the newest observed reading and skips forecast rows", () => {
    const c = compareToNormal(info, [reading(500), reading(1600), reading(9999, at(12, 10), { isForecast: true })]);
    expect(c?.value).toBe(1600);
  });

  it("reads metric-only readings in cfs", () => {
    const c = compareToNormal(info, [{ dateTime: at(12, 10), cms: 45.3 }]);
    expect(c?.value).toBeCloseTo(1600, -1);
  });

  it("uses Feb 28 for Feb 29 when USGS has no leap-day value", () => {
    const c = compareToNormal(info, [reading(450, new Date(2028, 1, 29, 12).getTime())]);
    expect(c?.day).toBe("02-28");
    expect(c?.verdict).toBe("above");
  });

  it("returns null without normals, readings or a matching day", () => {
    expect(compareToNormal({ id: "USGS:1", fetchedAt: 0 }, [reading(1)])).toBeNull();
    expect(compareToNormal(info, [])).toBeNull();
    expect(compareToNormal(info, [reading(1, at(7, 4))])).toBeNull();
  });
});

describe("detailsGaugeId", () => {
  it("prefers the primary USGS gauge and ignores other agencies", () => {
    expect(detailsGaugeId({ gauges: [{ id: "NWS:OHPP1", isPrimary: true }, { id: "USGS:1" }, { id: "USGS:2", isPrimary: true }] })).toBe("USGS:2");
    expect(detailsGaugeId({ gauges: [{ id: "NWS:OHPP1", isPrimary: true }, { id: "USGS:1" }] })).toBe("USGS:1");
    expect(detailsGaugeId({ gauges: [{ id: "EC:02KF005" }] })).toBeUndefined();
  });
});

describe("roundForDisplay", () => {
  it("rounds by magnitude", () => {
    expect(roundForDisplay(1599.6)).toBe(1600);
    expect(roundForDisplay(45.34)).toBe(45.3);
    expect(roundForDisplay(4.236)).toBe(4.24);
  });
});
