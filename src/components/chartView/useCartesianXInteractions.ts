// Shift+drag (or Select mode) horizontal brush-zoom and crosshair pointer tracking for
// line / area / bar charts (LOOM-141). Keyboard mark navigation lives in useCanvas2DInteractions.
import { usesCartesianXZoom } from "@/lib/chartInteractionSurface";
import {
  mergeCartesianXSpan,
  normalizeCartesianXSpan,
  type CartesianXViewSpan,
} from "@/lib/cartesianXView";
import { invScaleY, type YScaleKind } from "@/lib/dsTransforms";
import { scatterYDomain } from "@/lib/canvasCharts/shared";
import { useCallback, useEffect, type MutableRefObject, type RefObject } from "react";
import type React from "react";

export type CartesianPlotRef = {
  pad: number;
  w: number;
  h: number;
  plot: { left: number; top: number; right: number; bottom: number };
  yMin: number;
  yMax: number;
  yScale?: YScaleKind;
  xKind: "band" | "number" | "time";
  xDomain: [number, number] | null;
};

export type UseCartesianXInteractionsArgs = {
  activeChart: { kind: string; rowField?: string | null } | null;
  chartInteractionMode: "pan" | "crosshair" | "lasso" | "select";
  containerRef: RefObject<HTMLDivElement | null>;
  overlayRef: RefObject<HTMLDivElement | null>;
  cartesianPlotRef: MutableRefObject<CartesianPlotRef | null>;
  cartesianXView: CartesianXViewSpan | null;
  setCartesianXView: React.Dispatch<React.SetStateAction<CartesianXViewSpan | null>>;
  setCrosshairPos: (pos: { dataX: number; dataY: number; screenX: number; screenY: number } | null) => void;
  rulerPins: { x: number; y: number }[];
  setRulerPins: (pins: { x: number; y: number }[]) => void;
  crosshairPos: { dataX: number; dataY: number; screenX: number; screenY: number } | null;
  brushRect: { x1: number; y1: number; x2: number; y2: number } | null;
  setBrushRect: React.Dispatch<React.SetStateAction<{ x1: number; y1: number; x2: number; y2: number } | null>>;
  brushStartRef: MutableRefObject<{ x: number; y: number } | null>;
};

/** Minimum brush width in screen pixels before a drag commits an x-axis zoom span. */
const MIN_BRUSH_WIDTH_PX = 12;

function plotSpanToDataX(plot: CartesianPlotRef, px: number): number {
  const chartW = plot.plot.right - plot.plot.left;
  const t = chartW > 0 ? (px - plot.plot.left) / chartW : 0;
  if (plot.xDomain) {
    const [a, b] = plot.xDomain;
    return a + t * (b - a || 1);
  }
  return Math.max(0, Math.min(1, t));
}

/** Pointer handlers for cartesian x zoom brush and crosshair readouts on the chart stage. */
export function useCartesianXInteractions(args: UseCartesianXInteractionsArgs) {
  const {
    activeChart,
    chartInteractionMode,
    containerRef,
    cartesianPlotRef,
    cartesianXView,
    setCartesianXView,
    setCrosshairPos,
    rulerPins,
    setRulerPins,
    crosshairPos,
    brushRect,
    setBrushRect,
    brushStartRef,
  } = args;

  const enabled = usesCartesianXZoom(activeChart);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!enabled || e.button !== 0) return;
      if (chartInteractionMode === "crosshair") {
        if (crosshairPos) {
          setRulerPins([...rulerPins, { x: crosshairPos.dataX, y: crosshairPos.dataY }].slice(-2));
        }
        return;
      }
      if (e.shiftKey || chartInteractionMode === "select") {
        brushStartRef.current = { x: e.clientX, y: e.clientY };
        setBrushRect({ x1: e.clientX, y1: e.clientY, x2: e.clientX, y2: e.clientY });
      }
    },
    [enabled, chartInteractionMode, crosshairPos, rulerPins, setRulerPins, setBrushRect, brushStartRef],
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!enabled || !containerRef.current) return;
      if (brushStartRef.current) {
        setBrushRect((r) => (r ? { ...r, x2: e.clientX, y2: e.clientY } : null));
        return;
      }
      if (chartInteractionMode !== "crosshair") {
        setCrosshairPos(null);
        return;
      }
      const plot = cartesianPlotRef.current;
      if (!plot) return;
      const rect = containerRef.current.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const scaleX = plot.w / rect.width;
      const scaleY = plot.h / rect.height;
      const px = sx * scaleX;
      const py = sy * scaleY;
      if (
        px < plot.plot.left ||
        px > plot.plot.right ||
        py < plot.plot.top ||
        py > plot.plot.bottom
      ) {
        setCrosshairPos(null);
        return;
      }
      const dataX = plotSpanToDataX(plot, px);
      const yKind = (plot.yScale ?? "linear") as YScaleKind;
      const yd = scatterYDomain(plot.yMin, plot.yMax, yKind);
      const chartH = plot.plot.bottom - plot.plot.top;
      const tY = Math.max(0, Math.min(1, 1 - (py - plot.plot.top) / (chartH || 1)));
      const dataY = invScaleY(tY, yd.min, yd.max, yKind);
      setCrosshairPos({ dataX, dataY, screenX: e.clientX, screenY: e.clientY });
    },
    [
      enabled,
      chartInteractionMode,
      containerRef,
      cartesianPlotRef,
      setCrosshairPos,
      setBrushRect,
      brushStartRef,
    ],
  );

  const handleMouseUp = useCallback(() => {
    if (!enabled) return;
    const br = brushRect;
    brushStartRef.current = null;
    setBrushRect(null);
    const plot = cartesianPlotRef.current;
    const el = containerRef.current;
    if (!br || !plot || !el) return;
    const width = Math.abs(br.x2 - br.x1);
    if (width < MIN_BRUSH_WIDTH_PX) return;
    const rect = el.getBoundingClientRect();
    const scaleX = plot.w / rect.width;
    const x1 = (Math.min(br.x1, br.x2) - rect.left) * scaleX;
    const x2 = (Math.max(br.x1, br.x2) - rect.left) * scaleX;
    const lo = (x1 - plot.plot.left) / (plot.plot.right - plot.plot.left || 1);
    const hi = (x2 - plot.plot.left) / (plot.plot.right - plot.plot.left || 1);
    const span = normalizeCartesianXSpan(lo, hi);
    if (!span) return;
    setCartesianXView((prev) => mergeCartesianXSpan(prev, span));
  }, [enabled, brushRect, cartesianPlotRef, containerRef, setBrushRect, brushStartRef, setCartesianXView]);

  useEffect(() => {
    if (!enabled) setCartesianXView(null);
  }, [activeChart, enabled, setCartesianXView]);

  return { enabled, handleMouseDown, handleMouseMove, handleMouseUp, cartesianXView };
}