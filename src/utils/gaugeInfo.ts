import type { GaugeReading, RiverData } from "../types/River";

/** USGS reference details from the flow API's /gauge-info route. */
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
  peak?: { cfs: number; date: string; years: number; firstYear: number };
  /** [p10, p25, p50, p75, p90] of daily mean flow or stage, keyed "MM-DD". */
  normals?: { unit: "cfs" | "ft"; years: number; days: Record<string, (number | null)[]> };
}

export type NormalClass = "muchBelow" | "below" | "normal" | "above" | "muchAbove";

export interface NormalComparison {
  value: number;
  unit: "cfs" | "ft";
  /** "MM-DD" the percentiles are for. */
  day: string;
  time: number;
  years: number;
  p10: number | null;
  p25: number | null;
  median: number | null;
  p75: number | null;
  p90: number | null;
  verdict: NormalClass;
}

const CFS_PER_CMS = 1 / 0.0283168;
const FT_PER_M = 1 / 0.3048;

/** The gauge a page's details describe: the gauge itself, or a river's primary USGS gauge. */
export function detailsGaugeId(river: Pick<RiverData, "gauges">): string | undefined {
  const gauges = river.gauges ?? [];
  const usgs = gauges.filter(g => g.id?.startsWith("USGS:"));
  return (usgs.find(g => g.isPrimary) ?? usgs[0])?.id;
}

const dayKey = (time: number) => {
  const d = new Date(time);
  return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function observedValue(r: GaugeReading, unit: "cfs" | "ft"): number | undefined {
  if (unit === "cfs") return r.cfs ?? (r.cms != null ? r.cms * CFS_PER_CMS : undefined);
  return r.ft ?? (r.m != null ? r.m * FT_PER_M : undefined);
}

/**
 * Classifies the newest observed reading against the percentiles for its day of
 * year, using USGS's bands: below the 10th percentile is much below normal, 10th
 * to 24th below, 25th to 75th normal, 76th to 90th above, over the 90th much above.
 */
export function compareToNormal(info: GaugeInfo, readings: GaugeReading[] | undefined): NormalComparison | null {
  const normals = info.normals;
  if (!normals || !readings?.length) return null;
  for (let i = readings.length - 1; i >= 0; i--) {
    const r = readings[i];
    if (r.isForecast) continue;
    const value = observedValue(r, normals.unit);
    if (value == null || !Number.isFinite(value)) continue;
    let day = dayKey(r.dateTime);
    if (!normals.days[day] && day === "02-29") day = "02-28";
    const p = normals.days[day];
    if (!p) return null;
    const [p10, p25, median, p75, p90] = p;
    return { value, unit: normals.unit, day, time: r.dateTime, years: normals.years, p10, p25, median, p75, p90, verdict: classify(value, p) };
  }
  return null;
}

function classify(value: number, [p10, p25, , p75, p90]: (number | null)[]): NormalClass {
  if (p10 != null && value < p10) return "muchBelow";
  if (p25 != null && value < p25) return "below";
  if (p90 != null && value > p90) return "muchAbove";
  if (p75 != null && value > p75) return "above";
  return "normal";
}

/** Whole numbers above 100, else up to two significant decimals. */
export function roundForDisplay(v: number): number {
  if (Math.abs(v) >= 100) return Math.round(v);
  if (Math.abs(v) >= 10) return Math.round(v * 10) / 10;
  return Math.round(v * 100) / 100;
}

export function usgsSitePageUrl(gaugeId: string): string {
  return `https://waterdata.usgs.gov/monitoring-location/USGS-${gaugeId.replace(/^USGS:/, "")}/`;
}
