// Cartesian X brush-zoom window (normalized 0–1 along the plotted X model).
import { buildXModel, type XModel } from "./chartAxes";

export type CartesianXViewSpan = { lo: number; hi: number };

export function normalizeCartesianXSpan(lo: number, hi: number): CartesianXViewSpan | null {
  const a = Math.max(0, Math.min(1, Math.min(lo, hi)));
  const b = Math.max(0, Math.min(1, Math.max(lo, hi)));
  if (b - a < 0.02) return null;
  return { lo: a, hi: b };
}

export function mergeCartesianXSpan(
  current: CartesianXViewSpan | null,
  next: CartesianXViewSpan,
): CartesianXViewSpan {
  if (!current) return next;
  const span = current.hi - current.lo || 1;
  return {
    lo: current.lo + next.lo * span,
    hi: current.lo + next.hi * span,
  };
}

/** Keep X keys whose band position falls inside an optional normalized span. */
export function filterKeysByXView(keys: string[], span: CartesianXViewSpan | null | undefined): string[] {
  if (!span || keys.length === 0) return keys;
  const model = buildXModel(keys);
  return model.keys.filter((k, i) => model.pos[i]! >= span.lo - 1e-9 && model.pos[i]! <= span.hi + 1e-9);
}

export function clipXModel(model: XModel, span: CartesianXViewSpan | null | undefined): XModel {
  if (!span) return model;
  const keys = model.keys.filter((k, i) => model.pos[i]! >= span.lo - 1e-9 && model.pos[i]! <= span.hi + 1e-9);
  return buildXModel(keys);
}