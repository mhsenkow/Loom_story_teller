// =================================================================
// Loom — Stained glass (art chart)
// =================================================================
// Categories become panes of a cathedral window: a squarified treemap of
// jewel-tone glass inside a gothic arched stone frame, joined by thick lead
// came, mottled and lit as if the sun shines through from the upper left.
//
// Encoding: xi = pane category; yi = measure (aggregated, count when -1);
// ci = optional group (each group is a "bay" with heavier lead, panes take
// the group's palette color); si unused.
//
// Truthfulness: the data area is the rectangular body of the window only;
// pane AREA is proportional to the value (squarified treemap, no insets).
// Shard lines inside a pane are decorative leading of the same glass and do
// not change its area. The arched tympanum above is decorative clear glass.
// Non-positive groups and panes beyond Top N are listed in the footer note.
// =================================================================
import { formatAxisValue } from "../../chartAxes";
import { categoryIndex, inkOn, inkShadow, mixColor, withAlpha } from "../../chartInk";
import { fitTextEllipsis } from "../../chartLayout";
import { chartTypeRamp } from "../../chartType";
import { groupSum } from "../../oddChartsRec";
import { basePlot, fieldName, firstRowIndex, hitRect, oddFont, percentLabel, wrapText, type OddEnv } from "../oddShared";
import { artAggregate, artCap, artMeasureTitle, artRandom, artValueLabel, drawArtLegend, hashString } from "./artShared";

// ---- material constants (artistic base tints, mixed with theme ink) --------
/** Lead came: near-black warm grey. */
const LEAD = "#2b2724";
/** Solder bead highlight on the lead. */
const SOLDER = "#9c968e";
/** Limestone window surround. */
const STONE = "#a99c88";
/** Sunlight tint used for the glow and the clear tympanum glass. */
const SUN = "#fff1cc";
/** Deep tone glass shades toward (gives palette colors a jewel depth). */
const GLASS_DEEP = "#120a1e";

const SEP = "\u001f";

type Pane = { label: string; group: string | null; value: number; color: string; x: number; y: number; w: number; h: number; seed: number };
type Rect = { x: number; y: number; w: number; h: number };

/** Squarified treemap (Bruls et al.). Values must be > 0, sorted descending. */
export function squarify(values: number[], r: Rect): Rect[] {
  const out: Rect[] = [];
  const total = values.reduce((a, b) => a + b, 0);
  let { x, y, w, h } = r;
  if (!(total > 0) || !(w > 0) || !(h > 0)) return values.map(() => ({ x, y, w: 0, h: 0 }));
  const scale = (w * h) / total;
  const areas = values.map((v) => Math.max(0, v) * scale);
  const worst = (row: number[], side: number) => {
    let s = 0;
    let mx = 0;
    let mn = Infinity;
    for (const a of row) {
      s += a;
      if (a > mx) mx = a;
      if (a < mn) mn = a;
    }
    if (!(s > 0) || !(mn > 0)) return Infinity;
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  let i = 0;
  while (i < areas.length) {
    const side = Math.max(1e-9, Math.min(w, h));
    const row = [areas[i]!];
    let best = worst(row, side);
    let j = i + 1;
    while (j < areas.length) {
      row.push(areas[j]!);
      const nw = worst(row, side);
      if (nw > best) {
        row.pop();
        break;
      }
      best = nw;
      j++;
    }
    const rs = row.reduce((a, b) => a + b, 0);
    const last = j >= areas.length;
    if (w >= h) {
      const cw = last ? w : h > 0 ? Math.min(w, rs / h) : 0;
      let yy = y;
      row.forEach((a, k) => {
        const rh = k === row.length - 1 ? y + h - yy : rs > 0 ? (a / rs) * h : 0;
        out.push({ x, y: yy, w: cw, h: Math.max(0, rh) });
        yy += rh;
      });
      x += cw;
      w = Math.max(0, w - cw);
    } else {
      const rh = last ? h : w > 0 ? Math.min(h, rs / w) : 0;
      let xx = x;
      row.forEach((a, k) => {
        const cw = k === row.length - 1 ? x + w - xx : rs > 0 ? (a / rs) * w : 0;
        out.push({ x: xx, y, w: Math.max(0, cw), h: rh });
        xx += cw;
      });
      y += rh;
      h = Math.max(0, h - rh);
    }
    i = j;
  }
  return out;
}

function fontPx(env: OddEnv, size: number): number {
  return Math.max(size, chartTypeRamp(env.opts.axisFontSize).mark);
}

/** Gothic window outline: rectangle body with a pointed arch of height `archH`. */
function windowPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, archH: number): void {
  const a = Math.max(0, Math.min(archH, h));
  const spring = y + a;
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, spring);
  // Gently pointed: near-round shoulders with a soft apex (reads as gothic on tall windows, segmental on wide ones).
  ctx.bezierCurveTo(x, spring - a * 0.62, x + w * 0.3, y + a * 0.05, x + w / 2, y);
  ctx.bezierCurveTo(x + w * 0.7, y + a * 0.05, x + w, spring - a * 0.62, x + w, spring);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Category totals (optionally nested under a group) + bookkeeping for the footer note. */
function collectPanes(rows: unknown[][], env: OddEnv, xi: number, yi: number, ci: number, cap: number) {
  const how = artAggregate(env, yi);
  const nested = ci >= 0 && ci !== xi;
  const src = nested ? rows.map((r) => [`${String(r[ci] ?? "")}${SEP}${String(r[xi] ?? "")}`, yi >= 0 ? r[yi] : null]) : rows;
  const all = groupSum(src, nested ? 0 : xi, yi >= 0 ? (nested ? 1 : yi) : -1, how);
  const bad = (s: string) => s === "" || s === "null" || s === "undefined";
  const valid: { label: string; group: string | null; value: number }[] = [];
  let nonPositive = 0;
  for (const [k, v] of all) {
    let label = k;
    let group: string | null = null;
    if (nested) {
      const at = k.indexOf(SEP);
      group = k.slice(0, at);
      label = k.slice(at + 1);
      if (bad(group)) group = "(none)";
    }
    if (bad(label)) continue;
    if (!Number.isFinite(v) || v <= 0) {
      nonPositive++;
      continue;
    }
    valid.push({ label, group, value: v });
  }
  const shown = valid.slice(0, Math.max(1, cap));
  const hidden = valid.slice(shown.length);
  const total = valid.reduce((a, d) => a + d.value, 0);
  const hiddenSum = hidden.reduce((a, d) => a + d.value, 0);
  return { shown, hiddenCount: hidden.length, hiddenSum, total, nonPositive, nested };
}

export function drawStainedGlass(
  ctx: CanvasRenderingContext2D,
  rows: unknown[][],
  env: OddEnv,
  xi: number,
  yi: number,
  ci: number,
  _si: number,
): string | void {
  if (xi < 0) return "Stained glass needs a category column for the panes";
  const { ink, mini, colors } = env;
  const cap = artCap(env, mini ? 14 : 24);
  const data = collectPanes(rows, env, xi, yi, ci, cap);
  if (!data.shown.length) {
    return data.nonPositive > 0 ? "Stained glass needs positive values — every group here is zero or negative" : "No values to set in glass";
  }
  const plot = basePlot(env);
  const pw = Math.max(1, plot.right - plot.left);
  const ph = Math.max(1, plot.bottom - plot.top);
  const alpha = Math.max(0.05, Math.min(1, Number.isFinite(env.alpha) ? env.alpha : 0.85));
  const shownSum = data.shown.reduce((a, d) => a + d.value, 0);
  const measure = artMeasureTitle(env, yi);

  // ---- footer note (full size) --------------------------------------------
  const notes: string[] = [];
  let footerLines: string[] = [];
  const footPx = fontPx(env, 11);
  if (!mini) {
    notes.push(`Pane area ∝ ${measure}`);
    if (data.hiddenCount > 0) {
      notes.push(`${data.hiddenCount} more not shown (${artValueLabel(data.hiddenSum)}, ${percentLabel(data.total > 0 ? data.hiddenSum / data.total : 0)} of total)`);
    }
    if (data.nonPositive > 0) notes.push(`${data.nonPositive} zero/negative ${data.nonPositive === 1 ? "group" : "groups"} omitted`);
    ctx.font = oddFont(env, 11);
    footerLines = wrapText(ctx, notes.join(" · "), pw, 2);
  }
  const footerH = mini ? 0 : footerLines.length * (footPx + 4) + 6;

  // ---- window geometry ----------------------------------------------------
  const regionH = Math.max(1, ph - footerH);
  const winW = Math.max(1, Math.min(pw, regionH * 2));
  const winX = plot.left + (pw - winW) / 2;
  const winY = plot.top;
  const winH = regionH;
  const frame = mini ? Math.max(2, Math.min(winW, winH) * 0.03) : Math.max(6, Math.min(16, Math.min(winW, winH) * 0.035));
  const archOuter = Math.max(0, Math.min(winW * (mini ? 0.26 : 0.34), winH * (mini ? 0.24 : 0.28)));
  const ix = winX + frame;
  const iy = winY + frame;
  const iw = Math.max(1, winW - frame * 2);
  const ih = Math.max(1, winH - frame * 2);
  const archH = Math.max(0, archOuter - frame * 0.4);
  const leadW = mini ? 1.2 : Math.max(2.2, Math.min(5, Math.min(iw, ih) * 0.011));
  const transom = leadW * 1.8;
  const body: Rect = { x: ix, y: iy + archH + transom / 2, w: iw, h: Math.max(1, ih - archH - transom / 2) };

  const lead = mixColor(LEAD, inkShadow(ink), 0.3);
  const solder = mixColor(SOLDER, ink.text, 0.15);
  const stone = mixColor(STONE, ink.muted, ink.light ? 0.25 : 0.45);
  const sun = mixColor(SUN, ink.text, ink.light ? 0 : 0.1);
  const deep = mixColor(GLASS_DEEP, ink.bg, 0.2);

  // ---- stone frame with halo of light -------------------------------------
  ctx.save();
  windowPath(ctx, winX, winY, winW, winH, archOuter);
  if (!mini) {
    ctx.shadowColor = withAlpha(sun, ink.light ? 0.35 : 0.28);
    ctx.shadowBlur = Math.min(28, frame * 2.2);
  }
  const sg = ctx.createLinearGradient(winX, winY, winX + winW, winY + winH);
  sg.addColorStop(0, mixColor(stone, sun, 0.25));
  sg.addColorStop(1, mixColor(stone, lead, 0.35));
  ctx.fillStyle = sg;
  ctx.fill();
  ctx.restore();
  if (!mini) {
    // chisel line + bevel
    ctx.strokeStyle = withAlpha(mixColor(stone, lead, 0.6), 0.8);
    ctx.lineWidth = 1;
    windowPath(ctx, winX + frame * 0.45, winY + frame * 0.45, winW - frame * 0.9, winH - frame * 0.9, Math.max(0, archOuter - frame * 0.2));
    ctx.stroke();
  }

  // ---- glass: clip to window interior --------------------------------------
  ctx.save();
  windowPath(ctx, ix, iy, iw, ih, archH);
  ctx.fillStyle = lead;
  ctx.fill();
  ctx.clip();

  // Tympanum: decorative clear glass + rose tracery (not data).
  const tympH = archH + transom / 2;
  if (tympH > 2) {
    const tg = ctx.createLinearGradient(ix, iy, ix, iy + tympH);
    tg.addColorStop(0, withAlpha(mixColor(sun, ink.bg, 0.15), 0.95));
    tg.addColorStop(1, withAlpha(mixColor(sun, stone, 0.45), 0.9));
    ctx.fillStyle = tg;
    ctx.globalAlpha = alpha;
    ctx.fillRect(ix, iy, iw, tympH);
    ctx.globalAlpha = 1;
    const rr = Math.min(archH * 0.36, iw * 0.16);
    if (rr > 3) {
      const cx = ix + iw / 2;
      const cy = iy + archH * 0.6;
      const petals = mini ? 4 : 8;
      ctx.strokeStyle = lead;
      ctx.lineWidth = leadW * 0.8;
      if (!mini) {
        // tracery spokes fanning from the rose to the arch
        const spokes = 9;
        for (let k = 0; k < spokes; k++) {
          const a = Math.PI + 0.3 + (k / (spokes - 1)) * (Math.PI - 0.6);
          const ex = cx + Math.cos(a) * iw;
          const ey = cy + Math.sin(a) * iw;
          ctx.fillStyle = withAlpha(mixColor(sun, colors[k % colors.length]!, 0.22), 0.5 * alpha);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(ex, ey);
          const a2 = Math.PI + 0.3 + ((k + 1) / (spokes - 1)) * (Math.PI - 0.6);
          if (k < spokes - 1) ctx.lineTo(cx + Math.cos(a2) * iw, cy + Math.sin(a2) * iw);
          ctx.closePath();
          if (k < spokes - 1 && k % 2 === 0) ctx.fill();
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
          ctx.lineTo(ex, ey);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(cx, cy, rr * 1.06, 0, Math.PI * 2);
        ctx.fillStyle = withAlpha(mixColor(sun, ink.bg, 0.1), alpha);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.stroke();
      for (let p = 0; p < petals; p++) {
        const a = (p / petals) * Math.PI * 2 - Math.PI / 2;
        const px = cx + Math.cos(a) * rr * 0.55;
        const py = cy + Math.sin(a) * rr * 0.55;
        ctx.beginPath();
        ctx.arc(px, py, rr * 0.42, 0, Math.PI * 2);
        ctx.fillStyle = withAlpha(mixColor(sun, colors[p % colors.length]!, 0.55), 0.55 * alpha);
        ctx.fill();
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, rr * 0.18, 0, Math.PI * 2);
      ctx.fillStyle = withAlpha(mixColor(sun, colors[0]!, 0.3), alpha);
      ctx.fill();
      ctx.stroke();
    }
    // transom bar
    ctx.fillStyle = lead;
    ctx.fillRect(ix, iy + archH - transom / 2, iw, transom);
  }

  // ---- panes ---------------------------------------------------------------
  const panes: Pane[] = [];
  const groupIdx = data.nested ? categoryIndex(rows, ci) : null;
  const groupRects: Rect[] = [];
  const colorFor = (i: number, group: string | null, k: number): string => {
    if (group != null && groupIdx) {
      const gi = groupIdx.get(group) ?? 0;
      const base = colors[gi % colors.length]!;
      const shift = ((k % 5) - 2) * 0.1;
      return shift >= 0 ? mixColor(base, sun, shift) : mixColor(base, deep, -shift);
    }
    const base = colors[i % colors.length]!;
    const lap = Math.floor(i / Math.max(1, colors.length));
    return lap === 0 ? base : lap % 2 ? mixColor(base, deep, 0.22) : mixColor(base, sun, 0.22);
  };
  if (data.nested) {
    const groups = new Map<string, { label: string; group: string | null; value: number }[]>();
    for (const d of data.shown) {
      const g = d.group ?? "";
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push(d);
    }
    const gl = [...groups.entries()].map(([g, items]) => ({ g, items, sum: items.reduce((a, d) => a + d.value, 0) })).sort((a, b) => b.sum - a.sum);
    const grs = squarify(gl.map((g) => g.sum), body);
    gl.forEach((g, gi) => {
      const gr = grs[gi]!;
      groupRects.push(gr);
      const rs = squarify(g.items.map((d) => d.value), gr);
      g.items.forEach((d, k) => {
        const r = rs[k]!;
        panes.push({ ...d, color: colorFor(panes.length, d.group, k), ...r, seed: hashString(`${d.group}${SEP}${d.label}`) });
      });
    });
  } else {
    const rs = squarify(data.shown.map((d) => d.value), body);
    data.shown.forEach((d, i) => {
      panes.push({ ...d, color: colorFor(i, null, i), ...rs[i]!, seed: hashString(d.label) });
    });
  }

  // backlight: the sky seen through the glass (shows through at < 100% opacity)
  const bl = ctx.createLinearGradient(body.x, body.y, body.x + body.w, body.y + body.h);
  bl.addColorStop(0, sun);
  bl.addColorStop(1, mixColor(sun, deep, 0.35));
  ctx.fillStyle = bl;
  ctx.fillRect(body.x, body.y, body.w, body.h);

  const blobBudget = mini ? 2 : 34;
  for (const p of panes) {
    if (!(p.w > 0.3 && p.h > 0.3)) continue;
    const rnd = artRandom(p.seed);
    // base glass: lit top-left → deep bottom-right
    const g = ctx.createLinearGradient(p.x, p.y, p.x + p.w, p.y + p.h);
    g.addColorStop(0, mixColor(p.color, sun, ink.light ? 0.28 : 0.26));
    g.addColorStop(0.55, p.color);
    g.addColorStop(1, mixColor(p.color, deep, 0.35));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = g;
    ctx.fillRect(p.x, p.y, p.w, p.h);

    ctx.save();
    ctx.beginPath();
    ctx.rect(p.x, p.y, p.w, p.h);
    ctx.clip();
    // decorative shard leading (same glass, slightly different tint either side)
    if (!mini && p.w > 46 && p.h > 46) {
      const shards = p.w * p.h > 40000 ? 2 : 1;
      for (let s = 0; s < shards; s++) {
        const vertical = p.w > p.h ? rnd() < 0.7 : rnd() < 0.3;
        let x0: number, y0: number, x1: number, y1: number;
        if (vertical) {
          x0 = p.x + p.w * (0.3 + rnd() * 0.4);
          x1 = p.x + p.w * (0.3 + rnd() * 0.4);
          y0 = p.y;
          y1 = p.y + p.h;
        } else {
          y0 = p.y + p.h * (0.3 + rnd() * 0.4);
          y1 = p.y + p.h * (0.3 + rnd() * 0.4);
          x0 = p.x;
          x1 = p.x + p.w;
        }
        ctx.beginPath();
        if (vertical) {
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.lineTo(p.x, p.y + p.h);
        } else {
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.lineTo(p.x + p.w, p.y);
        }
        ctx.closePath();
        ctx.fillStyle = rnd() < 0.5 ? withAlpha(sun, 0.12) : withAlpha(deep, 0.14);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = lead;
        ctx.lineWidth = Math.max(1, leadW * 0.7);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.globalAlpha = alpha;
      }
    }
    // mottling: seeded translucent blobs (cathedral-glass texture)
    const nBlobs = Math.max(1, Math.min(blobBudget, Math.round((p.w * p.h) / 500)));
    const swirl = rnd() * Math.PI;
    for (let b = 0; b < nBlobs; b++) {
      const bx = p.x + rnd() * p.w;
      const by = p.y + rnd() * p.h;
      const br = Math.max(0.5, Math.min(p.w, p.h) * (0.05 + rnd() * 0.16));
      ctx.beginPath();
      ctx.ellipse(bx, by, br * 2.2, br * 0.8, swirl + (rnd() - 0.5) * 0.8, 0, Math.PI * 2);
      ctx.fillStyle = rnd() < 0.45 ? withAlpha(sun, 0.05 + rnd() * 0.08) : withAlpha(deep, 0.05 + rnd() * 0.09);
      ctx.fill();
    }
    // seeds (tiny trapped bubbles)
    if (!mini) {
      const nSeeds = Math.min(10, Math.round((p.w * p.h) / 2500));
      ctx.fillStyle = withAlpha(sun, 0.4);
      for (let b = 0; b < nSeeds; b++) {
        ctx.beginPath();
        ctx.arc(p.x + rnd() * p.w, p.y + rnd() * p.h, 0.6 + rnd() * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // ---- sunlight through the window (one radial glow + a soft glare band) --
  const sunG = ctx.createRadialGradient(ix + iw * 0.22, iy + ih * 0.12, 0, ix + iw * 0.22, iy + ih * 0.12, Math.max(iw, ih) * 0.9);
  sunG.addColorStop(0, withAlpha(sun, ink.light ? 0.24 : 0.26));
  sunG.addColorStop(0.5, withAlpha(sun, 0.07));
  sunG.addColorStop(1, withAlpha(deep, 0.16));
  ctx.fillStyle = sunG;
  ctx.fillRect(ix, iy, iw, ih);
  if (!mini) {
    const gl = ctx.createLinearGradient(ix, iy, ix + iw, iy + ih);
    gl.addColorStop(0.28, withAlpha(sun, 0));
    gl.addColorStop(0.36, withAlpha(sun, 0.1));
    gl.addColorStop(0.42, withAlpha(sun, 0));
    ctx.fillStyle = gl;
    ctx.fillRect(ix, iy, iw, ih);
  }

  // ---- lead came between panes (rounded, with solder sheen) ----------------
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = lead;
  ctx.lineWidth = leadW;
  for (const p of panes) if (p.w > 0 && p.h > 0) ctx.strokeRect(p.x, p.y, p.w, p.h);
  if (groupRects.length > 1) {
    ctx.lineWidth = leadW * 2;
    for (const r of groupRects) if (r.w > 0 && r.h > 0) ctx.strokeRect(r.x, r.y, r.w, r.h);
  }
  if (!mini) {
    ctx.strokeStyle = withAlpha(solder, 0.45);
    ctx.lineWidth = Math.max(0.6, leadW * 0.22);
    for (const p of panes) {
      if (!(p.w > 0 && p.h > 0)) continue;
      ctx.beginPath();
      ctx.moveTo(p.x - leadW * 0.15, p.y + p.h - leadW * 0.15);
      ctx.lineTo(p.x - leadW * 0.15, p.y - leadW * 0.15);
      ctx.lineTo(p.x + p.w - leadW * 0.15, p.y - leadW * 0.15);
      ctx.stroke();
    }
  }
  ctx.restore();
  // outer rim of lead along the frame
  ctx.strokeStyle = lead;
  ctx.lineWidth = leadW * 1.4;
  windowPath(ctx, ix, iy, iw, ih, archH);
  ctx.stroke();

  // ---- labels (on small lead cartouches for legibility over glass) --------
  if (!mini) {
    const labPx = fontPx(env, 12);
    const valPx = fontPx(env, 11);
    const showValues = env.opts.showDataLabels !== false;
    const plateFill = withAlpha(lead, 0.72);
    const plateText = inkOn(lead);
    for (const p of panes) {
      const room = p.w - leadW * 2 - 10;
      if (room < 30 || p.h < labPx + leadW * 2 + 8) continue;
      const twoLines = showValues && p.h >= labPx + valPx + leadW * 2 + 14;
      ctx.font = oddFont(env, 12, 600);
      const label = fitTextEllipsis(ctx, p.label, room - 8);
      if (!label) continue;
      const share = shownSum > 0 && data.total > 0 ? p.value / data.total : 0;
      const labelW = ctx.measureText(label).width;
      ctx.font = oddFont(env, 11);
      const val = twoLines ? fitTextEllipsis(ctx, `${formatAxisValue(p.value)} · ${percentLabel(share)}`, room - 8) : "";
      const tw = Math.max(labelW, val ? ctx.measureText(val).width : 0);
      const bw = Math.min(room, tw + 10);
      const bh = twoLines && val ? labPx + valPx + 9 : labPx + 6;
      const bx = p.x + leadW + 4;
      const by = p.y + leadW + 4;
      roundRectPath(ctx, bx, by, bw, bh, 3);
      ctx.fillStyle = plateFill;
      ctx.fill();
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = plateText;
      ctx.font = oddFont(env, 12, 600);
      ctx.fillText(label, bx + 5, by + 3);
      if (twoLines && val) {
        ctx.font = oddFont(env, 11);
        ctx.fillStyle = withAlpha(plateText, 0.82);
        ctx.fillText(val, bx + 5, by + 5 + labPx);
      }
    }
  }

  // ---- hits ---------------------------------------------------------------
  const columns = data.nested ? [fieldName(env, xi), fieldName(env, ci), measure] : [fieldName(env, xi), measure];
  for (const p of panes) {
    if (!(p.w > 0.5 && p.h > 0.5)) continue;
    const match: [number, string][] = [[xi, p.label]];
    if (data.nested && p.group != null) match.push([ci, p.group]);
    const rowIndex = data.nested
      ? (() => {
          const i = rows.findIndex((r) => String(r[xi] ?? "") === p.label && String(r[ci] ?? "") === p.group);
          return i >= 0 ? i : firstRowIndex(rows, xi, p.label);
        })()
      : firstRowIndex(rows, xi, p.label);
    hitRect(env, p.x, p.y, p.w, p.h, match, rowIndex, {
      columns,
      row: data.nested ? [p.label, p.group, p.value] : [p.label, p.value],
    });
  }

  // ---- footer + legend ----------------------------------------------------
  if (!mini && footerLines.length) {
    ctx.font = oddFont(env, 11);
    ctx.fillStyle = ink.muted;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    footerLines.forEach((ln, k) => ctx.fillText(ln, plot.left + pw / 2, plot.bottom - footerH + 6 + k * (footPx + 4)));
  }
  if (data.nested) drawArtLegend(ctx, env, rows, ci, "top-right");
}
