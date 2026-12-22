// =================================================================
// Loom — Icicle (rectangular hierarchy: nest → leaf)
// =================================================================
import { formatDataValue } from "../chartAxes";
import { fitTextEllipsis } from "../chartLayout";
import { inkOn, withAlpha } from "../chartInk";
import { agg, toNum } from "../oddChartsRec";
import { sortCategoryEntries } from "./bar";
import {
  basePlot,
  fieldName,
  hitRect,
  oddFont,
  type OddEnv,
} from "./oddShared";

/** Top nest band (color) with leaf tiles below sized by y. */
export function drawIcicle(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ci: number,
  _si: number,
): string | void {
  if (xi < 0) return "Icicle needs a leaf category";
  const how = env.opts.yAggregate ?? (yi >= 0 ? "sum" : "count");
  const nestField = ci >= 0 ? ci : -1;

  type Leaf = { nest: string; leaf: string; value: number; ri: number };
  const leafMap = new Map<string, { vals: number[]; ri: number; nest: string; leaf: string }>();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    const leaf = String(r[xi] ?? "");
    if (!leaf) continue;
    const nest = nestField >= 0 ? String(r[nestField] ?? "") : "All";
    const key = `${nest}\0${leaf}`;
    let cur = leafMap.get(key);
    if (!cur) {
      cur = { vals: [], ri: i, nest, leaf };
      leafMap.set(key, cur);
    }
    const v = yi >= 0 && how !== "count" ? toNum(r[yi]) : 1;
    if (Number.isFinite(v)) cur.vals.push(Math.abs(v));
  }
  const leafCap =
    env.opts.topN != null
      ? Math.max(2, Math.min(80, Math.round(env.opts.topN)))
      : env.mini
        ? 24
        : 48;
  const leaves: Leaf[] = sortCategoryEntries(
    [...leafMap.values()]
      .map((c) => ({
        nest: c.nest,
        leaf: c.leaf,
        value: c.vals.length ? agg(c.vals, how) : 0,
        ri: c.ri,
      }))
      .filter((l) => l.value > 0),
    env.opts.sortOrder,
    (l) => l.leaf,
    (l) => l.value,
  ).slice(0, leafCap);
  if (!leaves.length) return "No positive values for icicle tiles";

  const nests = new Map<string, Leaf[]>();
  for (const l of leaves) {
    const list = nests.get(l.nest) ?? [];
    list.push(l);
    nests.set(l.nest, list);
  }
  const nestOrder = sortCategoryEntries(
    [...nests.entries()].map(([nest, list]) => ({ nest, list, total: list.reduce((a, l) => a + l.value, 0) })),
    env.opts.sortOrder,
    (n) => n.nest,
    (n) => n.total,
  );
  const grand = nestOrder.reduce((a, n) => a + n.total, 0) || 1;

  const { mini } = env;
  const plot = basePlot(env);
  const nestH = mini ? Math.max(10, (plot.bottom - plot.top) * 0.22) : Math.max(18, (plot.bottom - plot.top) * 0.28);
  const leafTop = plot.top + nestH;
  const leafH = plot.bottom - leafTop;
  let xCursor = plot.left;

  nestOrder.forEach((n, ni) => {
    const nestW = (n.total / grand) * (plot.right - plot.left);
    if (nestW <= 0) return;
    const nestColor = env.colors[ni % env.colors.length]!;
    ctx.fillStyle = withAlpha(nestColor, Math.max(0.7, env.alpha));
    ctx.fillRect(xCursor, plot.top, Math.max(1, nestW - 1), nestH - 1);
    hitRect(env, xCursor, plot.top, Math.max(1, nestW - 1), nestH - 1, nestField >= 0 ? [[nestField, n.nest]] : [], undefined, {
      columns: [nestField >= 0 ? fieldName(env, nestField) : "Nest", "Total"],
      row: [n.nest, formatDataValue(n.total)],
    });
    if (!mini && nestW > 28) {
      ctx.fillStyle = inkOn(nestColor);
      ctx.font = oddFont(env, 10);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(fitTextEllipsis(ctx, n.nest, nestW - 8), xCursor + 4, plot.top + nestH / 2);
    }

    let lx = xCursor;
    for (const leaf of n.list) {
      const w = (leaf.value / n.total) * nestW;
      if (w <= 0) continue;
      const shade = withAlpha(nestColor, 0.45 + 0.4 * (leaf.value / Math.max(...n.list.map((l) => l.value))));
      ctx.fillStyle = shade;
      ctx.fillRect(lx, leafTop, Math.max(1, w - 1), leafH);
      ctx.strokeStyle = withAlpha(env.ink.bg, 0.55);
      ctx.lineWidth = 1;
      ctx.strokeRect(lx, leafTop, Math.max(1, w - 1), leafH);
      hitRect(env, lx, leafTop, Math.max(1, w - 1), leafH, [[xi, leaf.leaf]], leaf.ri, {
        columns: [
          nestField >= 0 ? fieldName(env, nestField) : "Nest",
          fieldName(env, xi),
          yi >= 0 ? fieldName(env, yi) : "Count",
        ],
        row: [leaf.nest, leaf.leaf, formatDataValue(leaf.value)],
      });
      if (!mini && w > 26 && leafH > 16) {
        ctx.fillStyle = inkOn(nestColor);
        ctx.font = oddFont(env, 9);
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(fitTextEllipsis(ctx, leaf.leaf, w - 6), lx + 3, leafTop + 4);
      }
      lx += w;
    }
    xCursor += nestW;
  });
}
