import React from "react";
import { useTranslation } from "react-i18next";
import type { RiverData } from "../types/River";
import { useSettings } from "../context/SettingsContext";
import { useGaugeInfo } from "../hooks/useGaugeInfo";
import { compareToNormal, detailsGaugeId, roundForDisplay, usgsSitePageUrl, type GaugeInfo, type NormalComparison } from "../utils/gaugeInfo";

const CMS_PER_CFS = 0.0283168;
const M_PER_FT = 0.3048;
const KM2_PER_MI2 = 2.58999;

const sectionStyle: React.CSSProperties = { marginTop: "40px", paddingTop: "30px", borderTop: "1px solid var(--border)" };
const mutedStyle: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.95rem" };

/** USGS reference details and a "compared to normal" reading for a river or gauge page. */
export const GaugeDetails: React.FC<{ river: RiverData }> = ({ river }) => {
  const { t, i18n } = useTranslation();
  const { flowUnits } = useSettings();
  const gaugeId = detailsGaugeId(river);
  const info = useGaugeInfo(gaugeId);
  if (!gaugeId || !info) return null;

  const metric = flowUnits === "metric";
  const nf = (v: number) => roundForDisplay(v).toLocaleString(i18n.language);
  const flow = (v: number | null, unit: "cfs" | "ft") => {
    if (v == null) return "?";
    if (unit === "cfs") return metric ? `${nf(v * CMS_PER_CFS)} cms` : `${nf(v)} cfs`;
    return metric ? `${nf(v * M_PER_FT)} m` : `${nf(v)} ft`;
  };
  const calendarDay = (mmdd: string) =>
    new Date(2024, Number(mmdd.slice(0, 2)) - 1, Number(mmdd.slice(3))).toLocaleDateString(i18n.language, { month: "long", day: "numeric" });

  const comparison = compareToNormal(info, river.gaugeData?.[gaugeId]);
  const isOwnGauge = river.isGauge;

  return (
    <>
      {comparison && <NormalSection c={comparison} flow={flow} calendarDay={calendarDay} />}
      <section style={sectionStyle} aria-labelledby="gauge-about-heading">
        <h3 id="gauge-about-heading" style={{ marginBottom: "12px" }}>
          {isOwnGauge ? t("gaugeDetails.aboutGauge") : t("gaugeDetails.aboutRiverGauge", { name: info.name || gaugeId })}
        </h3>
        <AboutList info={info} gaugeId={gaugeId} metric={metric} nf={nf} flow={flow} />
      </section>
    </>
  );
};

const NormalSection: React.FC<{
  c: NormalComparison;
  flow: (v: number | null, unit: "cfs" | "ft") => string;
  calendarDay: (mmdd: string) => string;
}> = ({ c, flow, calendarDay }) => {
  const { t, i18n } = useTranslation();
  const day = calendarDay(c.day);
  const verdictColor: Record<NormalComparison["verdict"], string> = {
    muchBelow: "var(--flow-low, #c0392b)", below: "var(--flow-low, #e67e22)", normal: "var(--text)",
    above: "var(--flow-high, #2980b9)", muchAbove: "var(--flow-high, #1f4e9c)",
  };
  const time = new Date(c.time).toLocaleString(i18n.language, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const cells: [string, number | null][] = [
    [t("gaugeDetails.p10"), c.p10], [t("gaugeDetails.p25"), c.p25], [t("gaugeDetails.median"), c.median],
    [t("gaugeDetails.p75"), c.p75], [t("gaugeDetails.p90"), c.p90],
  ];
  return (
    <section style={sectionStyle} aria-labelledby="gauge-normal-heading">
      <h3 id="gauge-normal-heading" style={{ marginBottom: "12px" }}>{t("gaugeDetails.normalHeading")}</h3>
      <p style={{ margin: "0 0 10px" }}>
        {t("gaugeDetails.normalSummary", { value: flow(c.value, c.unit), time })}{" "}
        <strong style={{ color: verdictColor[c.verdict] }}>{t(`gaugeDetails.verdict.${c.verdict}`)}</strong>{" "}
        {t("gaugeDetails.normalForDay", { day })}
      </p>
      {c.p25 != null && c.p75 != null && (
        <p style={{ margin: "0 0 14px" }}>
          {t(c.unit === "cfs" ? "gaugeDetails.rangeFlow" : "gaugeDetails.rangeStage", {
            years: c.years, day, low: flow(c.p25, c.unit), high: flow(c.p75, c.unit), median: flow(c.median, c.unit),
          })}
        </p>
      )}
      <table style={{ borderCollapse: "collapse", fontSize: "0.95rem", width: "100%", maxWidth: "560px" }}>
        <caption style={{ ...mutedStyle, textAlign: "left", marginBottom: "6px" }}>{t("gaugeDetails.tableCaption", { day })}</caption>
        <thead>
          <tr>{cells.map(([label]) => <th key={label} style={{ textAlign: "left", padding: "4px 8px 4px 0", fontWeight: 600 }}>{label}</th>)}</tr>
        </thead>
        <tbody>
          <tr>{cells.map(([label, v]) => <td key={label} style={{ padding: "4px 8px 4px 0" }}>{flow(v, c.unit)}</td>)}</tr>
        </tbody>
      </table>
    </section>
  );
};

const AboutList: React.FC<{
  info: GaugeInfo;
  gaugeId: string;
  metric: boolean;
  nf: (v: number) => string;
  flow: (v: number | null, unit: "cfs" | "ft") => string;
}> = ({ info, gaugeId, metric, nf, flow }) => {
  const { t, i18n } = useTranslation();
  const site = gaugeId.replace(/^USGS:/, "");
  const rows: [string, React.ReactNode][] = [];
  rows.push([t("gaugeDetails.operator"), (
    <a href={usgsSitePageUrl(gaugeId)} target="_blank" rel="noopener noreferrer">{t("gaugeDetails.usgsSite", { site })}</a>
  )]);
  if (info.name) rows.push([t("gaugeDetails.stationName"), info.name]);
  const place = [info.county, info.state].filter(Boolean).join(", ");
  if (place) rows.push([t("gaugeDetails.location"), place]);
  if (info.watershed) {
    rows.push([t("gaugeDetails.watershed"), info.watershed.name
      ? t("gaugeDetails.watershedValue", { name: info.watershed.name, code: info.watershed.code })
      : `HUC ${info.watershed.code}`]);
  }
  if (info.drainageAreaSqMi != null) {
    rows.push([t("gaugeDetails.drainageArea"), metric ? `${nf(info.drainageAreaSqMi * KM2_PER_MI2)} km²` : `${nf(info.drainageAreaSqMi)} sq mi`]);
  }
  if (info.elevationFt != null) {
    const elevation = metric ? `${nf(info.elevationFt * M_PER_FT)} m` : `${nf(info.elevationFt)} ft`;
    rows.push([t("gaugeDetails.elevation"), t("gaugeDetails.elevationValue", { value: elevation })]);
  }
  if (info.peak) {
    const date = new Date(`${info.peak.date}T12:00:00`).toLocaleDateString(i18n.language, { year: "numeric", month: "long", day: "numeric" });
    rows.push([t("gaugeDetails.peak"), t("gaugeDetails.peakValue", {
      value: flow(info.peak.cfs, "cfs"), date, years: info.peak.years, first: info.peak.firstYear,
    })]);
  }

  return (
    <>
      <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "6px 18px", margin: 0 }}>
        {rows.map(([label, value]) => (
          <React.Fragment key={label}>
            <dt style={{ fontWeight: 600 }}>{label}</dt>
            <dd style={{ margin: 0 }}>{value}</dd>
          </React.Fragment>
        ))}
      </dl>
      <p style={{ ...mutedStyle, marginTop: "12px" }}>{t("gaugeDetails.source")}</p>
    </>
  );
};
