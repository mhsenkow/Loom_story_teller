// =================================================================
// Loom — Word Cloud / Compare / Grid Canvas 2D renderer
// =================================================================
import { fitTextEllipsis } from "../chartLayout";
import { aggregateAxisTitle, formatDataValue } from "../chartAxes";
import type { PlotRect } from "../chartLooks";
import type { YAggregateOption } from "../recommendations";
import { groupSum, topGroupsByWeight, splitWordCloudHalves, wordTotalsByGroup, wordsForCloudGroup } from "../oddChartsRec";
import { chartFont, chartTypeRamp } from "../chartType";
import { type OddEnv, basePlot, fieldName, hitRect, multiplesGrid, oddFont } from "./oddShared";


type WordBox = { x: number; y: number; w: number; h: number };
type CloudWord = { word: string; v: number; color: string; group: string; rank: number };
type PlacedCloudWord = CloudWord & { f: number; x: number; y: number; box: WordBox };

function cloudScale(env: OddEnv): number {
  const s = env.opts.wordCloudScale;
  return typeof s === "number" && s >= 0.6 && s <= 1.6 ? s : 1;
}

function cloudFontLimits(env: OddEnv, plot: PlotRect): { minF: number; maxF: number } {
  const ph = Math.max(1, plot.bottom - plot.top);
  const { mini } = env;
  const mark = chartTypeRamp(env.opts.axisFontSize).mark;
  const minF = Math.min(mini ? 6 : Math.max(11, mark), Math.max(8, ph / 5));
  const cap = Math.min(mini ? 22 : 64, ph / 4) * cloudScale(env);
  const maxF = Math.max(minF + 4, Math.min(mini ? 28 : 96, cap));
  return { minF, maxF };
}

/** Room for a group name or "groups left out" line. Matches the font `oddFont` actually paints. */
function cloudChrome(env: OddEnv): number {
  if (env.mini) return 0;
  return chartTypeRamp(env.opts.axisFontSize).mark + 6;
}

function cloudWeightMode(env: OddEnv): "ranked" | "even" | "heavy" {
  const mode = env.opts.wordCloudWeight;
  return mode === "even" || mode === "heavy" ? mode : "ranked";
}

function cloudWeight(rank: number, mode: "ranked" | "even" | "heavy" = "ranked"): number {
  if (mode === "heavy") return 700;
  if (mode === "even") return 500;
  return rank < 3 ? 700 : rank < 12 ? 600 : 400;
}

function wordFace(env: OddEnv): string {
  const custom = env.opts.wordCloudFont?.trim();
  return custom && custom !== "inherit" ? custom : env.font;
}

/** Words only. Titles, side labels, and footnotes stay on the chart font. */
function wordFont(env: OddEnv, size: number, weight: number | string = 400): string {
  return chartFont(Math.max(size, chartTypeRamp(env.opts.axisFontSize).mark), wordFace(env), weight);
}

function measureCloudWord(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  word: CloudWord,
  vmax: number,
  minF: number,
  maxF: number,
): { f: number; w: number; h: number } {
  const ratio = Math.max(0, Math.min(1, word.v / vmax));
  const sizing = env.opts.wordCloudSizing;
  const prominence = sizing === "linear" ? ratio : sizing === "log" ? Math.log1p(9 * ratio) / Math.log(10) : Math.sqrt(ratio);
  const f = Math.max(chartTypeRamp(env.opts.axisFontSize).mark, Math.round(Math.max(minF, maxF * prominence)));
  ctx.font = wordFont(env, f, cloudWeight(word.rank, cloudWeightMode(env)));
  const metrics = ctx.measureText(word.word);
  const gap = Math.max(0, Math.min(16, env.opts.wordCloudGap ?? 4));
  // Measure actual glyph ink, including accents/descenders. Never shrink just one
  // word: comparisons must keep the same value-to-font-size mapping in each group.
  const inkWidth = Math.max(metrics.width, (metrics.actualBoundingBoxLeft || 0) + (metrics.actualBoundingBoxRight || 0));
  const inkHeight = (metrics.actualBoundingBoxAscent || 0) + (metrics.actualBoundingBoxDescent || 0);
  return { f, w: inkWidth + gap + 2, h: Math.max(f * 1.2, inkHeight) + gap };
}

/** Fit long labels by reducing the shared ramp, never an individual word or group. */
function fitCloudMax(
  ctx: CanvasRenderingContext2D, env: OddEnv,
  panels: { words: [string, number][]; plot: PlotRect }[],
  vmax: number, minF: number, maxF: number,
): number {
  let fitted = maxF;
  for (let attempt = 0; attempt < 3; attempt++) {
    let factor = 1;
    for (const panel of panels) {
      const width = panel.plot.right - panel.plot.left;
      panel.words.forEach(([word, v], rank) => {
        const measured = measureCloudWord(ctx, env, { word, v, rank, color: "", group: "" }, vmax, minF, fitted);
        if (measured.w > width && measured.f > minF) factor = Math.min(factor, (width * 0.97) / measured.w);
      });
    }
    if (factor === 1) break;
    fitted = Math.max(minF, fitted * factor);
  }
  return fitted;
}

/** How many words a region can hold before the spiral is mostly misses. */
function cloudWordCap(env: OddEnv, plot: PlotRect): number {
  const base = env.opts.topN != null ? Math.max(5, Math.min(150, Math.round(env.opts.topN))) : env.mini ? 30 : 80;
  const area = Math.max(1, (plot.right - plot.left) * (plot.bottom - plot.top));
  return Math.min(base, Math.max(5, Math.round(area / 1800)));
}

/** Spiral-pack words inside `plot`. Font size uses the shared `vmax` and `maxF`. */
function packWordCloud(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  words: CloudWord[],
  plot: PlotRect,
  vmax: number,
  minF: number,
  maxF: number,
): PlacedCloudWord[] {
  const pw = plot.right - plot.left;
  const ph = plot.bottom - plot.top;
  if (pw < 8 || ph < 8 || !(vmax > 0)) return [];
  const arrange = env.opts.wordCloudArrange === "rows" || env.opts.wordCloudArrange === "columns"
    ? env.opts.wordCloudArrange
    : "spiral";
  if (arrange !== "spiral") return packWordFlow(ctx, env, words, plot, vmax, minF, maxF, arrange);
  const cx = (plot.left + plot.right) / 2;
  const cy = (plot.top + plot.bottom) / 2;
  const ax = pw / Math.max(1, ph);
  const placed: PlacedCloudWord[] = [];
  const boxes: WordBox[] = [];
  words.forEach((word) => {
    const sized = measureCloudWord(ctx, env, word, vmax, minF, maxF);
    if (sized.w > pw || sized.h > ph) return;
    const { f } = sized;
    const box = { w: sized.w, h: sized.h };
    for (let s = 0; s < 900; s++) {
      const ang = s * 0.32;
      const rad = 1.6 * Math.sqrt(s) * Math.max(2, f * 0.18);
      const x = cx + Math.cos(ang) * rad * Math.sqrt(ax) - box.w / 2;
      const y = cy + Math.sin(ang) * rad / Math.sqrt(ax) - box.h / 2;
      if (x < plot.left || y < plot.top || x + box.w > plot.right || y + box.h > plot.bottom) continue;
      const b = { x, y, ...box };
      if (boxes.some((o) => b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y)) continue;
      boxes.push(b);
      placed.push({ ...word, f, x: x + box.w / 2, y: y + box.h / 2, box: b });
      return;
    }
  });
  return placed;
}

/** Left-to-right rows, or top-to-bottom columns. Largest words go first. */
function packWordFlow(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  words: CloudWord[],
  plot: PlotRect,
  vmax: number,
  minF: number,
  maxF: number,
  direction: "rows" | "columns",
): PlacedCloudWord[] {
  const pw = plot.right - plot.left;
  const ph = plot.bottom - plot.top;
  const gap = Math.max(4, Math.round(Math.min(pw, ph) * 0.012));
  const measured = words.map((word) => ({ word, ...measureCloudWord(ctx, env, word, vmax, minF, maxF) }));
  type Line = { items: typeof measured; span: number; cross: number };
  const lines: Line[] = [];
  let line: typeof measured = [];
  let span = 0;
  let cross = 0;
  const limit = direction === "rows" ? pw : ph;
  const flush = () => {
    if (!line.length) return;
    lines.push({ items: line, span, cross });
    line = [];
    span = 0;
    cross = 0;
  };
  for (const item of measured) {
    if (item.w > pw || item.h > ph) continue;
    const main = direction === "rows" ? item.w : item.h;
    const side = direction === "rows" ? item.h : item.w;
    if (line.length && span + gap + main > limit) flush();
    line.push(item);
    span += (line.length > 1 ? gap : 0) + main;
    cross = Math.max(cross, side);
  }
  flush();
  const crossLimit = direction === "rows" ? ph : pw;
  const used: Line[] = [];
  let usedCross = 0;
  for (const entry of lines) {
    const next = usedCross + (used.length ? gap : 0) + entry.cross;
    if (next > crossLimit) break;
    used.push(entry);
    usedCross = next;
  }
  const slack = crossLimit - usedCross;
  let cursor = (direction === "rows" ? plot.top : plot.left) + (slack > 0 ? slack / 2 : 0);
  const placed: PlacedCloudWord[] = [];
  for (const entry of used) {
    const mainLimit = direction === "rows" ? pw : ph;
    const mainSlack = mainLimit - entry.span;
    let main = (direction === "rows" ? plot.left : plot.top) + (mainSlack > 0 ? mainSlack / 2 : 0);
    for (const item of entry.items) {
      const x = direction === "rows" ? main : cursor + (entry.cross - item.w) / 2;
      const y = direction === "rows" ? cursor + (entry.cross - item.h) / 2 : main;
      placed.push({
        ...item.word,
        f: item.f,
        x: x + item.w / 2,
        y: y + item.h / 2,
        box: { x, y, w: item.w, h: item.h },
      });
      main += (direction === "rows" ? item.w : item.h) + gap;
    }
    cursor += entry.cross + gap;
  }
  return placed;
}

function paintPackedWords(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  rows: unknown[][],
  placed: PlacedCloudWord[],
  xi: number,
  yi: number,
  ci: number,
  how: YAggregateOption,
): void {
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const groupValues = ci >= 0 ? new Set(rows.map((r) => String(r[ci] ?? ""))) : null;
  for (const p of placed) {
    ctx.font = wordFont(env, p.f, cloudWeight(p.rank, cloudWeightMode(env)));
    ctx.fillStyle = p.color;
    ctx.globalAlpha = env.alpha;
    ctx.fillText(p.word, p.x, p.y);
    const match: [number, string][] = [[xi, p.word]];
    // "Higher market_cap" is a side title, not a cell. Only a real group value
    // belongs in the match, or hover cannot find the row.
    if (groupValues && p.group && p.group !== "tie" && groupValues.has(p.group)) match.push([ci, p.group]);
    const matchesGroup = (r: unknown[]) =>
      ci < 0 || !p.group || p.group === "tie" || String(r[ci] ?? "") === p.group;
    let rowIndex = rows.findIndex((r) => String(r[xi] ?? "") === p.word && matchesGroup(r));
    if (rowIndex < 0) rowIndex = rows.findIndex((r) => String(r[xi] ?? "") === p.word);
    const columns = [fieldName(env, xi), aggregateAxisTitle(how, fieldName(env, yi) || null)];
    const readout: (string | number)[] = [p.word, formatDataValue(p.v)];
    if (p.group) {
      columns.push("group");
      readout.push(p.group);
    }
    columns.push("rank");
    readout.push(`#${p.rank + 1}`);
    hitRect(env, p.box.x, p.box.y, p.box.w, p.box.h, match, rowIndex >= 0 ? rowIndex : undefined, {
      columns,
      row: readout,
    });
  }
  ctx.globalAlpha = 1;
}

export function drawWordCloud(ctx: CanvasRenderingContext2D, rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number) {
  if (xi < 0) return "Word cloud needs a text or category column";
  const how = env.opts.yAggregate ?? (yi >= 0 ? "sum" : "count");
  const mode = env.opts.wordCloudMode === "compare" || env.opts.wordCloudMode === "grid" ? env.opts.wordCloudMode : "cloud";
  const { mini, ink } = env;
  const fullPlot = basePlot(env);
  const plot = { ...fullPlot, bottom: fullPlot.bottom - cloudChrome(env) };
  const coverage = (shown: number, total: number, note = "") => {
    if (mini) return;
    ctx.font = oddFont(env, 10);
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(fitTextEllipsis(ctx, `${shown} of ${total} words shown${note ? ` · ${note}` : ""}`, fullPlot.right - fullPlot.left), fullPlot.left, fullPlot.bottom);
  };

  if (mode === "cloud") {
    const allWords = groupSum(rows, xi, yi, how)
      .filter(([k, v]) => v > 0 && k.trim() !== "" && k !== "null");
    const words = allWords.slice(0, cloudWordCap(env, plot));
    if (!words.length) return "No positive values to size words by";
    const limits = cloudFontLimits(env, plot);
    const vmax = words[0]![1];

    const cloudWords: CloudWord[] = words.map(([word, v], rank) => ({
      word,
      v,
      color: env.colors[rank % env.colors.length]!,
      group: "",
      rank,
    }));
    const maxF = fitCloudMax(ctx, env, [{ words, plot }], vmax, limits.minF, limits.maxF);
    const placed = packWordCloud(ctx, env, cloudWords, plot, vmax, limits.minF, maxF);
    paintPackedWords(ctx, env, rows, placed, xi, yi, -1, how);
    coverage(placed.length, allWords.length);
    return;
  }

  if (ci < 0) return "Pick a Compare by column to compare word clouds";
  const { byWord, groupWeight } = wordTotalsByGroup(rows, xi, yi, ci, how);
  const groups = topGroupsByWeight(groupWeight, mode === "compare" ? 2 : 8);
  if (groups.length < 2) return "Compare by needs at least two groups";

  if (mode === "compare") {
    const leftName = groups[0]!;
    const rightName = groups[1]!;
    const hidden = groupWeight.size - 2;
    const chrome = cloudChrome(env);
    const footer = hidden > 0 ? chrome : 0;
    const header = chrome;
    const stage: PlotRect = { ...plot, top: plot.top + header, bottom: plot.bottom - footer };
    const gap = Math.min(28, Math.max(12, (stage.right - stage.left) * 0.04));
    const mid = (stage.left + stage.right) / 2;
    const leftPlot: PlotRect = { ...stage, right: mid - gap / 2 };
    const rightPlot: PlotRect = { ...stage, left: mid + gap / 2 };
    const leftGroupWords = wordsForCloudGroup(byWord, leftName);
    const rightGroupWords = wordsForCloudGroup(byWord, rightName);
    // A numeric column such as market cap is one group per word. Split the
    // names into a higher cloud and a lower cloud instead of two single labels.
    const grouped =
      groupWeight.size <= 8 &&
      leftGroupWords.length > 0 &&
      rightGroupWords.length > 0 &&
      (groupWeight.size <= 2 || (leftGroupWords.length >= 2 && rightGroupWords.length >= 2));
    const halves = grouped ? null : splitWordCloudHalves(byWord);
    const statName = fieldName(env, ci) || "value";
    const leftLabel = halves ? `Higher ${statName}` : leftName;
    const rightLabel = halves ? `Lower ${statName}` : rightName;
    const leftWords = (halves ? halves.higher : leftGroupWords).slice(0, cloudWordCap(env, leftPlot));
    const rightWords = (halves ? halves.lower : rightGroupWords).slice(0, cloudWordCap(env, rightPlot));
    if (!leftWords.length && !rightWords.length) return "No positive values to size words by";
    const vmax = Math.max(1, ...leftWords.map(([, v]) => v), ...rightWords.map(([, v]) => v));
    const limits = cloudFontLimits(env, leftPlot);
    const maxF = fitCloudMax(ctx, env, [{ words: leftWords, plot: leftPlot }, { words: rightWords, plot: rightPlot }], vmax, limits.minF, limits.maxF);
    const packSide = (list: [string, number][], region: PlotRect, color: string, group: string) =>
      packWordCloud(
        ctx,
        env,
        list.map(([word, v], rank) => ({ word, v, color, group, rank })),
        region,
        vmax,
        limits.minF,
        maxF,
      );
    const placed = [
      ...packSide(leftWords, leftPlot, env.colors[0]!, leftLabel),
      ...packSide(rightWords, rightPlot, env.colors[1 % env.colors.length]!, rightLabel),
    ];
    if (!placed.length) return "No words fit. Reduce word size or widen the chart.";
    paintPackedWords(ctx, env, rows, placed, xi, yi, ci, how);
    if (!mini) {
      ctx.font = oddFont(env, 11, 600);
      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      ctx.fillStyle = env.colors[0]!;
      ctx.fillText(fitTextEllipsis(ctx, leftLabel, leftPlot.right - leftPlot.left), leftPlot.left, plot.top);
      ctx.textAlign = "right";
      ctx.fillStyle = env.colors[1 % env.colors.length]!;
      ctx.fillText(fitTextEllipsis(ctx, rightLabel, rightPlot.right - rightPlot.left), rightPlot.right, plot.top);
      const note = halves
        ? `Split at the middle of ${statName}`
        : hidden > 0
          ? `Comparing ${leftName} and ${rightName} · ${hidden} other group${hidden === 1 ? "" : "s"} left out`
          : null;
      if (note) {
        ctx.font = oddFont(env, 10);
        ctx.fillStyle = ink.muted;
        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";
        ctx.fillText(fitTextEllipsis(ctx, note, plot.right - plot.left), plot.left, plot.bottom);
      }
    }
    coverage(placed.length, (halves ? halves.higher.length + halves.lower.length : leftGroupWords.length + rightGroupWords.length), "shared size scale");
    return;
  }

  const hidden = groupWeight.size - groups.length;
  const chrome = cloudChrome(env);
  const headH = chrome;
  const gridPlot: PlotRect = { ...plot, bottom: plot.bottom - (hidden > 0 ? chrome : 0) };
  const grid = multiplesGrid(groups.length, gridPlot);
  const panels = groups.map((name) => ({ name, words: wordsForCloudGroup(byWord, name) }));
  const cellPlot = (idx: number): PlotRect => {
    const gx = gridPlot.left + (idx % grid.cols) * grid.cw;
    const gy = gridPlot.top + Math.floor(idx / grid.cols) * grid.ch;
    return { left: gx + 4, right: gx + grid.cw - 4, top: gy + headH + 2, bottom: gy + grid.ch - 4 };
  };
  const capped = panels.map((panel, idx) => ({
    ...panel,
    words: panel.words.slice(0, cloudWordCap(env, cellPlot(idx))),
  }));
  const vmax = Math.max(1, ...capped.flatMap((p) => p.words.map(([, v]) => v)));
  const limits = cloudFontLimits(env, cellPlot(0));
  const maxF = fitCloudMax(ctx, env, capped.map((panel, idx) => ({ words: panel.words, plot: cellPlot(idx) })), vmax, limits.minF, limits.maxF);
  const placed: PlacedCloudWord[] = [];
  capped.forEach((panel, idx) => {
    const region = cellPlot(idx);
    const color = env.colors[idx % env.colors.length]!;
    const cloudWords: CloudWord[] = panel.words.map(([word, v], rank) => ({ word, v, color, group: panel.name, rank }));
    placed.push(...packWordCloud(ctx, env, cloudWords, region, vmax, limits.minF, maxF));
    if (!mini) {
      ctx.font = oddFont(env, 11, 600);
      ctx.fillStyle = color;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      const gx = gridPlot.left + (idx % grid.cols) * grid.cw;
      const gy = gridPlot.top + Math.floor(idx / grid.cols) * grid.ch;
      ctx.fillText(fitTextEllipsis(ctx, panel.name, grid.cw - 10), gx + 4, gy + 2);
    }
  });
  if (!placed.length) return "No words fit. Reduce word size or widen the chart.";
  paintPackedWords(ctx, env, rows, placed, xi, yi, ci, how);
  if (!mini && hidden > 0) {
    ctx.font = oddFont(env, 10);
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText(
      fitTextEllipsis(ctx, `${hidden} smaller group${hidden === 1 ? "" : "s"} hidden`, plot.right - plot.left),
      plot.right,
      plot.bottom,
    );
  }
  coverage(placed.length, panels.reduce((sum, panel) => sum + panel.words.length, 0), "shared size scale");
}
