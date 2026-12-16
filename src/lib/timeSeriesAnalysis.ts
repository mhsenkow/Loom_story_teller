// Chart analysis operates on the displayed, aggregated series, after filtering.
// Each numerical method is self-contained so its executed code can be inspected.
import type { ChartRecommendation } from "./recommendations";
import { parseNaiveUtc } from "./chartTime";

export interface AnalysisPoint { x: number; y: number }
export interface AnalysisEvent { id: string; label: string; start: string; end: string; visible: boolean }
/** Inspectable forecasts. None is best for every series. */
export type ForecastMethod = "naive" | "line" | "holt" | "seasonal";

export const FORECAST_METHOD_LABEL: Record<ForecastMethod, string> = {
  naive: "Last value",
  line: "Straight line",
  holt: "Recent trend",
  seasonal: "Repeat the cycle",
};

export interface TimeSeriesAnalysis {
  scope: string;
  /**
   * `horizon` counts plotted intervals. A story preset may give `horizonMonths` instead: the
   * renderer folds long monthly series into years, so "24 months" must not become 24 years.
   */
  forecast?: { enabled: boolean; horizon: number; horizonMonths?: number; method?: ForecastMethod; season?: number };
  anomaly?: { enabled: boolean; window: number; threshold: number };
  events?: AnalysisEvent[];
}

export function analysisScope(chart: ChartRecommendation): string {
  return JSON.stringify([chart.id, chart.kind, chart.xField, chart.yField, chart.yAggregate, chart.colorField, chart.rowField]);
}

export function eventsAvailable(chart: ChartRecommendation | null): boolean {
  if (!chart) return false;
  return chart.kind === "line" || chart.kind === "area" || chart.kind === "bar";
}

export function analysisUnavailable(chart: ChartRecommendation | null): string | null {
  if (!chart || chart.kind !== "line") return "Choose a line chart with a date or numeric X axis to add analysis.";
  if (chart.colorField || chart.rowField || chart.shapeField || chart.emojiField || chart.y2Field || chart.comparePrevious)
    return "Use a single series: remove color, split, shape, and comparison fields first.";
  if (chart.rollingWindow || chart.seriesNormalize || (chart.yScale && chart.yScale !== "linear"))
    return "Use an unnormalized series with a linear Y axis for this first draft.";
  return null;
}

export interface ForecastResult {
  points: { x: number; y: number; lower: number; upper: number }[];
  anchor: AnalysisPoint;
  step: number;
  observations: number;
  method: ForecastMethod;
  holt?: { alpha: number; beta: number; phi: number };
}

function prepareForecast(input: AnalysisPoint[], horizon: number) {
  const points = input.filter(p => Number.isFinite(p.x) && Number.isFinite(p.y)).sort((a, b) => a.x - b.x);
  if (points.length < 8 || !Number.isInteger(horizon) || horizon < 1 || horizon > 50) return null;
  const n = points.length;
  const gaps = points.slice(1).map((p, i) => p.x - points[i].x).filter(g => g > 0).sort((a, b) => a - b);
  if (gaps.length !== n - 1) return null;
  const step = gaps[Math.floor(gaps.length / 2)];
  const last = points[n - 1];
  return { points, step, last, n };
}

function finishForecast(method: ForecastMethod, prepared: NonNullable<ReturnType<typeof prepareForecast>>, points: ForecastResult["points"]): ForecastResult | null {
  if (points.some(p => ![p.x, p.y, p.lower, p.upper].every(Number.isFinite))) return null;
  return { points, anchor: prepared.last, step: prepared.step, observations: prepared.n, method };
}

/** Repeat the latest point. The band widens like a random walk. */
export function forecastNaive(input: AnalysisPoint[], horizon: number) {
  const prepared = prepareForecast(input, horizon);
  if (!prepared) return null;
  const { points, step, last, n } = prepared;
  const diffs = points.slice(1).map((p, i) => p.y - points[i].y);
  const sigma = Math.sqrt(diffs.reduce((a, d) => a + d * d, 0) / (n - 1));
  const forecast = Array.from({ length: horizon }, (_, i) => {
    const h = i + 1;
    const spread = 1.96 * sigma * Math.sqrt(h);
    return { x: last.x + step * h, y: last.y, lower: last.y - spread, upper: last.y + spread };
  });
  return finishForecast("naive", prepared, forecast);
}

/** One slope through the whole history. Approximate 95% prediction interval; no seasonality. */
export function forecastLine(input: AnalysisPoint[], horizon: number) {
  const prepared = prepareForecast(input, horizon);
  if (!prepared) return null;
  const { points, step, last, n } = prepared;
  const origin = points[0].x;
  const xs = points.map(p => (p.x - origin) / step);
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = points.reduce((a, p) => a + p.y, 0) / n;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  if (sxx === 0) return null;
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (points[i].y - my), 0) / sxx;
  const predict = (x: number) => my + slope * (x - mx);
  const sigma = Math.sqrt(points.reduce((a, p, i) => a + (p.y - predict(xs[i])) ** 2, 0) / (n - 2));
  const forecast = Array.from({ length: horizon }, (_, i) => {
    const x = last.x + step * (i + 1);
    const t = (x - origin) / step;
    const y = predict(t);
    const spread = 1.96 * sigma * Math.sqrt(1 + 1 / n + (t - mx) ** 2 / sxx);
    return { x, y, lower: y - spread, upper: y + spread };
  });
  return finishForecast("line", prepared, forecast);
}

/** Damped-trend Holt smoothing (zero-alloc grid search over alpha, beta, phi for min 1-step MSE). */
export function forecastHolt(input: AnalysisPoint[], horizon: number) {
  const prepared = prepareForecast(input, horizon);
  if (!prepared) return null;
  const { points, step, last } = prepared;
  const n = points.length;
  const alphas = [0.25, 0.5, 0.75];
  const betas = [0.1, 0.25];
  const phis = [0.85, 0.95, 1.0];

  let bestSse = Infinity;
  let bestLevel = points[0].y;
  let bestTrend = points[1].y - points[0].y;
  let bestPhi = 0.95;
  let bestAlpha = alphas[0]!;
  let bestBeta = betas[0]!;

  for (const alpha of alphas) {
    for (const beta of betas) {
      for (const phi of phis) {
        let level = points[0].y;
        let trend = points[1].y - points[0].y;
        let sse = 0;
        for (let i = 1; i < n; i++) {
          const oneStep = level + phi * trend;
          const err = points[i].y - oneStep;
          sse += err * err;
          if (sse >= bestSse) break;
          const nextLevel = alpha * points[i].y + (1 - alpha) * oneStep;
          trend = beta * (nextLevel - level) + (1 - beta) * phi * trend;
          level = nextLevel;
        }
        if (sse < bestSse) {
          bestSse = sse;
          bestLevel = level;
          bestTrend = trend;
          bestPhi = phi;
          bestAlpha = alpha;
          bestBeta = beta;
        }
      }
    }
  }

  const sigma = Math.sqrt(bestSse / Math.max(1, n - 2));
  const forecast = Array.from({ length: horizon }, (_, i) => {
    const h = i + 1;
    // Sum of geometric damping: phi + phi^2 + ... + phi^h
    const dampSum =
      Math.abs(1 - bestPhi) < 1e-6
        ? h
        : (bestPhi * (1 - Math.pow(bestPhi, h))) / (1 - bestPhi);
    const y = bestLevel + dampSum * bestTrend;
    const spread = 1.96 * sigma * Math.sqrt(h);
    return { x: last.x + step * h, y, lower: y - spread, upper: y + spread };
  });
  const result = finishForecast("holt", prepared, forecast);
  if (result) result.holt = { alpha: bestAlpha, beta: bestBeta, phi: bestPhi };
  return result;
}

/** Copy the last cycle forward. A wrong season length invents a rhythm. */
export function forecastSeasonal(input: AnalysisPoint[], horizon: number, season: number) {
  const prepared = prepareForecast(input, horizon);
  if (!prepared || !Number.isInteger(season) || season < 2 || season > 24 || prepared.n <= season) return null;
  const { points, step, last, n } = prepared;
  const diffs: number[] = [];
  for (let i = season; i < n; i++) diffs.push(points[i].y - points[i - season].y);
  const sigma = Math.sqrt(diffs.reduce((a, d) => a + d * d, 0) / diffs.length);
  const forecast = Array.from({ length: horizon }, (_, i) => {
    const h = i + 1;
    const y = points[n - season + ((h - 1) % season)].y;
    const spread = 1.96 * sigma * Math.sqrt(Math.ceil(h / season));
    return { x: last.x + step * h, y, lower: y - spread, upper: y + spread };
  });
  return finishForecast("seasonal", prepared, forecast);
}

export function forecastSeries(input: AnalysisPoint[], horizon: number, method: ForecastMethod = "line", season = 12) {
  if (method === "naive") return forecastNaive(input, horizon);
  if (method === "holt") return forecastHolt(input, horizon);
  if (method === "seasonal") return forecastSeasonal(input, horizon, season);
  return forecastLine(input, horizon);
}

/** Trailing median/MAD: the candidate never contributes to its own baseline. */
export function detectSeriesAnomalies(points: AnalysisPoint[], window: number, threshold: number) {
  if (!Number.isInteger(window) || window < 5 || window > 50 || !Number.isFinite(threshold) || threshold < 1 || threshold > 6) return [];
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  };
  const result: (AnalysisPoint & { baseline: number; score: number })[] = [];
  for (let i = window; i < points.length; i++) {
    const values = points.slice(i - window, i).map(p => p.y);
    if (!values.every(Number.isFinite) || !Number.isFinite(points[i].y)) continue;
    const baseline = median(values);
    const mad = median(values.map(v => Math.abs(v - baseline)));
    const deviation = Math.abs(points[i].y - baseline);
    const tolerance = Math.max(1, Math.abs(baseline)) * 1e-9;
    const score = mad > tolerance ? 0.67448975 * deviation / mad : deviation > tolerance ? Infinity : 0;
    if (score > threshold) result.push({ ...points[i], baseline, score });
  }
  return result;
}

export function eventPosition(value: string, kind: "number" | "time" | "band"): number | null {
  if (!value.trim() || kind === "band") return null;
  // Time axes read zoneless cells as UTC (chartAxes → parseNaiveUtc); events must too,
  // or "2026-10-18 10:00" / "10/18/2026" land hours off the matching data point.
  const n = kind === "time" ? parseNaiveUtc(value) : Number(value);
  return Number.isFinite(n) ? n : null;
}

// ---- Calendar-aware forecasting -----------------------------------------------------
// Months are 28–31 days, so a monthly series on month starts has no single millisecond step:
// the preview refused it as "irregular" and the overlay stepped in median-gap milliseconds,
// drifting off month starts. Monthly, quarterly and yearly series step in whole months instead.

const DAY_MS = 86_400_000;

/** UTC midnight on the 1st → year * 12 + month; anything else → null. */
export function calendarMonthIndex(ms: number): number | null {
  if (!Number.isFinite(ms) || ms % DAY_MS !== 0) return null;
  const d = new Date(ms);
  return d.getUTCDate() === 1 ? d.getUTCFullYear() * 12 + d.getUTCMonth() : null;
}

const monthStartMs = (index: number) => Date.UTC(Math.floor(index / 12), ((index % 12) + 12) % 12, 1);

/** Month-start points whose month gaps are all equal (1 = monthly, 3 = quarterly, 12 = yearly), else null. */
export function calendarStepMonths(points: AnalysisPoint[]): number | null {
  if (points.length < 2) return null;
  const idx = points.map((p) => calendarMonthIndex(p.x));
  if (idx.some((i) => i == null)) return null;
  const gaps = idx.slice(1).map((m, i) => m! - idx[i]!);
  return gaps.every((g) => g > 0 && g === gaps[0]) ? gaps[0]! : null;
}

/** forecastSeries on month-start series in whole-month steps; other series unchanged. */
export function forecastCalendar(input: AnalysisPoint[], horizon: number, method: ForecastMethod = "line", season = 12): ForecastResult | null {
  const points = input.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)).sort((a, b) => a.x - b.x);
  const idx = points.map((p) => calendarMonthIndex(p.x));
  if (points.length < 2 || idx.some((i) => i == null)) return forecastSeries(input, horizon, method, season);
  const result = forecastSeries(points.map((p, i) => ({ x: idx[i]!, y: p.y })), horizon, method, season);
  if (!result) return null;
  return {
    ...result,
    anchor: { x: monthStartMs(result.anchor.x), y: result.anchor.y },
    step: result.step * 30.436875 * DAY_MS,
    points: result.points.map((p) => ({ ...p, x: monthStartMs(p.x) })),
  };
}
