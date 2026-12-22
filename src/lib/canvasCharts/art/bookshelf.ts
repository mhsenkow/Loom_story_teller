// =================================================================
// Loom — Bookshelf (art chart)
// =================================================================
// A bar chart dressed as a library shelf: every category is a book spine
// standing on a wooden plank. Spine LENGTH is the aggregated measure on one
// shared linear scale from zero (faint gauge lines on the back panel carry
// the scale), so taller books always mean more. Thickness varies slightly
// (Size field when set, otherwise a stable per-title jitter). Books wrap onto
// extra shelves when there are many; anything dropped by the Top-N cap or
// skipped for being ≤ 0 is called out in a footer note, never silently.
//
// Encoding: xi = book (category), yi = height measure (count when -1),
// si = optional thickness measure (mean per book), ci unused.
// All texture comes from artRandom (seeded) so repaints are identical.
// =================================================================
import { formatAxisValue, niceTicks } from "../../chartAxes";
import { inkOn, mixColor, relativeLuminance, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { groupSum, toNum } from "../../oddChartsRec";
import { basePlot, fieldName, firstRowIndex, hitRect, oddFont, wrapText, type OddEnv } from "../oddShared";
import { artAggregate, artCap, artMeasureTitle, artRandom, artValueLabel, hashString } from "./artShared";

// ---- material base tints (artistic constants; always mixed with theme ink / palette) ----
const WOOD_LIGHT = "#c08a55";
const WOOD_DARK = "#5e3b1f";
const GILT = "#d8b45a";
const GILT_DEEP = "#8a6a24";
const LEATHER = "#4a2c18";
const CLOTH_SHADE = "#1c1a24";
const BOOKEND_METAL = "#7d838c";

/** Max lean of a leaning book (radians) — small so spine length still reads true. */
const LEAN = 0.12;

interface Book {
  label: string;
  value: number;
  thick: number; // relative thickness factor
  thickRaw: number; // aggregated Size value (NaN when unset)
  color: string;
  leather: boolean;
  seed: number;
  // layout
  x: number; // bottom-left x of the upright footprint
  w: number;
  h: number;
  lean: number; // radians, negative = leaning left
}

function fontPx(font: string): number {
  const m = font.match(/(\d+(?:\.\d+)?)px/);
  const v = m ? Number(m[1]) : 12;
  return Number.isFinite(v) && v > 0 ? v : 12;
}

function meanBy(rows: unknown[][], xi: number, si: number): Map<string, number> {
  const acc = new Map<string, [number, number]>();
  if (si < 0) return new Map();
  for (const r of rows) {
    const v = toNum(r[si]);
    if (!Number.isFinite(v)) continue;
    const k = String(r[xi] ?? "");
    const a = acc.get(k);
    if (a) {
      a[0] += v;
      a[1]++;
    } else acc.set(k, [v, 1]);
  }
  const out = new Map<string, number>();
  for (const [k, [s, n]] of acc) out.set(k, s / n);
  return out;
}

export function drawBookshelf(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  _ci: number,
  si: number,
): string | void {
  if (xi < 0) return "Bookshelf needs a category column";
  const { ink, mini } = env;

  // ---- data: every valid category, then cap ----
  const all = groupSum(rows, xi, yi, artAggregate(env, yi)).filter(
    ([k, v]) => k !== "null" && k !== "undefined" && k !== "" && Number.isFinite(v),
  );
  const positive = all.filter(([, v]) => v > 0);
  const skippedNonPositive = all.length - positive.length;
  if (!positive.length) {
    return all.length ? "Bookshelf needs positive values — every book is zero or negative" : "Nothing to put on the shelf";
  }
  const cap = artCap(env, mini ? 16 : 30);
  let shown = positive.slice(0, Math.max(1, cap));

  // ---- frame ----
  const plot = basePlot(env);
  const spineFont = oddFont(env, 11, 600);
  const smallFont = oddFont(env, 10);
  const fpx = fontPx(spineFont);
  const spx = fontPx(smallFont);
  const headerH = mini ? 0 : spx + 10;
  const sizeMeans = meanBy(rows, xi, si);
  const hasSize = si >= 0 && sizeMeans.size > 0;

  // Footer notes (cap / non-positive) — measured after we know the final count.
  const notesFor = (n: number): string[] => {
    const out: string[] = [];
    const more = positive.length - n;
    if (more > 0) out.push(`+${more} more not shelved (Top ${n} by ${artMeasureTitle(env, yi).toLowerCase()})`);
    if (skippedNonPositive > 0) out.push(`${skippedNonPositive} with zero or negative values left off the shelf`);
    return out;
  };

  const gutter = mini ? 0 : Math.max(28, spx * 2.6); // gauge labels
  let caseL = plot.left + gutter;
  let caseR = plot.right;
  const sidePanel = mini ? 2 : 7;
  let innerL = caseL + sidePanel;
  let innerR = caseR - sidePanel;
  const bookendW = mini ? 4 : Math.max(10, Math.min(16, (innerR - innerL) * 0.025));
  // Full size reserves a bookend at both ends of every shelf.
  const endsW = mini ? bookendW + 3 : 2 * (bookendW + 4) + 4;
  const shelfW = Math.max(10, innerR - innerL - endsW);
  const minBookW = mini ? 4 : Math.max(16, fpx + 7);
  const comfortW = mini ? 9 : Math.max(minBookW + 4, fpx * 2.2);
  const maxBookW = mini ? 18 : Math.max(comfortW, Math.min(60, fpx * 4));
  const minShelfPitch = mini ? 26 : Math.max(70, fpx * 5);

  // Footer measure (two short lines max).
  let noteLines: string[] = [];
  const measureNotes = (n: number): number => {
    if (mini) return 0;
    const notes = notesFor(n);
    if (!notes.length) {
      noteLines = [];
      return 0;
    }
    ctx.font = smallFont;
    noteLines = wrapText(ctx, notes.join(" · "), plot.right - plot.left, 2);
    return noteLines.length * (spx + 4) + 6;
  };

  let footerH = measureNotes(shown.length);
  const top = plot.top + headerH;
  let bottom = plot.bottom - footerH;
  let availH = Math.max(10, bottom - top);
  const maxRows = Math.max(1, Math.min(mini ? 2 : 5, Math.floor(availH / minShelfPitch)));
  const perShelfCap = Math.max(1, Math.floor(shelfW / (minBookW * 1.12)));
  if (shown.length > maxRows * perShelfCap) {
    shown = shown.slice(0, maxRows * perShelfCap);
    footerH = measureNotes(shown.length);
    bottom = plot.bottom - footerH;
    availH = Math.max(10, bottom - top);
  }
  const n = shown.length;
  // Fewest shelves that keep spines comfortably wide; more only when needed.
  const rMax = Math.max(1, Math.min(maxRows, n));
  let nRows = rMax;
  for (let r = 1; r <= rMax; r++) {
    if (Math.ceil(n / r) * comfortW * 1.06 <= shelfW) {
      nRows = r;
      break;
    }
  }
  const perShelf = Math.ceil(n / nRows);

  // ---- books ----
  const sizeVals = shown.map(([k]) => sizeMeans.get(k) ?? NaN).filter(Number.isFinite);
  const sMin = sizeVals.length ? Math.min(...sizeVals) : 0;
  const sMax = sizeVals.length ? Math.max(...sizeVals) : 0;
  const palette = env.colors.length ? env.colors : [env.single];
  const books: Book[] = shown.map(([label, value], i) => {
    const seed = hashString(label);
    const rnd = artRandom(seed);
    const raw = sizeMeans.get(label) ?? NaN;
    let thick: number;
    if (hasSize && Number.isFinite(raw) && sMax > sMin) thick = 0.7 + ((raw - sMin) / (sMax - sMin)) * 0.6;
    else thick = 0.88 + rnd() * 0.24;
    return {
      label,
      value,
      thick,
      thickRaw: raw,
      color: palette[i % palette.length]!,
      leather: rnd() < 0.3,
      seed,
      x: 0,
      w: 0,
      h: 0,
      lean: 0,
    };
  });

  const shelves: Book[][] = [];
  for (let r = 0; r < nRows; r++) {
    const slice = books.slice(r * perShelf, (r + 1) * perShelf);
    if (slice.length) shelves.push(slice);
  }
  const rowsUsed = shelves.length;
  const pitch = availH / rowsUsed;
  const plankH = mini ? Math.max(2, pitch * 0.08) : Math.max(7, Math.min(13, pitch * 0.09));
  const headroom = mini ? 3 : fpx + 8; // room for outside labels on short books
  const maxBookH = Math.max(4, pitch - plankH - headroom - (mini ? 1 : 4));
  const vmax = Math.max(1e-12, ...books.map((b) => b.value));
  const scaleH = (v: number) => Math.max(mini ? 2 : 3, (Math.max(0, v) / vmax) * maxBookH);

  let baseW = maxBookW;
  for (const s of shelves) {
    const sum = s.reduce((a, b) => a + b.thick, 0) * 1.06;
    baseW = Math.min(baseW, shelfW / Math.max(1e-6, sum));
  }
  baseW = Math.max(mini ? 2 : 6, baseW);

  // Place books on each shelf; one gentle lean per shelf when space allows.
  shelves.forEach((s, r) => {
    const rnd = artRandom(hashString(`shelf-${r}-${s.length}`));
    let used = 0;
    for (const b of s) {
      b.w = Math.max(1, baseW * b.thick);
      b.h = scaleH(b.value);
      used += b.w + baseW * 0.06;
    }
    let spare = shelfW - used;
    if (!mini && s.length >= 3) {
      const cands = s.map((_, i) => i).filter((i) => i > 0 && s[i]!.h > s[i]!.w * 2.5 && s[i - 1]!.h > s[i]!.h * 1.02);
      if (cands.length) {
        const i = cands[Math.floor(rnd() * cands.length)]!;
        const b = s[i]!;
        const ang = LEAN * (0.6 + rnd() * 0.4);
        const need = b.h * Math.sin(ang);
        if (need < spare) {
          b.lean = -ang;
          spare -= need;
        }
      }
    }
    let x = innerL + (mini ? 1 : bookendW + 8);
    for (const b of s) {
      if (b.lean) x += b.h * Math.sin(-b.lean);
      b.x = x;
      x += b.w + baseW * 0.06;
    }
  });

  // Fit the case to its books (centered) so a short shelf isn't a wide empty cabinet.
  {
    let contentW = 0;
    for (const s of shelves) {
      const last = s[s.length - 1]!;
      contentW = Math.max(contentW, last.x + last.w - innerL);
    }
    contentW += mini ? bookendW + 3 : bookendW + 10;
    const fullInner = innerR - innerL;
    const minInner = Math.min(fullInner, mini ? fullInner * 0.6 : Math.max(180, fullInner * 0.35));
    const inner = Math.max(minInner, Math.min(fullInner, contentW));
    const dx = (fullInner - inner) / 2;
    if (dx > 0.5) {
      for (const b of books) b.x += dx;
      innerL += dx;
      innerR = innerL + inner;
      caseL = innerL - sidePanel;
      caseR = innerR + sidePanel;
    }
  }

  const shelfFloor = (r: number) => top + pitch * (r + 1) - plankH;

  // ---- paint: case, back panel, gauge ----
  const back = mixColor(ink.bg, ink.text, ink.light ? 0.05 : 0.07);
  const backDeep = mixColor(ink.bg, ink.text, ink.light ? 0.11 : 0.02);
  const woodBase = ink.light ? WOOD_LIGHT : mixColor(WOOD_DARK, WOOD_LIGHT, 0.45);
  const wood = mixColor(woodBase, ink.bg, ink.light ? 0.08 : 0.22);
  const woodDeep = mixColor(WOOD_DARK, ink.bg, ink.light ? 0.05 : 0.3);
  const caseTop = top;
  const caseBottom = top + pitch * rowsUsed;

  ctx.globalAlpha = 1;
  const bg = ctx.createLinearGradient(0, caseTop, 0, caseBottom);
  bg.addColorStop(0, backDeep);
  bg.addColorStop(1, back);
  ctx.fillStyle = bg;
  ctx.fillRect(caseL, caseTop, caseR - caseL, caseBottom - caseTop);

  // Gauge lines: the shared value scale on the back panel of each shelf.
  const ticks = niceTicks(0, vmax, mini ? 2 : maxBookH > 120 ? 4 : 3, false);
  const tickVals = ticks.ticks.filter((t) => t > 0 && t <= vmax * 1.0001);
  if (!mini) {
    ctx.font = smallFont;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let r = 0; r < rowsUsed; r++) {
      const floor = shelfFloor(r);
      for (const t of tickVals) {
        const y = floor - (t / vmax) * maxBookH;
        if (!Number.isFinite(y)) continue;
        ctx.strokeStyle = withAlpha(ink.text, ink.light ? 0.1 : 0.12);
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.moveTo(innerL, Math.round(y) + 0.5);
        ctx.lineTo(innerR, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = ink.muted;
        ctx.fillText(formatAxisValue(t, ticks.step), caseL - 4, y);
      }
    }
  }

  // ---- shelves (planks) + side panels ----
  const drawWood = (x: number, y: number, w: number, h: number, seed: number, vertical: boolean) => {
    if (!(w > 0) || !(h > 0)) return;
    const g = vertical ? ctx.createLinearGradient(x, 0, x + w, 0) : ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, mixColor(wood, "#ffffff", 0.14));
    g.addColorStop(0.45, wood);
    g.addColorStop(1, woodDeep);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    if (mini) return;
    const rnd = artRandom(seed);
    ctx.lineWidth = 0.7;
    const lines = vertical ? Math.max(2, Math.floor(w / 2.5)) : Math.max(2, Math.floor(h / 2.2));
    for (let i = 0; i < lines; i++) {
      ctx.strokeStyle = withAlpha(woodDeep, 0.18 + rnd() * 0.22);
      ctx.beginPath();
      if (vertical) {
        const gx = x + ((i + 0.5) / lines) * w;
        ctx.moveTo(gx, y);
        const steps = 6;
        for (let k = 1; k <= steps; k++) ctx.lineTo(gx + Math.sin(k * 1.7 + rnd() * 2) * 0.8, y + (k / steps) * h);
      } else {
        const gy = y + ((i + 0.5) / lines) * h;
        ctx.moveTo(x, gy);
        const steps = Math.max(4, Math.floor(w / 40));
        const ph = rnd() * 6;
        for (let k = 1; k <= steps; k++) ctx.lineTo(x + (k / steps) * w, gy + Math.sin(k * 0.9 + ph) * 0.9);
      }
      ctx.stroke();
    }
    // A knot or two on long planks.
    if (!vertical && w > 160) {
      const kx = x + w * (0.2 + rnd() * 0.6);
      const ky = y + h * 0.5;
      ctx.strokeStyle = withAlpha(woodDeep, 0.45);
      ctx.beginPath();
      ctx.ellipse(kx, ky, Math.max(0.5, h * 0.55), Math.max(0.5, h * 0.22), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  };

  drawWood(caseL, caseTop, sidePanel, caseBottom - caseTop, 11, true);
  drawWood(caseR - sidePanel, caseTop, sidePanel, caseBottom - caseTop, 12, true);
  // Crown board across the top of the case.
  drawWood(caseL - (mini ? 0 : 2), caseTop, caseR - caseL + (mini ? 0 : 4), mini ? 2 : 5, 13, false);

  // ---- books ----
  ctx.textBaseline = "middle";
  const measureTitle = artMeasureTitle(env, yi);
  const sizeTitle = hasSize ? `Mean of ${fieldName(env, si)}` : "";
  shelves.forEach((s, r) => {
    const floor = shelfFloor(r);
    // Soft contact shadow behind the row.
    if (!mini) {
      const sh = ctx.createLinearGradient(0, floor - 10, 0, floor);
      sh.addColorStop(0, withAlpha(ink.light ? ink.text : "#000000", 0));
      sh.addColorStop(1, withAlpha(ink.light ? ink.text : "#000000", 0.16));
      ctx.fillStyle = sh;
      ctx.fillRect(innerL, floor - 10, innerR - innerL, 10);
    }
    for (const b of s) paintBook(ctx, env, b, floor, fpx, spineFont, maxBookH + headroom - b.h * Math.cos(b.lean), mini);
    // Bookend at the right of the row (and the left of the first shelf).
    const last = s[s.length - 1]!;
    const endH = Math.max(6, Math.min(mini ? maxBookH * 0.4 : 64, maxBookH * 0.34));
    const endX = Math.min(innerR - bookendW - 1, last.x + last.w + baseW * 0.12);
    paintBookend(ctx, env, endX, floor, bookendW, endH, false);
    const first = s[0]!;
    const firstL = first.x - first.h * Math.sin(-first.lean);
    if (!mini && firstL - innerL > bookendW + 2) paintBookend(ctx, env, firstL - bookendW - 2, floor, bookendW, endH, true);
    drawWood(caseL, floor, caseR - caseL, plankH, 101 + r, false);
    // Plank front lip highlight.
    ctx.globalAlpha = 1;
    ctx.fillStyle = withAlpha("#ffffff", ink.light ? 0.25 : 0.12);
    ctx.fillRect(caseL, floor, caseR - caseL, 1);
  });

  // ---- hits (one per book, axis-aligned box of the drawn spine) ----
  for (const b of books) {
    const r = shelves.findIndex((s) => s.includes(b));
    const floor = shelfFloor(Math.max(0, r));
    const cosA = Math.cos(b.lean);
    const sinA = Math.sin(-b.lean);
    const left = b.x - b.h * sinA;
    const right = b.x + b.w * cosA;
    const hTop = floor - b.h * cosA - b.w * sinA;
    const x0 = Math.max(0, left);
    const y0 = Math.max(0, Math.min(hTop, floor - 1));
    const x1 = Math.min(env.w, Math.max(right, x0 + 1));
    const y1 = Math.min(env.h, floor);
    const columns = [fieldName(env, xi), measureTitle];
    const row: (string | number)[] = [b.label, b.value];
    if (hasSize && Number.isFinite(b.thickRaw)) {
      columns.push(sizeTitle);
      row.push(b.thickRaw);
    }
    hitRect(env, x0, y0, x1 - x0, Math.max(1, y1 - y0), [[xi, b.label]], firstRowIndex(rows, xi, b.label), { columns, row });
  }

  // ---- header + footer annotations ----
  if (!mini) {
    ctx.globalAlpha = 1;
    ctx.font = smallFont;
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    const head = hasSize
      ? `Spine height = ${measureTitle} · thickness = ${sizeTitle.toLowerCase()}`
      : `Spine height = ${measureTitle}`;
    ctx.fillText(fitTextEllipsis(ctx, head, plot.right - plot.left), plot.left, plot.top);
    if (noteLines.length) {
      let y = caseBottom + 6;
      for (const line of noteLines) {
        ctx.fillText(line, plot.left, y);
        y += spx + 4;
      }
    }
  }
  ctx.globalAlpha = 1;
}

function paintBook(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  b: Book,
  floor: number,
  fpx: number,
  spineFont: string,
  room: number,
  mini: boolean,
): void {
  const { ink } = env;
  const rnd = artRandom(b.seed ^ 0x9e3779b9);
  const w = b.w;
  const h = b.h;
  if (!(w > 0) || !(h > 0) || !Number.isFinite(b.x) || !Number.isFinite(floor)) return;
  const fill = b.leather ? mixColor(b.color, LEATHER, 0.38) : mixColor(b.color, CLOTH_SHADE, 0.12);
  const dark = mixColor(fill, CLOTH_SHADE, 0.45);
  const lift = mixColor(fill, "#ffffff", 0.28);

  ctx.save();
  // Pivot at the bottom-left corner for leaning books (they rest on that corner).
  ctx.translate(b.x, floor);
  if (b.lean) ctx.rotate(b.lean);
  ctx.globalAlpha = env.alpha;

  // Cast shadow on the back panel (light from the upper left).
  if (!mini) {
    ctx.fillStyle = withAlpha(ink.light ? ink.text : "#000000", ink.light ? 0.1 : 0.3);
    ctx.fillRect(w * 0.5, -h + 3, w * 0.5 + 3, h - 3);
  }
  // Spine body: rounded cylinder shading.
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, dark);
  g.addColorStop(0.28, lift);
  g.addColorStop(0.55, fill);
  g.addColorStop(1, dark);
  ctx.fillStyle = g;
  const rad = Math.min(2, w * 0.2, h * 0.2);
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(0, -h, w, h, [rad, rad, 0, 0]);
  else ctx.rect(0, -h, w, h);
  ctx.fill();

  if (!mini) {
    // Cloth weave / leather grain speckle.
    const specks = Math.min(36, Math.floor((w * h) / 70));
    for (let i = 0; i < specks; i++) {
      const sx = rnd() * w;
      const sy = -rnd() * h;
      ctx.fillStyle = withAlpha(rnd() < 0.5 ? "#ffffff" : "#000000", b.leather ? 0.07 : 0.05);
      ctx.fillRect(sx, sy, b.leather ? 1.5 : 1, b.leather ? 1 : 0.6);
    }
    // Fine horizontal weave lines on cloth.
    if (!b.leather) {
      ctx.strokeStyle = withAlpha("#000000", 0.05);
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      for (let y = -h + 2; y < -1; y += 3) {
        ctx.moveTo(0.5, y);
        ctx.lineTo(w - 0.5, y);
      }
      ctx.stroke();
    }
  }

  // Gilt bands (leather gets raised ribs + double bands).
  const giltColor = ink.light ? mixColor(GILT, GILT_DEEP, 0.25) : GILT;
  const band = (y: number, t: number) => {
    if (y < -h + 1 || y > -1) return;
    const gg = ctx.createLinearGradient(0, 0, w, 0);
    gg.addColorStop(0, mixColor(giltColor, GILT_DEEP, 0.6));
    gg.addColorStop(0.35, mixColor(giltColor, "#ffffff", 0.35));
    gg.addColorStop(1, mixColor(giltColor, GILT_DEEP, 0.7));
    ctx.fillStyle = gg;
    ctx.fillRect(0.5, y, Math.max(0.5, w - 1), t);
  };
  const bt = mini ? 1 : Math.max(1, Math.min(2.5, w * 0.07));
  if (h > (mini ? 10 : 22)) {
    band(-h + h * 0.07, bt);
    band(-h * 0.07 - bt, bt);
    if (!mini && (b.leather || h > 90)) {
      band(-h + h * 0.07 + bt * 2.2, bt * 0.6);
      band(-h * 0.07 - bt * 3.2, bt * 0.6);
    }
  }
  if (b.leather && !mini && h > 60) {
    // Raised ribs (hubs) across the spine.
    for (const f of [0.3, 0.5, 0.7]) {
      const y = -h * f;
      ctx.fillStyle = withAlpha("#000000", 0.22);
      ctx.fillRect(0, y + 1.5, w, 1.5);
      ctx.fillStyle = withAlpha("#ffffff", 0.18);
      ctx.fillRect(0, y, w, 1.5);
    }
  }

  // Spine edge lines.
  ctx.strokeStyle = withAlpha(mixColor(fill, "#000000", 0.5), 0.6);
  ctx.lineWidth = mini ? 0.5 : 0.8;
  ctx.strokeRect(0.25, -h + 0.25, Math.max(0.5, w - 0.5), Math.max(0.5, h - 0.5));

  // Title (rotated, reading bottom to top) — inside when it fits, above when not.
  if (!mini) {
    ctx.globalAlpha = 1;
    ctx.font = spineFont;
    const value = artValueLabel(b.value);
    const inner = h - h * 0.16 - 8;
    const canInside = w >= fpx + 3;
    const darkFill = relativeLuminance(fill) < 0.22;
    const textInk = darkFill ? mixColor(GILT, "#ffffff", 0.25) : inkOn(fill);
    const full = `${b.label}  ${value}`;
    const fullW = ctx.measureText(full).width;
    ctx.textBaseline = "middle";
    const minLabW = ctx.measureText(`${b.label.slice(0, 3)}…`).width;
    if (canInside && inner >= Math.min(fullW, minLabW)) {
      const fits = fullW <= inner;
      ctx.save();
      ctx.translate(w / 2, -h * 0.08 - 4);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = "left";
      ctx.fillStyle = textInk;
      ctx.fillText(fits ? full : fitTextEllipsis(ctx, b.label, inner), 0, 0);
      ctx.restore();
      // Value didn't fit on the spine: print it above the book.
      if (!fits) drawAbove(ctx, env, value, w, h, room, fpx, spineFont);
    } else if (!drawAbove(ctx, env, full, w, h, room, fpx, spineFont)) {
      drawAbove(ctx, env, value, w, h, room, fpx, spineFont);
    }
  }
  ctx.restore();
}

/** Label above a book: horizontal when it fits the spine, else stood up; false when there is no room. */
function drawAbove(
  ctx: CanvasRenderingContext2D,
  env: OddEnv,
  text: string,
  w: number,
  h: number,
  room: number,
  fpx: number,
  font: string,
): boolean {
  if (!text || !(room > fpx)) return false;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.font = font;
  ctx.fillStyle = env.ink.muted;
  ctx.textBaseline = "middle";
  const tw = ctx.measureText(text).width;
  let ok = false;
  if (tw <= w * 1.1) {
    ctx.textAlign = "center";
    ctx.fillText(text, w / 2, -h - fpx * 0.55 - 2);
    ok = true;
  } else if (tw + 6 <= room) {
    // Narrow spine: stand the label up on top of the book.
    ctx.translate(w / 2, -h - 3);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = "left";
    ctx.fillText(text, 0, 0);
    ok = true;
  }
  ctx.restore();
  return ok;
}

function paintBookend(ctx: CanvasRenderingContext2D, env: OddEnv, x: number, floor: number, w: number, h: number, mirror: boolean): void {
  if (!(w > 0) || !(h > 0) || !Number.isFinite(x)) return;
  const { ink } = env;
  const metal = mixColor(BOOKEND_METAL, ink.light ? ink.text : ink.bg, 0.25);
  ctx.save();
  ctx.globalAlpha = env.alpha;
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(mirror ? 1 : 0, mixColor(metal, "#ffffff", 0.35));
  g.addColorStop(mirror ? 0 : 1, mixColor(metal, "#000000", 0.35));
  ctx.fillStyle = g;
  ctx.beginPath();
  // Rounded-top slab with a foot plate tucked under the books.
  const r = Math.min(w, h) * 0.9;
  ctx.moveTo(x, floor);
  ctx.lineTo(x, floor - h + r * 0.3);
  ctx.quadraticCurveTo(x, floor - h, x + w * 0.5, floor - h);
  ctx.quadraticCurveTo(x + w, floor - h, x + w, floor - h + r * 0.3);
  ctx.lineTo(x + w, floor);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = withAlpha(mixColor(metal, "#000000", 0.5), 0.7);
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.restore();
}
