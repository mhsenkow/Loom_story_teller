// Wires scatter, cartesian-X, and Canvas 2D interaction hooks (LOOM-141).
import { useCallback, useMemo, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from "react";
import { FOOTNOTE_BAND_PX } from "@/lib/chartLayout";
import { resolveTooltipPresentation } from "@/lib/chartTooltipMode";
import type { ChartChromeFocus, ChartChromeTarget } from "@/lib/chartChromeLink";
import type { ChartVisualOverrides } from "@/lib/chartVisualTypes";
import type { Canvas2DHitContext, HitTarget } from "@/lib/chartTooltip";
import type { ChartRenderOpts } from "@/lib/chartRenderTypes";
import type { ChartRecommendation } from "@/lib/recommendations";
import type { LoomState, PanelTab, QueryResult } from "@/lib/store";
import type { ThemeUiColors } from "@/lib/chartPalettes";
import type { DataCube, DataCubeRenderOpts } from "@/lib/dataCube";
import type { CalloutBox, PressStart } from "@/lib/markFocus";
import type { CubeHoverCell } from "@/components/DataCubePivot";
import type { CartesianXViewSpan } from "@/lib/cartesianXView";
import {
  buildScatterHitForRow,
  useCanvas2DInteractions,
  type UseCanvas2DInteractionsArgs,
} from "./useCanvas2DInteractions";
import { useCartesianXInteractions, type CartesianPlotRef } from "./useCartesianXInteractions";
import { useScatterInteractions, type ScatterTooltipState } from "./useScatterInteractions";
import { getEffectiveScatterBounds } from "./extractScatterData";

type ChartTooltipState = Exclude<ScatterTooltipState, undefined>;

export type UseChartInteractionBundleArgs = {
  activeChart: ChartRecommendation | null;
  chartInteractionMode: LoomState["chartInteractionMode"];
  chartVisualOverrides: ChartVisualOverrides;
  isMobile: boolean;
  coarsePointer: boolean;
  lassoPoints: LoomState["lassoPoints"];
  crosshairPos: LoomState["crosshairPos"];
  rulerPins: LoomState["rulerPins"];
  pointSize: number;
  chartFootnoteText: string | null;
  chartColorInfo: { stops?: string[] | null } | null;
  canvasSized: boolean;
  pinnedTooltips: LoomState["pinnedTooltips"];
  togglePinnedTooltip: LoomState["togglePinnedTooltip"];
  hoverMark: HitTarget | null;
  setHoverMark: Dispatch<SetStateAction<HitTarget | null>>;
  setChartTooltip: Dispatch<SetStateAction<ChartTooltipState>>;
  setScatterTooltip: Dispatch<SetStateAction<ScatterTooltipState>>;
  setHoveredRowIndex: LoomState["setHoveredRowIndex"];
  setCubeHover: Dispatch<SetStateAction<CubeHoverCell | null>>;
  setChartChromeFocus: LoomState["setChartChromeFocus"];
  setPanelOpen: LoomState["setPanelOpen"];
  setPanelTab: (tab: PanelTab) => void;
  setChartPanelSection: LoomState["setChartPanelSection"];
  chromeHover: ChartChromeTarget | null;
  setChromeHover: Dispatch<SetStateAction<ChartChromeTarget | null>>;
  chartChromeFocus: ChartChromeFocus | null;
  keyboardMarkIndex: number;
  setKeyboardMarkIndex: Dispatch<SetStateAction<number>>;
  chartTooltip: ChartTooltipState;
  setMarkAnnouncement: Dispatch<SetStateAction<string>>;
  announceKeyStepRef: MutableRefObject<boolean>;
  hitsVersion: number;
  refreshKey: number;
  containerSize: { w: number; h: number };
  themeUi: ThemeUiColors;
  chartFontFamily: string;
  chartRenderOpts: ChartRenderOpts;
  containerRef: RefObject<HTMLDivElement | null>;
  canvas2DHitRef: MutableRefObject<Canvas2DHitContext | null>;
  scatterDataRef: UseCanvas2DInteractionsArgs["scatterDataRef"];
  sampleRowsRef: MutableRefObject<QueryResult | null | undefined>;
  focusLayerRef: RefObject<HTMLCanvasElement | null>;
  pinnedBoxesRef: MutableRefObject<CalloutBox[]>;
  cubeFrameRef: MutableRefObject<{
    cube: DataCube;
    opts: DataCubeRenderOpts;
    w: number;
    h: number;
    baseCamera: { yaw: number; pitch: number; zoom: number };
  } | null>;
  sceneOrbitDragRef: MutableRefObject<{ x: number; y: number; yaw: number; pitch: number } | null>;
  setCrosshairPos: LoomState["setCrosshairPos"];
  setRulerPins: LoomState["setRulerPins"];
  setLassoPoints: LoomState["setLassoPoints"];
  setBrushRect: Dispatch<SetStateAction<{ x1: number; y1: number; x2: number; y2: number } | null>>;
  setScatterView: Dispatch<SetStateAction<{ scale: number; panX: number; panY: number }>>;
  setToast: LoomState["setToast"];
  applyBrushSelection: LoomState["applyBrushSelection"];
  brushStartRef: MutableRefObject<{ x: number; y: number } | null>;
  brushRectRef: MutableRefObject<{ x1: number; y1: number; x2: number; y2: number } | null>;
  pointerDownAtRef: MutableRefObject<PressStart | null>;
  cartesianXView: CartesianXViewSpan | null;
  setCartesianXView: Dispatch<SetStateAction<CartesianXViewSpan | null>>;
  brushRect: { x1: number; y1: number; x2: number; y2: number } | null;
  cartesianPlotRef: MutableRefObject<CartesianPlotRef | null>;
};

export function useChartInteractionBundle(args: UseChartInteractionBundleArgs) {
  const {
    activeChart,
    chartInteractionMode,
    chartVisualOverrides,
    isMobile,
    coarsePointer,
    lassoPoints,
    crosshairPos,
    rulerPins,
    pointSize,
    chartFootnoteText,
    chartColorInfo,
    canvasSized,
    pinnedTooltips,
    togglePinnedTooltip,
    hoverMark,
    setHoverMark,
    setChartTooltip,
    setScatterTooltip,
    setHoveredRowIndex,
    setCubeHover,
    setChartChromeFocus,
    setPanelOpen,
    setPanelTab,
    setChartPanelSection,
    chromeHover,
    setChromeHover,
    chartChromeFocus,
    keyboardMarkIndex,
    setKeyboardMarkIndex,
    chartTooltip,
    setMarkAnnouncement,
    announceKeyStepRef,
    hitsVersion,
    refreshKey,
    containerSize,
    themeUi,
    chartFontFamily,
    chartRenderOpts,
    containerRef,
    canvas2DHitRef,
    scatterDataRef,
    sampleRowsRef,
    focusLayerRef,
    pinnedBoxesRef,
    cubeFrameRef,
    sceneOrbitDragRef,
    setCrosshairPos,
    setRulerPins,
    setLassoPoints,
    setBrushRect,
    setScatterView,
    setToast,
    applyBrushSelection,
    brushStartRef,
    brushRectRef,
    pointerDownAtRef,
    cartesianXView,
    setCartesianXView,
    brushRect,
    cartesianPlotRef,
  } = args;

  const tooltipPresentation = resolveTooltipPresentation(chartVisualOverrides.tooltipMode, isMobile || coarsePointer);
  const stickyTooltip = tooltipPresentation === "glass" || tooltipPresentation === "dock";

  // Footer chrome band — keep in sync with paintActiveChart footBand logic.
  const chromeInfoBand = chartVisualOverrides.chromeInfoBand ?? "footer";
  const hasFooterChrome = Boolean(chartFootnoteText || chartColorInfo?.stops?.length);
  const footerBandPx = hasFooterChrome && chromeInfoBand === "footer" ? FOOTNOTE_BAND_PX : 0;

  const markIdentity = useMemo(
    () =>
      activeChart
        ? [
            activeChart.xField,
            activeChart.yField,
            activeChart.colorField,
            activeChart.sizeField,
            activeChart.tooltipKeyField,
          ].filter((f): f is string => typeof f === "string" && f.length > 0)
        : [],
    [activeChart],
  );

  const scatterHitForRow = useCallback(
    (rowIndex: number) => buildScatterHitForRow(scatterDataRef.current, rowIndex, pointSize),
    [pointSize, scatterDataRef],
  );

  const scatterInteractions = useScatterInteractions({
    activeChart,
    chartInteractionMode,
    tooltipPresentation,
    stickyTooltip,
    lassoPoints,
    crosshairPos,
    rulerPins,
    pointSize,
    setScatterTooltip,
    setHoveredRowIndex,
    setHoverMark,
    setCrosshairPos,
    setRulerPins,
    setLassoPoints,
    setBrushRect,
    setScatterView,
    setToast,
    applyBrushSelection,
    scatterDataRef,
    sampleRowsRef,
    containerRef,
    brushStartRef,
    brushRectRef,
    pointerDownAtRef,
    getEffectiveScatterBounds,
    scatterHitForRow,
  });

  const cartesianInteractions = useCartesianXInteractions({
    activeChart,
    chartInteractionMode,
    containerRef,
    overlayRef: scatterInteractions.overlayRef,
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
  });

  const {
    pinMark,
    hoverRef,
    handleCanvas2DPointerMove,
    handleCanvas2DPointerLeave,
    handleMarkKeyDown,
  } = useCanvas2DInteractions({
    activeChart,
    markIdentity,
    pointSize,
    tooltipPresentation,
    stickyTooltip,
    canvasSized,
    pinnedTooltips,
    togglePinnedTooltip,
    hoverMark,
    setHoverMark,
    setChartTooltip,
    setScatterTooltip,
    setHoveredRowIndex,
    setCubeHover,
    setChartChromeFocus,
    setPanelOpen,
    setPanelTab,
    setChartPanelSection,
    chromeHover,
    setChromeHover,
    chartChromeFocus,
    keyboardMarkIndex,
    setKeyboardMarkIndex,
    chartTooltip,
    setMarkAnnouncement,
    announceKeyStepRef,
    hitsVersion,
    refreshKey,
    containerSize,
    themeUi,
    chartFontFamily,
    chartRenderOpts,
    containerRef,
    canvas2DHitRef,
    scatterDataRef,
    sampleRowsRef,
    focusLayerRef,
    pinnedBoxesRef,
    cubeFrameRef,
    sceneOrbitDragRef,
  });

  return {
    tooltipPresentation,
    stickyTooltip,
    footerBandPx,
    ...scatterInteractions,
    cartesianInteractions,
    pinMark,
    hoverRef,
    handleCanvas2DPointerMove,
    handleCanvas2DPointerLeave,
    handleMarkKeyDown,
  };
}