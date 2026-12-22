// =================================================================
// compareMode — period-shift comparison pairs (half / YoY / MoM / WoW)
// =================================================================
// Shared by bar, area, line, and ChartReading so every chart that claims
// comparePrevious honors the user's selected ChartCompareMode honestly.
// =================================================================

import { resolveChartCompareMode, type ChartCompareMode } from "../recs/types";

export interface ComparePair {
  fromIdx: number;
  toIdx: number;
  fromKey: string;
  toKey: string;
}

export interface CompareOverlayPlan {
  /** Requested mode after resolving legacy comparePrevious boolean. */
  requested: ChartCompareMode;
  /** Mode actually used (may fall back to "half" when X keys aren't dated or lack prior period). */
  effective: ChartCompareMode;
  /** Reader-facing legend/caption label describing the actual overlay drawn. */
  label: string;
  /** Short series suffix for line charts. */
  suffix: string;
  /** Index pairs mapping an earlier bucket (fromIdx) onto a later bucket (toIdx). */
  pairs: ComparePair[];
  /** True when a calendar mode (yoy/mom/wow) fell back to half-period comparison. */
  fellBack: boolean;
}

const MS_DAY = 86_400_000;

export function compareModeLabel(mode: ChartCompareMode): string {
  switch (mode) {
    case "yoy":
      return "Year ago (YoY)";
    case "mom":
      return "Month ago (MoM)";
    case "wow":
      return "Week ago (WoW)";
    case "half":
      return "Earlier half";
    default:
      return "";
  }
}

export function compareModeSuffix(mode: ChartCompareMode): string {
  switch (mode) {
    case "yoy":
      return "YoY";
    case "mom":
      return "MoM";
    case "wow":
      return "WoW";
    case "half":
      return "earlier";
    default:
      return "";
  }
}

/** Parse ISO-ish date/month/year bucket keys to UTC ms, or null if not calendar-like. */
function parseBucketTime(key: string): number | null {
  const s = key.trim();
  if (!s) return null;
  if (/^\d{4}$/.test(s)) {
    const y = Number(s);
    if (y >= 1800 && y <= 2200) return Date.UTC(y, 0, 1);
    return null;
  }
  if (/^\d{4}-\d{2}$/.test(s)) {
    const ms = Date.parse(`${s}-01T00:00:00Z`);
    return Number.isFinite(ms) ? ms : null;
  }
  // Reject bare numeric strings like "12" or "100" that Date.parse sometimes accepts.
  if (/^[+-]?\d+(?:\.\d+)?$/.test(s)) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

function shiftCalendarMs(ms: number, mode: "yoy" | "mom" | "wow"): number {
  const d = new Date(ms);
  if (mode === "yoy") {
    return Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth(), Math.min(d.getUTCDate(), 28), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
  }
  if (mode === "mom") {
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, Math.min(d.getUTCDate(), 28), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
  }
  return ms - 7 * MS_DAY;
}

function toleranceMs(mode: "yoy" | "mom" | "wow"): number {
  if (mode === "yoy") return 45 * MS_DAY;
  if (mode === "mom") return 6 * MS_DAY;
  return 2 * MS_DAY;
}

function buildHalfPairs(keys: readonly string[]): ComparePair[] {
  const n = keys.length;
  if (n < 4) return [];
  const mid = Math.floor(n / 2);
  const out: ComparePair[] = [];
  for (let i = 0; i < mid; i++) {
    const toIdx = mid + i;
    if (toIdx >= n) break;
    out.push({ fromIdx: i, toIdx, fromKey: keys[i]!, toKey: keys[toIdx]! });
  }
  return out;
}

/**
 * Compute index pairs for a period-comparison overlay given ordered X bucket keys.
 * Calendar modes (`yoy`, `mom`, `wow`) match each bucket to its closest prior-period
 * key within tolerance; when keys aren't parseable dates or have zero calendar matches,
 * falls back cleanly to `half` with an accurate label.
 */
export function buildComparePlan(
  keys: readonly string[],
  opts?: { comparePrevious?: boolean | null; compareMode?: ChartCompareMode | null } | null,
): CompareOverlayPlan | null {
  const requested = resolveChartCompareMode(opts ?? {});
  if (requested === "off" || keys.length < 2) return null;

  if (requested !== "half") {
    const times = keys.map(parseBucketTime);
    const parsedCount = times.filter((t): t is number => t != null).length;
    if (parsedCount >= 2 && parsedCount >= Math.ceil(keys.length * 0.6)) {
      const tol = toleranceMs(requested);
      const pairs: ComparePair[] = [];
      for (let toIdx = 0; toIdx < keys.length; toIdx++) {
        const cur = times[toIdx];
        if (cur == null) continue;
        const target = shiftCalendarMs(cur, requested);
        let bestIdx = -1;
        let bestDiff = tol + 1;
        for (let fromIdx = 0; fromIdx < keys.length; fromIdx++) {
          if (fromIdx === toIdx) continue;
          const t = times[fromIdx];
          if (t == null || t >= cur) continue;
          const diff = Math.abs(t - target);
          if (diff <= tol && diff < bestDiff) {
            bestDiff = diff;
            bestIdx = fromIdx;
          }
        }
        if (bestIdx >= 0) {
          pairs.push({ fromIdx: bestIdx, toIdx, fromKey: keys[bestIdx]!, toKey: keys[toIdx]! });
        }
      }
      if (pairs.length >= 1) {
        return {
          requested,
          effective: requested,
          label: compareModeLabel(requested),
          suffix: compareModeSuffix(requested),
          pairs,
          fellBack: false,
        };
      }
    }
    // Honest fallback when data lacks a matching calendar prior period.
    const half = buildHalfPairs(keys);
    if (!half.length) return null;
    return {
      requested,
      effective: "half",
      label: `Earlier half (no ${compareModeSuffix(requested)} match)`,
      suffix: "earlier",
      pairs: half,
      fellBack: true,
    };
  }

  const half = buildHalfPairs(keys);
  if (!half.length) return null;
  return {
    requested,
    effective: "half",
    label: compareModeLabel("half"),
    suffix: compareModeSuffix("half"),
    pairs: half,
    fellBack: false,
  };
}
