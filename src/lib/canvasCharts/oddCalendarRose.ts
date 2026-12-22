// =================================================================
// Loom — Odd chart family: calendar heatmap & nightingale rose
// =================================================================
import { fitTextEllipsis } from "../chartLayout";
import { aggregateAxisTitle, formatDataValue, niceTicks } from "../chartAxes";
import { categoryIndex, inkOn, inkTint, rampColor, sequentialStops, withAlpha } from "../chartInk";
import { toNum, groupSum, agg } from "../oddChartsRec";
import { sortCategoryEntries } from "./bar";
import {
  type OddEnv,
  oddFont,
  hitRect,
  hitArc,
  firstRowIndex,
  fieldName,
  basePlot,
  legendEntriesFor,
  drawPanelLegend,
  layoutFooter,
  plotAboveFooter,
} from "./oddShared";
const DAY_MS = 86_400_000;

/** Epoch ms for a date-ish cell (Date, ISO / date string, epoch s or ms); NaN otherwise. */
function toTime(v: unknown): number {
  if (v instanceof Date) return v.getTime();
  if (typeof v === "bigint") v = Number(v);
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return NaN;
    // Bare years (1990) and small counts aren't instants.
    if (Math.abs(v) < 1e9) return NaN;
    return Math.abs(v) < 1e11 ? v * 1000 : v;
  }
  if (typeof v === "string" && v.trim() !== "") {
    const t = Date.parse(v.trim().replace(" ", "T"));
    return Number.isFinite(t) ? t : NaN;
  }
  return NaN;
}

const WEEKDAY_SHORT = ["Mon", "", "Wed", "", "Fri", "", ""];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function drawCalendar(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number) {
  if (xi < 0) return "Calendar needs a date column";
  const how = env.opts.yAggregate ?? (yi >= 0 ? "sum" : "count");
  const byDay = new Map<number, { vals: number[]; ri: number }>();
  for (let i = 0; i < rows.length; i++) {
    const t = toTime(rows[i]![xi]);
    if (!Number.isFinite(t)) continue;
    const day = Math.floor(t / DAY_MS);
    let d = byDay.get(day);
    if (!d) {
      d = { vals: [], ri: i };
      byDay.set(day, d);
    }
    const v = yi >= 0 && how !== "count" ? toNum(rows[i]![yi]) : 1;
    if (Number.isFinite(v)) d.vals.push(v);
  }
  if (byDay.size < 2) return "Calendar heatmap needs dates on at least two days";
  const days = [...byDay.keys()].sort((a, b) => a - b);
  let last = days[days.length - 1]!;
  let first = days[0]!;
  // At most a year of weeks — keep the most recent stretch.
  const maxDays = 7 * 53 - 1;
  const clipped = last - first > maxDays;
  if (clipped) first = last - maxDays;
  // Week columns start on Monday (1970-01-01 was a Thursday → +3).
  const dow = (d: number) => (((d + 3) % 7) + 7) % 7;
  const start = first - dow(first);
  last = Math.max(last, first);
  const weeks = Math.floor((last - start) / 7) + 1;
  const values = new Map<number, number>();
  for (const [d, g] of byDay) if (d >= first && g.vals.length) values.set(d, agg(g.vals, how));
  const vs = [...values.values()];
  if (!vs.length) return "No numeric values on those dates";
  const lo = Math.min(0, ...vs);
  const hi = Math.max(...vs);
  const { mini, ink } = env;
  const stops = sequentialStops(ink, env.opts.continuousStops);
  const colorAt = (t: number) => rampColor(stops, 0.12 + 0.88 * t);
  const measure = aggregateAxisTitle(how, fieldName(env, yi) || null);
  const footer = layoutFooter(ctx, env, {
    ramp: { min: lo, max: hi, colorAt, title: `${measure} per day` },
    caption: clipped ? `Showing the latest 53 weeks of ${days.length} dated days` : undefined,
  });
  const { plot, footerTop } = plotAboveFooter(env, footer.height);
  const leftGutter = mini ? 0 : 30;
  const topGutter = mini ? 0 : 18;
  const pw = plot.right - plot.left - leftGutter;
  const ph = plot.bottom - plot.top - topGutter;
  const cell = Math.max(2, Math.min(pw / weeks, ph / 7, mini ? 14 : 26));
  const gridW = cell * weeks;
  const ox = plot.left + leftGutter + Math.max(0, (pw - gridW) / 2);
  const oy = plot.top + topGutter + Math.max(0, (ph - cell * 7) / 2);
  const gap = cell > 8 ? 1.5 : cell > 4 ? 0.75 : 0;
  const empty = inkTint(ink, ink.light ? 0.07 : 0.1);
  const span = hi - lo || 1;
  for (let d = first; d <= last; d++) {
    const col = Math.floor((d - start) / 7);
    const row = dow(d);
    const x = ox + col * cell + gap / 2;
    const y = oy + row * cell + gap / 2;
    const v = values.get(d);
    const fill = v == null ? empty : colorAt((v - lo) / span);
    ctx.fillStyle = v == null ? empty : withAlpha(fill, env.alpha);
    ctx.fillRect(x, y, cell - gap, cell - gap);
    if (v == null) continue;
    if (!mini && env.opts.showDataLabels && cell >= 20) {
      const txt = formatDataValue(v);
      ctx.font = oddFont(env, 9);
      if (ctx.measureText(txt).width <= cell - gap - 2) {
        ctx.fillStyle = inkOn(fill);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, x + (cell - gap) / 2, y + (cell - gap) / 2);
      }
    }
    const iso = new Date(d * DAY_MS).toISOString().slice(0, 10);
    const ri = byDay.get(d)?.ri;
    hitRect(env, x, y, cell - gap, cell - gap, ri != null ? [[xi, String(rows[ri]![xi] ?? "")]] : [], ri, {
      columns: [fieldName(env, xi), measure],
      row: [iso, v],
    });
  }
  if (mini) {
    footer.draw(footerTop);
    return;
  }
  ctx.font = oddFont(env, 10);
  ctx.fillStyle = ink.muted;
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  if (cell >= 9) WEEKDAY_SHORT.forEach((lbl, r) => lbl && ctx.fillText(lbl, ox - 5, oy + (r + 0.5) * cell));
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  let lastLabelEnd = -Infinity;
  for (let col = 0; col < weeks; col++) {
    const weekStart = start + col * 7;
    const date = new Date(Math.max(weekStart, first) * DAY_MS);
    const prev = new Date((Math.max(weekStart, first) - 7) * DAY_MS);
    if (col > 0 && date.getUTCMonth() === prev.getUTCMonth()) continue;
    const x = ox + col * cell;
    const label = date.getUTCMonth() === 0 || col === 0 ? `${MONTH_SHORT[date.getUTCMonth()]} ${date.getUTCFullYear()}` : MONTH_SHORT[date.getUTCMonth()]!;
    if (x < lastLabelEnd + 6) continue;
    ctx.fillText(label, x, oy - 4);
    lastLabelEnd = x + ctx.measureText(label).width;
  }
  footer.draw(footerTop);
}

// ---- nightingale rose -----------------------------------------------------

export function drawRose(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number) {
  if (xi < 0) return "Rose chart needs a category column";
  const how = env.opts.yAggregate ?? (yi >= 0 ? "sum" : "count");
  const cap = env.opts.topN != null ? Math.max(3, Math.min(24, Math.round(env.opts.topN))) : 12;
  const totals = sortCategoryEntries(
    groupSum(rows, xi, yi, how).filter(([, v]) => v > 0),
    env.opts.sortOrder,
    ([l]) => l,
    ([, v]) => v,
  ).slice(0, cap);
  if (!totals.length) return "Nothing positive to draw petals for";
  const stacked = ci >= 0 && ci !== xi && (how === "sum" || how === "count");
  const catIdx = categoryIndex(rows, ci);
  // Per wedge: stacked segments by color field (sum / count only — means don't stack).
  const segs = new Map<string, Map<string, number[]>>();
  if (stacked) {
    const keep = new Set(totals.map(([k]) => k));
    for (const r of rows) {
      const k = String(r[xi] ?? "");
      if (!keep.has(k)) continue;
      const c = String(r[ci]);
      const v = yi >= 0 && how !== "count" ? toNum(r[yi]) : 1;
      if (!Number.isFinite(v)) continue;
      let m = segs.get(k);
      if (!m) segs.set(k, (m = new Map()));
      let arr = m.get(c);
      if (!arr) m.set(c, (arr = []));
      arr.push(v);
    }
  }
  const { mini, ink } = env;
  const plot = basePlot(env);
  const cx = (plot.left + plot.right) / 2;
  const cy = (plot.top + plot.bottom) / 2;
  ctx.font = oddFont(env, 10);
  const labelRoom = mini ? 0 : Math.min(64, Math.max(28, Math.max(...totals.map(([l]) => ctx.measureText(l).width)) * 0.55 + 12));
  const maxR = Math.max(16, Math.min(plot.right - plot.left, plot.bottom - plot.top) / 2 - labelRoom + (mini ? 0 : env.pad * 0.4));
  const vmax = Math.max(...totals.map(([, v]) => v));
  // Area-true: radius ∝ √value, so a wedge's area reads as its share.
  const rOf = (v: number) => maxR * Math.sqrt(Math.max(0, v) / (vmax || 1));
  const slice = (Math.PI * 2) / totals.length;
  const startA = -Math.PI / 2;
  if (!mini) {
    const scale = niceTicks(0, vmax, 3, false);
    ctx.strokeStyle = inkTint(ink, ink.light ? 0.12 : 0.14);
    ctx.lineWidth = 1;
    for (const v of scale.ticks) {
      if (v <= 0 || v > vmax) continue;
      ctx.beginPath();
      ctx.arc(cx, cy, rOf(v), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  totals.forEach(([label, total], i) => {
    const a0 = startA + i * slice + (mini ? 0.01 : 0.02);
    const a1 = startA + (i + 1) * slice - (mini ? 0.01 : 0.02);
    const ri = firstRowIndex(rows, xi, label);
    const wedge = (r0: number, r1: number, fill: string) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r1, a0, a1);
      ctx.arc(cx, cy, r0, a1, a0, true);
      ctx.closePath();
      ctx.globalAlpha = Math.max(0.78, env.alpha);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = ink.bg;
      ctx.lineWidth = mini ? 0.5 : 1;
      ctx.stroke();
    };
    if (stacked) {
      const parts = [...(segs.get(label) ?? new Map()).entries()]
        .map(([c, vs]) => [c, agg(vs, how)] as [string, number])
        .filter(([, v]) => v > 0)
        .sort((a, b) => (catIdx.get(a[0]) ?? 0) - (catIdx.get(b[0]) ?? 0));
      let acc = 0;
      for (const [c, v] of parts) {
        const r0 = rOf(acc);
        acc += v;
        const r1 = rOf(acc);
        wedge(r0, r1, env.colors[(catIdx.get(c) ?? 0) % env.colors.length]!);
        hitArc(env, cx, cy, r0, r1, a0, a1, [[xi, label], [ci, c]], ri, {
          columns: [fieldName(env, xi), fieldName(env, ci), aggregateAxisTitle(how, fieldName(env, yi) || null)],
          row: [label, c, v],
        });
      }
    } else {
      wedge(0, rOf(total), env.colors[i % env.colors.length]!);
      hitArc(env, cx, cy, 0, rOf(total), a0, a1, [[xi, label]], ri, {
        columns: [fieldName(env, xi), aggregateAxisTitle(how, fieldName(env, yi) || null)],
        row: [label, total],
      });
    }
    if (mini) return;
    const am = (a0 + a1) / 2;
    const r = Math.max(rOf(total), maxR * 0.25);
    const lx = cx + Math.cos(am) * (r + 6);
    const ly = cy + Math.sin(am) * (r + 6);
    const right = Math.cos(am) >= 0;
    ctx.font = oddFont(env, 10);
    ctx.fillStyle = ink.text;
    ctx.textAlign = Math.abs(Math.cos(am)) < 0.2 ? "center" : right ? "left" : "right";
    ctx.textBaseline = Math.sin(am) > 0.6 ? "top" : Math.sin(am) < -0.6 ? "bottom" : "middle";
    const room = right ? env.w - 4 - lx : lx - 4;
    const text = env.opts.showDataLabels ? `${label} · ${formatDataValue(total)}` : label;
    ctx.fillText(fitTextEllipsis(ctx, text, Math.max(24, Math.min(room, 140))), lx, ly);
  });
  if (stacked) drawPanelLegend(ctx, env, legendEntriesFor(rows, ci, env.colors), fieldName(env, ci), plot, "top-right");
}
