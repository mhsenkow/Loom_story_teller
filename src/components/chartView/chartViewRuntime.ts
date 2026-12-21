// Strongly typed prop bag from `useChartViewCore` → `ChartStage` (5.13 / LOOM-141).
import type { Dispatch, KeyboardEvent, MutableRefObject, RefObject, SetStateAction } from "react";
import type { CubeHoverCell } from "@/components/DataCubePivot";
import type { ChartChromeTarget } from "@/lib/chartChromeLink";
import type { ChartReading } from "@/lib/chartReading";
import type { ChartRenderOpts } from "@/lib/chartRenderTypes";
import type { ChartAspectId, ChartDeviceId } from "@/lib/chartViewport";
import type { ChartVisualOverrides } from "@/lib/chartVisualTypes";
import type { CartesianXViewSpan } from "@/lib/cartesianXView";
import type { describeChartColorStatus, getThemeUiColors } from "@/lib/chartPalettes";
import type { DataCube, DataCubeRenderOpts } from "@/lib/dataCube";
import type { YScaleKind } from "@/lib/dsTransforms";
import type { ChartRecommendation } from "@/lib/recommendations";
import type { Canvas2DHitContext, HitTarget } from "@/lib/chartTooltip";
import type { AppSettings, LoomState, PanelTab, QueryResult } from "@/lib/store";
import type { useChartArrangement } from "./useChartArrangement";
import type { useChartInteractionBundle } from "./useChartInteractionBundle";
import type { useChartStage } from "./useChartStage";
import type { useChartToolRailProps } from "./useChartToolRailProps";
import type { useDataCubeStage } from "./useDataCubeStage";
import type { CartesianPlotRef } from "./useCartesianXInteractions";
import type { useChartViewSampleSlice } from "./useChartViewSampleSlice";

export interface ChartHoverTooltipData {
  clientX: number;
  clientY: number;
  rowIndex: number;
  row: (string | number | boolean | null)[];
  columns: string[];
}

export interface ChartScatterBounds {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export interface ChartScatterData {
  points: { x: number; y: number }[];
  rowIndices: number[];
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  pad: number;
  w: number;
  h: number;
  columns: string[];
  yScale?: YScaleKind;
  plot?: { left: number; top: number; right: number; bottom: number };
}

export interface ChartSceneOrbit {
  yaw: number;
  pitch: number;
  zoom: number;
}

export interface ChartScatterView {
  scale: number;
  panX: number;
  panY: number;
}

export interface ChartCubeFrame {
  cube: DataCube;
  opts: DataCubeRenderOpts;
  w: number;
  h: number;
  baseCamera: ChartSceneOrbit;
}

type Arrangement = ReturnType<typeof useChartArrangement>;
type Stage = ReturnType<typeof useChartStage>;
type CubeStage = ReturnType<typeof useDataCubeStage>;
type Interactions = ReturnType<typeof useChartInteractionBundle>;
type ToolRail = ReturnType<typeof useChartToolRailProps>;
type SampleSlice = ReturnType<typeof useChartViewSampleSlice>;

/** Full typed contract passed from `useChartViewCore` into `ChartStage`. */
export interface ChartViewRuntime {
  socialExportReady: boolean;
  liveEdit: boolean;
  suggestionsExpanded: boolean;
  titleEditing: boolean;
  titleEditValue: string;
  setTitleEditValue: Dispatch<SetStateAction<string>>;
  handleTitleSave: () => void;
  handleTitleKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
  displayTitle: string;
  activeChart: ChartRecommendation | null;
  isMobile: boolean;
  chartInteractionMode: LoomState["chartInteractionMode"];
  densityHint: SampleSlice["densityHint"];
  setChartInteractionMode: LoomState["setChartInteractionMode"];
  applyClarity: () => void;
  stageHostRef: RefObject<HTMLDivElement | null>;
  chartAspect: ChartAspectId;
  socialExportTarget: LoomState["socialExportTarget"];
  arranging: Arrangement["arranging"];
  resetArrangement: Arrangement["resetArrangement"];
  finishArranging: Arrangement["finishArranging"];
  stageLiveMessage: string | null;
  markAnnouncement: string;
  loadingSample: boolean;
  chartDrawError: string | null;
  chartDataTableOpen: boolean;
  dataTableRows: ReturnType<typeof import("@/lib/chartDataTableFromHits").dataTableRowsFromHits>;
  chartReading: ChartReading | null;
  setChartDataTableOpen: Dispatch<SetStateAction<boolean>>;
  chartToolRailProps: ToolRail;
  containerRef: RefObject<HTMLDivElement | null>;
  chartA11yLabel: string;
  handleMarkKeyDown: Interactions["handleMarkKeyDown"];
  orbitEnabled: boolean;
  sceneOrbit: ChartSceneOrbit;
  sceneOrbitDragRef: MutableRefObject<{ x: number; y: number; yaw: number; pitch: number } | null>;
  cubeFrameRef: MutableRefObject<ChartCubeFrame | null>;
  setSceneOrbit: Dispatch<SetStateAction<ChartSceneOrbit>>;
  cubeHover: CubeHoverCell | null;
  setCubeSlice: Dispatch<SetStateAction<number | null>>;
  scenePinchRef: MutableRefObject<{ dist: number; zoom: number } | null>;
  touchDistance: Interactions["touchDistance"];
  chartFrameSize: Stage["chartFrameSize"];
  themeUi: ReturnType<typeof getThemeUiColors>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  canvas2DRef: RefObject<HTMLCanvasElement | null>;
  axesOverlayRef: RefObject<HTMLCanvasElement | null>;
  focusLayerRef: RefObject<HTMLCanvasElement | null>;
  useWebGPUScatter: boolean;
  useWebGpuScene: boolean;
  useWebGpuGlobe: boolean;
  useWebGpuCube: boolean;
  renderIssue: SampleSlice["renderIssue"];
  applyWorkingChart: () => void;
  setPanelTab: (tab: PanelTab) => void;
  overlayRef: Interactions["overlayRef"];
  isPanning: Interactions["isPanning"];
  handleScatterMouseMove: Interactions["handleScatterMouseMove"];
  handleScatterPointerLeave: Interactions["handleScatterPointerLeave"];
  brushStartRef: MutableRefObject<{ x: number; y: number } | null>;
  panStartRef: Interactions["panStartRef"];
  setIsPanning: Interactions["setIsPanning"];
  setCrosshairPos: LoomState["setCrosshairPos"];
  handleScatterMouseDown: Interactions["handleScatterMouseDown"];
  handleScatterMouseUp: Interactions["handleScatterMouseUp"];
  pinchRef: Interactions["pinchRef"];
  applyPinchZoom: Interactions["applyPinchZoom"];
  scatterDataRef: MutableRefObject<ChartScatterData | null>;
  setScatterView: Dispatch<SetStateAction<ChartScatterView>>;
  lastPointerTypeRef: MutableRefObject<string>;
  wasDrag: Interactions["wasDrag"];
  scatterTooltip: ChartHoverTooltipData | null;
  chartTooltip: ChartHoverTooltipData | null;
  chartFootnoteText: string | null;
  chartColorInfo: ReturnType<typeof describeChartColorStatus> | null;
  pinMark: Interactions["pinMark"];
  hoverMark: HitTarget | null;
  handleCanvas2DPointerMove: Interactions["handleCanvas2DPointerMove"];
  pointerDownAtRef: MutableRefObject<import("@/lib/markFocus").PressStart | null>;
  handleCanvas2DPointerLeave: Interactions["handleCanvas2DPointerLeave"];
  canvas2DHitRef: MutableRefObject<Canvas2DHitContext | null>;
  chromeHover: ChartChromeTarget | null;
  chartChromeFocus: LoomState["chartChromeFocus"];
  dataCube: CubeStage["dataCube"];
  previewCaptureActive: boolean;
  chartFontFamily: string;
  chartRenderOpts: ChartRenderOpts;
  continuousStops: string[];
  chartVisualOverrides: ChartVisualOverrides;
  cubeSlice: number | null;
  cubeTableOpen: boolean;
  pivotTable: CubeStage["pivotTable"];
  swapCubeAxes: CubeStage["swapCubeAxes"];
  rotateCubeAxes: CubeStage["rotateCubeAxes"];
  replaceCubeAxis: CubeStage["replaceCubeAxis"];
  setCubeTableOpen: Dispatch<SetStateAction<boolean>>;
  setCubeHover: Dispatch<SetStateAction<CubeHoverCell | null>>;
  setChartTooltip: Dispatch<SetStateAction<ChartHoverTooltipData | null>>;
  containerSize: { w: number; h: number };
  brushRect: { x1: number; y1: number; x2: number; y2: number } | null;
  lassoPoints: LoomState["lassoPoints"];
  crosshairPos: LoomState["crosshairPos"];
  sampleRows: QueryResult | null;
  footerBandPx: Interactions["footerBandPx"];
  rulerPins: LoomState["rulerPins"];
  setRulerPins: LoomState["setRulerPins"];
  pinnedTooltips: LoomState["pinnedTooltips"];
  setPinnedTooltips: LoomState["setPinnedTooltips"];
  scatterViewMoved: boolean;
  scatterView: ChartScatterView;
  cartesianXViewMoved: boolean;
  setCartesianXView: Dispatch<SetStateAction<CartesianXViewSpan | null>>;
  facetPage: number;
  setFacetPage: Dispatch<SetStateAction<number>>;
  cartesianInteractions: Interactions["cartesianInteractions"];
  cartesianPlotRef: MutableRefObject<CartesianPlotRef | null>;
  getEffectiveScatterBounds: (
    sd: ChartScatterBounds,
    view: ChartScatterView,
  ) => ChartScatterBounds;
  chartAnnotations: LoomState["chartAnnotations"];
  arrangementPreview: Arrangement["arrangementPreview"];
  setArrangementPreview: Arrangement["setArrangementPreview"];
  arrangeReady: Arrangement["arrangeReady"];
  arrangementLayout: Arrangement["arrangementLayout"];
  commitArrangement: Arrangement["commitArrangement"];
  chartFrameMax: Stage["chartFrameMax"];
  showMarginals: boolean;
  readoutsObscured: boolean;
  tooltipPresentation: Interactions["tooltipPresentation"];
  hoverTip: ChartHoverTooltipData | null;
  tooltipLink: LoomState["tooltipLink"];
  hoverRef: Interactions["hoverRef"];
  stickyTooltip: Interactions["stickyTooltip"];
  setScatterTooltip: Dispatch<SetStateAction<ChartHoverTooltipData | null>>;
  setHoveredRowIndex: LoomState["setHoveredRowIndex"];
  appSettings: AppSettings;
  chartDevice: ChartDeviceId;
  sampleHonestyLabel: SampleSlice["sampleHonestyLabel"];
  aggregationHint: SampleSlice["aggregationHint"];
  setTooltipLink: LoomState["setTooltipLink"];
  gpuReady: boolean;
  forceCanvasCapture: boolean;
  hasSmartOverlays: boolean;
}
