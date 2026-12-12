// =================================================================
// Loom — Vector map markers (direction arrows on projected coordinates)
// =================================================================
// Used by `renderGeoMapCanvas` when kind is `vectorMap`. Bearing is
// clockwise degrees from north (0° = north, 90° = east). Arrow length
// scales with speed when present.
// =================================================================

import { withAlpha } from "../chartInk";
import type { HitTarget } from "../chartTooltip";

const BEARING_COLUMN_RE = /bearing|track|heading|course|wind_dir/i;
const SPEED_COLUMN_RE = /speed|velocity|wind_speed|gust/i;

export type VectorMapProjectedMarker = {
  x: number;
  y: number;
  /** Clockwise degrees from north; NaN skips the mark. */
  bearingDeg: number;
  /** Optional strength; NaN uses `baseLength`. */
  speed: number;
  fill: string;
  rowIndex?: number;
};

export type DrawVectorMapMarkersOpts = {
  opacity?: number;
  halo?: string;
  /** Arrow length when speed is missing or unscaled (px). */
  baseLength?: number;
  minLength?: number;
  maxLength?: number;
  lineWidth?: number;
  headSize?: number;
  hits?: HitTarget[];
  /** When set, lengths map linearly from min/max speed across the marker set. */
  speedExtent?: { min: number; max: number } | null;
};

function finiteNum(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return NaN;
}

/** Column index for bearing / heading / wind direction, or -1. */
export function findBearingColumnIndex(columns: string[]): number {
  return columns.findIndex((c) => BEARING_COLUMN_RE.test(c));
}

export function findBearingColumn(columns: string[]): string | null {
  const i = findBearingColumnIndex(columns);
  return i >= 0 ? columns[i]! : null;
}

/** Speed column for arrow length; prefers explicit size field, else name heuristic. */
export function findSpeedColumnIndex(columns: string[], sizeField: string | null | undefined, bearingIndex: number): number {
  if (sizeField) {
    const i = columns.indexOf(sizeField);
    if (i >= 0) return i;
  }
  return columns.findIndex((c, i) => i !== bearingIndex && SPEED_COLUMN_RE.test(c));
}

function normalizeBearing(deg: number): number {
  if (!Number.isFinite(deg)) return NaN;
  return ((deg % 360) + 360) % 360;
}

/** Canvas unit vector for clockwise-from-north bearing. */
export function bearingUnitVector(bearingDeg: number): { ux: number; uy: number } {
  const rad = (normalizeBearing(bearingDeg) * Math.PI) / 180;
  return { ux: Math.sin(rad), uy: -Math.cos(rad) };
}

function arrowLength(
  speed: number,
  opts: DrawVectorMapMarkersOpts,
): number {
  const base = opts.baseLength ?? 10;
  const minL = opts.minLength ?? Math.max(4, base * 0.45);
  const maxL = opts.maxLength ?? Math.max(minL + 2, base * 2.2);
  if (!Number.isFinite(speed)) return base;
  const ext = opts.speedExtent;
  if (!ext || !(ext.max > ext.min)) return base;
  const t = Math.max(0, Math.min(1, (speed - ext.min) / (ext.max - ext.min)));
  return minL + t * (maxL - minL);
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ux: number,
  uy: number,
  len: number,
  fill: string,
  alpha: number,
  lineWidth: number,
  head: number,
  halo: string | undefined,
) {
  const tx = x + ux * len;
  const ty = y + uy * len;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = fill;
  ctx.fillStyle = fill;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const shaftEnd = Math.max(0, len - head * 0.85);
  const sx = x + ux * shaftEnd;
  const sy = y + uy * shaftEnd;

  if (halo && lineWidth >= 1) {
    ctx.strokeStyle = withAlpha(halo, 0.82);
    ctx.lineWidth = lineWidth + 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(sx, sy);
    ctx.stroke();
    ctx.strokeStyle = fill;
    ctx.lineWidth = lineWidth;
  }

  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(sx, sy);
  ctx.stroke();

  if (len >= head * 1.2) {
    const px = -uy;
    const py = ux;
    const tipX = tx;
    const tipY = ty;
    const backX = tipX - ux * head;
    const backY = tipY - uy * head;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(backX + px * head * 0.42, backY + py * head * 0.42);
    ctx.lineTo(backX - px * head * 0.42, backY - py * head * 0.42);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draw short direction arrows at projected map coordinates.
 */
export function drawVectorMapMarkers(
  ctx: CanvasRenderingContext2D,
  markers: VectorMapProjectedMarker[],
  opts: DrawVectorMapMarkersOpts = {},
): void {
  if (!markers.length) return;
  const alpha = opts.opacity ?? 0.88;
  const lw = opts.lineWidth ?? 1.35;
  const head = opts.headSize ?? 4.2;
  const halo = opts.halo;

  let speedMin = Infinity;
  let speedMax = -Infinity;
  if (opts.speedExtent) {
    speedMin = opts.speedExtent.min;
    speedMax = opts.speedExtent.max;
  } else {
    for (const m of markers) {
      if (!Number.isFinite(m.speed)) continue;
      if (m.speed < speedMin) speedMin = m.speed;
      if (m.speed > speedMax) speedMax = m.speed;
    }
  }
  const speedExtent =
    Number.isFinite(speedMin) && speedMax > speedMin ? { min: speedMin, max: speedMax } : null;
  const drawOpts: DrawVectorMapMarkersOpts = { ...opts, speedExtent };

  for (const m of markers) {
    const bearing = normalizeBearing(m.bearingDeg);
    if (!Number.isFinite(bearing)) continue;
    const { ux, uy } = bearingUnitVector(bearing);
    const len = arrowLength(m.speed, drawOpts);
    drawArrow(ctx, m.x, m.y, ux, uy, len, m.fill, alpha, lw, head, halo);
    if (opts.hits) {
      const r = Math.max(4, len * 0.55);
      opts.hits.push({
        shape: "circle",
        cx: m.x,
        cy: m.y,
        r,
        match: [],
        rowIndex: m.rowIndex,
      });
    }
  }
}

/** Parse bearing and speed from a data row (for tests and callers). */
export function vectorMapValuesFromRow(
  row: unknown[],
  bearingIndex: number,
  speedIndex: number,
): { bearingDeg: number; speed: number } {
  return {
    bearingDeg: normalizeBearing(finiteNum(row[bearingIndex])),
    speed: speedIndex >= 0 ? finiteNum(row[speedIndex]) : NaN,
  };
}