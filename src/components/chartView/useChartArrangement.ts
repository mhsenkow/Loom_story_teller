// Canvas arrangement overlay state and commit helpers (LOOM-141).
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { ArrangeChange } from "@/components/CanvasArrangeOverlay";
import { ARRANGEMENT_KEYS } from "@/lib/canvasArrangement";
import type { ChartChromeLayout } from "@/lib/chartChromeLink";
import type { ChartVisualOverrides } from "@/lib/chartVisualTypes";
import { useLoomStore } from "@/lib/store";

/** Arrangement overlay mode, preview state, and commit helpers for chart chrome layout. */
export function useChartArrangement(activeChartId: string | undefined, isMobile: boolean) {
  const setPanelOpen = useLoomStore((s) => s.setPanelOpen);
  const [arranging, setArranging] = useState(false);
  const [arrangeReady, setArrangeReady] = useState(false);
  const arrangePanelWasOpen = useRef(false);
  const [arrangementPreview, setArrangementPreview] = useState<ArrangeChange | null>(null);
  const [arrangementLayout, setArrangementLayout] = useState<ChartChromeLayout | null>(null);

  const finishArranging = useCallback(() => {
    setArranging(false);
    setArrangeReady(false);
    setArrangementPreview(null);
    if (arrangePanelWasOpen.current) useLoomStore.getState().setPanelOpen(true);
    arrangePanelWasOpen.current = false;
  }, []);

  const toggleArranging = useCallback(() => {
    if (arranging) {
      finishArranging();
      return;
    }
    arrangePanelWasOpen.current = isMobile && useLoomStore.getState().panelOpen;
    if (arrangePanelWasOpen.current) setPanelOpen(false);
    setArrangeReady(false);
    setArranging(true);
    setArrangementPreview(null);
  }, [arranging, finishArranging, isMobile, setPanelOpen]);

  const reportArrangementLayout = useCallback((layout: ChartChromeLayout) => {
    setArrangementLayout((old) => (JSON.stringify(old) === JSON.stringify(layout) ? old : layout));
  }, []);

  const commitArrangement = useCallback((change: ArrangeChange, group?: string) => {
    const store = useLoomStore.getState();
    if ("visual" in change) store.editChartVisualOverrides(change.visual, group);
    else if (store.activeChart) {
      const { id, ...patch } = change.annotation;
      store.updateChartAnnotation(store.activeChart.id, id, patch);
    }
  }, []);

  const resetArrangement = useCallback(() => {
    const reset = Object.fromEntries(ARRANGEMENT_KEYS.map((k) => [k, undefined])) as ChartVisualOverrides;
    reset.legendPosition = "auto";
    commitArrangement({ visual: reset });
  }, [commitArrangement]);

  useEffect(() => {
    setArranging(false);
    setArrangementPreview(null);
    setArrangementLayout(null);
  }, [activeChartId]);

  return {
    arranging,
    arrangeReady,
    setArrangeReady,
    arrangementPreview,
    setArrangementPreview,
    arrangementLayout,
    arrangePanelWasOpen,
    finishArranging,
    toggleArranging,
    reportArrangementLayout,
    commitArrangement,
    resetArrangement,
  };
}

/** Wait for container geometry to settle before showing arrange overlay handles. */
export function useArrangeGeometryReady(
  arranging: boolean,
  containerRef: RefObject<HTMLDivElement | null>,
  setArrangeReady: (v: boolean) => void,
): void {
  useEffect(() => {
    if (!arranging) return;
    let frame = 0;
    let previous = "";
    let stableFrames = 0;
    const settle = () => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const geometry = [rect.x, rect.y, rect.width, rect.height].map((v) => Math.round(v * 100)).join(":");
      stableFrames = geometry === previous ? stableFrames + 1 : 0;
      previous = geometry;
      if (stableFrames >= 2) {
        setArrangeReady(true);
        return;
      }
      frame = requestAnimationFrame(settle);
    };
    frame = requestAnimationFrame(settle);
    return () => cancelAnimationFrame(frame);
  }, [arranging, containerRef, setArrangeReady]);
}