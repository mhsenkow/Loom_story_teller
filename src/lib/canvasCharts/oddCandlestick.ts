// =================================================================
// Loom — Candlestick (open/close body; whiskers when more nums exist)
// =================================================================
import { formatAxisValue, formatDataValue, niceTicks } from "../chartAxes";
import { drawAxisFieldLabels, drawAxisFrame, drawChartGrid, drawChartTicks } from "../chartLooks";
import { withAlpha } from "../chartInk";
import { toNum } from "../oddChartsRec";
import {
  basePlot,
  drawOrderedXAxis,
  fieldName,
  gridLook,
  hitRect,
  oddFont,
  orderedKeys,
  type OddEnv,
} from "./oddShared";

/** OHLC-ish candles: yi=close, si=open; whiskers from min/max of the two (or more nums). */
export function drawCandlestick(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  _ci: number,
  si: number,
): string | void {
  if (xi < 0 || yi < 0) return "Candlestick needs a time column and a close measure";
  const openI = si >= 0 ? si : -1;
  // Only pull explicit high/low columns into whiskers; never sweep unrelated numeric columns (id, year, volume).
  const highI = env.columns.findIndex((name, i) => i !== xi && i !== yi && i !== openI && /\b(high|hi|max)\b/i.test(name));
  const lowI = env.columns.findIndex((name, i) => i !== xi && i !== yi && i !== openI && i !== highI && /\b(low|lo|min)\b/i.test(name));
  const model = orderedKeys(rows, xi, env.mini ? 40 : 80, true);
  if (model.keys.length < 2) return "Candlestick needs at least two time steps";

  type Candle = { k: string; pos: number; open: number; close: number; lo: number; hi: number };
  const buckets = new Map<string, { open: number[]; close: number[]; extras: number[] }>();
  for (const r of rows) {
    const k = model.keyOf(r);
    const close = toNum(r[yi]);
    if (!Number.isFinite(close)) continue;
    let b = buckets.get(k);
    if (!b) {
      b = { open: [], close: [], extras: [] };
      buckets.set(k, b);
    }
    b.close.push(close);
    if (openI >= 0) {
      const o = toNum(r[openI]);
      if (Number.isFinite(o)) b.open.push(o);
    }
    if (highI >= 0) {
      const hv = toNum(r[highI]);
      if (Number.isFinite(hv)) b.extras.push(hv);
    }
    if (lowI >= 0) {
      const lv = toNum(r[lowI]);
      if (Number.isFinite(lv)) b.extras.push(lv);
    }
  }

  const candles: Candle[] = [];
  model.keys.forEach((k, i) => {
    const b = buckets.get(k);
    if (!b || !b.close.length) return;
    const close = b.close.reduce((a, n) => a + n, 0) / b.close.length;
    const open = b.open.length ? b.open.reduce((a, n) => a + n, 0) / b.open.length : close;
    const pool = [...b.close, ...b.open, ...b.extras];
    const lo = Math.min(...pool);
    const hi = Math.max(...pool);
    candles.push({ k, pos: model.pos[i]!, open, close, lo, hi });
  });
  if (candles.length < 2) return "Candlestick needs at least two candles";

  const { mini, ink } = env;
  const ymin = Math.min(...candles.map((c) => c.lo));
  const ymax = Math.max(...candles.map((c) => c.hi));
  const ys = niceTicks(ymin, ymax, 5, false);
  const plot = basePlot(env);
  const pw = plot.right - plot.left;
  const ph = plot.bottom - plot.top;
  const bodyW = Math.max(2, Math.min(16, (pw / Math.max(1, candles.length)) * 0.58));
  const sx = (pos: number) => plot.left + pos * pw;
  const sy = (v: number) => plot.bottom - ((v - ys.min) / (ys.max - ys.min || 1)) * ph;
  const up = env.colors[0]!;
  const down = env.colors[1 % env.colors.length]!;

  if (!mini) drawChartGrid(ctx, env.w, env.h, plot, gridLook(env), { x: null, y: [ys.min, ys.max] });

  let lastLabelEnd = -Infinity;
  for (const c of candles) {
    const x = sx(c.pos);
    const yOpen = sy(c.open);
    const yClose = sy(c.close);
    const yLo = sy(c.lo);
    const yHi = sy(c.hi);
    const bullish = c.close >= c.open;
    const color = bullish ? up : down;
    ctx.strokeStyle = withAlpha(color, Math.min(1, env.alpha + 0.1));
    ctx.lineWidth = mini ? 1 : 1.25;
    ctx.beginPath();
    ctx.moveTo(x, yHi);
    ctx.lineTo(x, yLo);
    ctx.stroke();
    const top = Math.min(yOpen, yClose);
    const rawH = Math.abs(yClose - yOpen);
    const h = Math.max(1.5, rawH);
    const bodyLeft = x - bodyW / 2;
    ctx.fillStyle = withAlpha(color, bullish ? Math.max(0.82, env.alpha) : Math.max(0.75, env.alpha));
    ctx.fillRect(bodyLeft, top, bodyW, h);
    if (!mini && bodyW >= 4) {
      ctx.strokeStyle = withAlpha(bullish ? color : ink.bg, bullish ? 1 : 0.35);
      ctx.lineWidth = 0.75;
      ctx.strokeRect(bodyLeft, top, bodyW, h);
    }
    const whisker = c.lo < c.hi;
    hitRect(env, bodyLeft, Math.min(top, yHi), bodyW, Math.max(h, Math.abs(yHi - yLo)), [[xi, c.k]], undefined, {
      columns: [
        fieldName(env, xi),
        openI >= 0 ? fieldName(env, openI) : "open",
        fieldName(env, yi),
        ...(whisker ? (["low", "high"] as const) : []),
      ],
      row: [
        c.k,
        formatDataValue(c.open),
        formatDataValue(c.close),
        ...(whisker ? [formatDataValue(c.lo), formatDataValue(c.hi)] : []),
      ],
    });
    if (!mini && env.opts.showDataLabels) {
      const lbl = formatDataValue(c.close);
      ctx.font = oddFont(env, 9);
      const tw = ctx.measureText(lbl).width;
      const lx = Math.max(plot.left + tw / 2, Math.min(plot.right - tw / 2, x));
      if (lx - tw / 2 > lastLabelEnd + 6 && yHi - 12 >= plot.top - env.pad * 0.4) {
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.strokeStyle = ink.bg;
        ctx.lineWidth = 3;
        ctx.strokeText(lbl, lx, yHi - 3);
        ctx.fillStyle = ink.text;
        ctx.fillText(lbl, lx, yHi - 3);
        lastLabelEnd = lx + tw / 2;
      }
    }
  }

  if (mini) return;
  drawAxisFrame(ctx, env.w, env.h, plot, env.look);
  drawChartTicks(ctx, 0, 1, ys.min, ys.max, env.w, env.h, plot, env.look, {
    x: false,
    yFormat: (v) => formatAxisValue(v, ys.step),
  });
  drawOrderedXAxis(ctx, env, model, plot);
  drawAxisFieldLabels(ctx, env.w, env.h, env.pad, fieldName(env, xi), fieldName(env, yi), env.look);
}
