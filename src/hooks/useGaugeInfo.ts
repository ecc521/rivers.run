import { useEffect, useState } from "react";
import { FLOW_API_URL } from "../services/api";
import type { GaugeInfo } from "../utils/gaugeInfo";

const memo = new Map<string, GaugeInfo | null>();

/**
 * Loads one gauge's USGS details when its page opens, so they never add to the
 * flow data every visitor downloads. The service worker keeps the response for
 * offline use; failures leave the details hidden.
 */
export function useGaugeInfo(gaugeId: string | undefined): GaugeInfo | null {
  const [info, setInfo] = useState<GaugeInfo | null>(() => (gaugeId && memo.get(gaugeId)) || null);

  useEffect(() => {
    if (!gaugeId) {
      setInfo(null);
      return;
    }
    if (memo.has(gaugeId)) {
      setInfo(memo.get(gaugeId) ?? null);
      return;
    }
    setInfo(null);
    let cancelled = false;
    fetch(`${FLOW_API_URL}/gauge-info?gauge=${encodeURIComponent(gaugeId)}`)
      .then(res => (res.ok ? res.json() : null))
      .catch(() => null)
      .then((data: GaugeInfo | null) => {
        const valid = data && typeof data === "object" && data.id === gaugeId ? data : null;
        if (valid) memo.set(gaugeId, valid);
        if (!cancelled) setInfo(valid);
      });
    return () => {
      cancelled = true;
    };
  }, [gaugeId]);

  return info;
}
