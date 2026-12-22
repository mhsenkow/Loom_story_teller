// =================================================================
// Loom — Wind rose (polar direction bins)
// =================================================================
import { formatDataValue } from "../chartAxes";
import { withAlpha } from "../chartInk";
import { agg, toNum } from "../oddChartsRec";
import {
  basePlot,
  fieldName,
  hitArc,
  oddFont,
  type OddEnv,
} from "./oddShared";

const BIN_COUNT = 16;
const DIR_LABELS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

function toDegrees(v: unknown): number {
  if (typeof v === "string") {
    const s = v.trim().toUpperCase();
    const named: Record<string, number> = {
      N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5,
      S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5,
    };
    if (s in named) return named[s]!;
  }
  const n = toNum(v);
  return Number.isFinite(n) ? ((n % 360) + 360) % 360 : NaN;
}

/** Polar direction bins (xi) with petal length from speed or count (yi). */
export function drawWindRose(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  _ci: number,
  _si: number,
): string | void {
  if (xi < 0) return "Wind rose needs a direction column";
  const how = env.opts.yAggregate ?? (yi >= 0 ? "sum" : "count");
  const bins = Array.from({ length: BIN_COUNT }, () => [] as number[]);
  for (const r of rows) {
    const deg = toDegrees(r[xi]);
    if (!Number.isFinite(deg)) continue;
    const bin = Math.min(BIN_COUNT - 1, Math.floor(deg / (360 / BIN_COUNT)));
    const v = yi >= 0 && how !== "count" ? toNum(r[yi]) : 1;
    if (Number.isFinite(v)) bins[bin]!.push(Math.abs(v));
  }
  const totals = bins.map((vs) => (vs.length ? agg(vs, how) : 0));
  const maxV = Math.max(...totals, 0);
  if (!(maxV > 0)) return "No direction values to bin";

  const { mini } = env;
  const plot = basePlot(env);
  const cx = (plot.left + plot.right) / 2;
  const cy = (plot.top + plot.bottom) / 2;
  const R = Math.min(plot.right - plot.left, plot.bottom - plot.top) * 0.42;
  const step = (Math.PI * 2) / BIN_COUNT;

  ctx.strokeStyle = withAlpha(env.ink.muted, 0.35);
  ctx.lineWidth = 1;
  for (const f of [0.33, 0.66, 1]) {
    ctx.beginPath();
    ctx.arc(cx, cy, R * f, 0, Math.PI * 2);
    ctx.stroke();
  }

  totals.forEach((v, i) => {
    if (!(v > 0)) return;
    const a0 = -Math.PI / 2 + i * step - step / 2;
    const a1 = a0 + step * 0.92;
    const r = Math.max(4, (v / maxV) * R);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, a0, a1);
    ctx.closePath();
    ctx.fillStyle = withAlpha(env.colors[i % env.colors.length]!, env.alpha);
    ctx.fill();
    hitArc(env, cx, cy, 0, r, a0, a1, [[xi, DIR_LABELS[i]!]], undefined, {
      columns: [fieldName(env, xi) || "direction", yi >= 0 ? fieldName(env, yi) : "count"],
      row: [DIR_LABELS[i]!, v],
    });
    if (!mini && env.opts.showDataLabels && r >= R * 0.25) {
      const am = (a0 + a1) / 2;
      const lx = cx + Math.cos(am) * (r * 0.72);
      const ly = cy + Math.sin(am) * (r * 0.72);
      ctx.font = oddFont(env, 9, 600);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.strokeStyle = env.ink.bg;
      ctx.lineWidth = 3;
      const lbl = formatDataValue(v);
      ctx.strokeText(lbl, lx, ly);
      ctx.fillStyle = env.ink.text;
      ctx.fillText(lbl, lx, ly);
    }
  });

  if (mini) return;
  ctx.font = oddFont(env, 9);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < BIN_COUNT; i += 2) {
    const a = -Math.PI / 2 + i * step;
    const isCardinal = i % 4 === 0;
    ctx.fillStyle = isCardinal ? env.ink.text : env.ink.muted;
    ctx.font = oddFont(env, isCardinal ? 10 : 9, isCardinal ? 600 : 400);
    ctx.fillText(DIR_LABELS[i]!, cx + Math.cos(a) * (R + 12), cy + Math.sin(a) * (R + 12));
  }
}
