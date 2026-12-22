// Main chart stage layout — canvases, overlays, status bar (LOOM-141).
"use client";
import { usesCartesianXZoom, usesScatterNavigation } from "@/lib/chartInteractionSurface";
import { countFacetGroupsDropped, facetGroupPageCount } from "@/lib/chartFacets";
import { ViewCohortBar } from "@/components/ViewCohortBar";
import { ChartReading } from "@/components/ChartReading";
import { SceneCameraControls } from "@/components/SceneCameraControls";
import { useEffect, useState } from "react";
import { orbitCameraKey, orbitRotation, orbitZoom } from "@/lib/orbitCamera";
import { dataCubeChartView, pickDataCubeCell } from "@/lib/dataCube";
import { ScatterModeBar, ChartToolRail } from "./ChartToolbar";
import { ChartHoverTooltip, CrosshairTooltip } from "./ChartTooltip";
import { CanvasArrangeOverlay } from "@/components/CanvasArrangeOverlay";
import { DataCubePivotBar, DataCubePivotTable } from "@/components/DataCubePivot";
import { FOOTNOTE_BAND_PX } from "@/lib/chartLayout";
import { ARRANGE_PLOT_KINDS } from "@/lib/canvasArrangement";
import { chromeHighlightRect } from "@/lib/chartChromeLink";
import { formatUnitValue } from "@/lib/chartAxes";
import { aspectLabel } from "@/lib/chartViewport";
import { chartFontStack } from "@/lib/fontCatalog";
import { chartTypeRamp } from "@/lib/chartType";
import { CHART_KIND_CATALOG } from "@/lib/chartKindSearch";
import { markRefForHit, sameMark } from "@/lib/markFocus";
import { deltaDiff, deltaPct } from "@/lib/deltaCompare";
import { resolveDiscoverEntityHover } from "@/lib/discoverEntityHover";
import { useLoomStore } from "@/lib/store";
import { webGpuScatterFallbackReason } from "@/lib/webGpuScatterEligibility";
import type { ChartViewRuntime } from "./chartViewRuntime";

function formatPinDelta(
  a: { columns?: string[]; row?: unknown[] },
  b: { columns?: string[]; row?: unknown[] },
  yField: string | null | undefined,
  xField: string | null | undefined,
  yUnit: string | null,
): string | null {
  const numOf = (p: { columns?: string[]; row?: unknown[] }): number | null => {
    if (!p.row?.length) return null;
    const cols = p.columns ?? [];
    if (yField) {
      const yi = cols.findIndex((c) => c === yField || c.toLowerCase().includes(yField.toLowerCase()));
      if (yi >= 0 && Number.isFinite(Number(p.row[yi]))) return Number(p.row[yi]);
    }
    for (let i = p.row.length - 1; i >= 0; i--) {
      const v = p.row[i];
      if (typeof v === "number" && Number.isFinite(v)) return v;
      if (typeof v === "string" && v.trim() !== "") {
        const n = Number(v.replace(/[$,%\s,]/g, ""));
        if (Number.isFinite(n)) return n;
      }
    }
    return null;
  };
  const va = numOf(a);
  const vb = numOf(b);
  if (va == null || vb == null) return null;
  const fmt = (v: number) => formatUnitValue(v, { unit: yUnit, compact: true });
  const diff = deltaDiff(va, vb);
  const pct = deltaPct(va, vb);
  const ratio = Math.abs(va) > 1e-12 && va * vb > 0 ? vb / va : null;
  const lbl = (p: { columns?: string[]; row?: unknown[] }, fallback: string) =>
    p.columns?.length && xField ? String(p.row?.[p.columns.indexOf(xField)] ?? fallback) : fallback;
  return `${lbl(a, "A")}→${lbl(b, "B")}: Δ ${diff > 0 ? "+" : ""}${fmt(diff)}${pct != null ? ` (${pct > 0 ? "+" : ""}${pct.toFixed(1)}%)` : ""}${ratio != null ? ` · ${ratio.toFixed(2)}×` : ""}`;
}


export function ChartStage({ d }: { d: ChartViewRuntime }) {
  const focusedSeries = useLoomStore((s) => s.focusedSeries);
  const columnStats = useLoomStore((s) => s.columnStats);
  const connectScatterTrail = useLoomStore((s) => s.connectScatterTrail);
  const customRefLines = useLoomStore((s) => s.customRefLines);
  const [seriesFilter, setSeriesFilter] = useState("");
  const {
    socialExportReady,
    liveEdit,
    suggestionsExpanded,
    titleEditing,
    titleEditValue,
    setTitleEditValue,
    handleTitleSave,
    handleTitleKeyDown,
    displayTitle,
    activeChart,
    isMobile,
    chartInteractionMode,
    densityHint,
    setChartInteractionMode,
    applyClarity,
    stageHostRef,
    chartAspect,
    socialExportTarget,
    arranging,
    resetArrangement,
    finishArranging,
    stageLiveMessage,
    markAnnouncement,
    loadingSample,
    chartDrawError,
    chartDataTableOpen,
    dataTableRows,
    chartReading,
    setChartDataTableOpen,
    chartToolRailProps,
    containerRef,
    chartA11yLabel,
    handleMarkKeyDown,
    orbitEnabled,
    sceneOrbit,
    sceneOrbitDragRef,
    cubeFrameRef,
    setSceneOrbit,
    cubeHover,
    setCubeSlice,
    scenePinchRef,
    touchDistance,
    chartFrameSize,
    themeUi,
    canvasRef,
    canvas2DRef,
    axesOverlayRef,
    focusLayerRef,
    useWebGPUScatter,
    useWebGpuScene,
    useWebGpuGlobe,
    useWebGpuCube,
    renderIssue,
    applyWorkingChart,
    setPanelTab,
    overlayRef,
    isPanning,
    handleScatterMouseMove,
    handleScatterPointerLeave,
    brushStartRef,
    panStartRef,
    setIsPanning,
    setCrosshairPos,
    handleScatterMouseDown,
    handleScatterMouseUp,
    pinchRef,
    applyPinchZoom,
    scatterDataRef,
    setScatterView,
    lastPointerTypeRef,
    wasDrag,
    scatterTooltip,
    chartTooltip,
    chartFootnoteText,
    chartColorInfo,
    pinMark,
    hoverMark,
    handleCanvas2DPointerMove,
    pointerDownAtRef,
    handleCanvas2DPointerLeave,
    canvas2DHitRef,
    chromeHover,
    chartChromeFocus,
    dataCube,
    previewCaptureActive,
    chartFontFamily,
    chartRenderOpts,
    continuousStops,
    chartVisualOverrides,
    cubeSlice,
    cubeTableOpen,
    pivotTable,
    swapCubeAxes,
    rotateCubeAxes,
    replaceCubeAxis,
    setCubeTableOpen,
    setCubeHover,
    setChartTooltip,
    containerSize,
    brushRect,
    lassoPoints,
    crosshairPos,
    sampleRows,
    footerBandPx,
    rulerPins,
    setRulerPins,
    pinnedTooltips,
    setPinnedTooltips,
    scatterViewMoved,
    scatterView,
    cartesianXViewMoved,
    setCartesianXView,
    facetPage,
    setFacetPage,
    cartesianInteractions,
    getEffectiveScatterBounds,
    chartAnnotations,
    arrangementPreview,
    setArrangementPreview,
    arrangeReady,
    arrangementLayout,
    commitArrangement,
    chartFrameMax,
    showMarginals,
    readoutsObscured,
    tooltipPresentation,
    hoverTip,
    tooltipLink,
    hoverRef,
    stickyTooltip,
    setScatterTooltip,
    setHoveredRowIndex,
    appSettings,
    chartDevice,
    sampleHonestyLabel,
    aggregationHint,
    setTooltipLink,
  } = d;

  // React delegates wheel listeners passively. Attach locally so zoom can
  // consume the gesture without scrolling the page or emitting passive errors.
  useEffect(() => {
    const stage = containerRef.current;
    if (!stage || !orbitEnabled || arranging) return;
    const wheel = (event: WheelEvent) => {
      if (event.deltaY === 0 || (event.target as HTMLElement).closest(".loom-cube-type, button, input, select, textarea, a")) return;
      event.preventDefault();
      event.stopPropagation();
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 300 : 1);
      setSceneOrbit((camera: { yaw: number; pitch: number; zoom: number }) => ({ ...camera, zoom: orbitZoom(camera.zoom * Math.exp(-Math.max(-120, Math.min(120, pixels)) * 0.002)) }));
    };
    stage.addEventListener("wheel", wheel, { passive: false });
    return () => stage.removeEventListener("wheel", wheel);
  }, [containerRef, orbitEnabled, arranging, setSceneOrbit]);

  return (
      <div
        className={`
          flex flex-col min-w-0 overflow-hidden transition-[width,height] duration-200 ease-out
          ${suggestionsExpanded
            ? "w-0 h-0 flex-shrink-0 overflow-hidden pointer-events-none"
            : isMobile
              ? "order-1 flex-1 min-h-0"
              : "flex-1"}
        `}
      >
        {!socialExportReady && !liveEdit && <ViewCohortBar surface="chart" />}
        {activeChart && chartReading && !socialExportReady && !socialExportTarget && !previewCaptureActive && !liveEdit && !arranging && (
          <ChartReading key={activeChart.id} reading={chartReading}
            isPinned={(hit) => {
              const source = canvas2DHitRef.current;
              if (!source) return false;
              const ref = markRefForHit(hit, source.columns, source.rows, []);
              return pinnedTooltips.some((pin: { chartId: string; ref: Parameters<typeof sameMark>[0] }) => pin.chartId === activeChart.id && sameMark(pin.ref, ref));
            }}
            onShow={(hit) => {
              if (!hit.summary) return;
              pinMark(hit, { clientX: 0, clientY: 0, rowIndex: hit.rowIndex ?? -1, row: hit.summary.row, columns: hit.summary.columns });
            }}
            onTable={() => setChartDataTableOpen(true)}
          />
        )}
        {!socialExportReady && titleEditing && (
          <div className="flex items-center gap-2 px-3 py-1.5 border-b border-loom-border bg-loom-surface/60">
            <input
              type="text"
              value={titleEditValue}
              onChange={(e) => setTitleEditValue(e.target.value)}
              onBlur={handleTitleSave}
              onKeyDown={handleTitleKeyDown}
              className="flex-1 min-w-0 text-xs font-medium text-loom-text bg-loom-elevated border border-loom-border rounded px-2 py-1 font-mono focus:outline-none focus:ring-1 focus:ring-loom-accent focus:border-loom-accent"
              placeholder="Chart title"
              autoFocus
              aria-label="Chart title"
            />
          </div>
        )}
        {!socialExportReady && usesScatterNavigation(activeChart) && (
          <ScatterModeBar
            isMobile={isMobile}
            chartInteractionMode={chartInteractionMode}
            densityHint={densityHint}
            onSetMode={setChartInteractionMode}
            onApplyClarity={applyClarity}
          />
        )}

        {orbitEnabled && !socialExportReady && !previewCaptureActive && !arranging && (
          <SceneCameraControls camera={sceneOrbit} onChange={setSceneOrbit} />
        )}
        <div
          ref={stageHostRef}
          className={`flex-1 relative min-h-0 min-h-[200px] flex items-center justify-center ${socialExportReady ? "overflow-auto" : ""}`}
          style={{
            // Letterbox matte — reads as a stage, not a broken black void
            backgroundColor: socialExportReady
              ? "var(--loom-bg)"
              : "color-mix(in srgb, var(--loom-bg) 88%, var(--loom-border))",
            backgroundImage: socialExportReady
              ? "none"
              : "radial-gradient(color-mix(in srgb, var(--loom-border) 55%, transparent) 0.6px, transparent 0.6px)",
            backgroundSize: "10px 10px",
          }}
        >
          {arranging && !socialExportReady && !socialExportTarget && activeChart && (
            <div
              className="absolute top-2 left-1/2 z-30 -translate-x-1/2 flex max-w-[min(36rem,calc(100%-1rem))] flex-wrap items-center justify-center gap-1.5 rounded-lg border border-loom-accent/40 bg-loom-surface/95 px-2 py-1 shadow-sm backdrop-blur-md"
              role="status"
              aria-live="polite"
            >
              <span className="text-2xs font-medium text-loom-text px-1">Arranging</span>
              <span className="hidden sm:inline text-2xs text-loom-muted">
                Drag · resize handles · Esc done · Alt skips snap
              </span>
              <button
                type="button"
                className="loom-btn-ghost min-h-8 px-2 text-2xs"
                title="Restore automatic frame, plot, title and legend placement"
                onClick={resetArrangement}
              >
                Auto layout
              </button>
              <button
                type="button"
                className="min-h-8 px-2.5 text-2xs rounded-md border border-loom-accent/50 bg-loom-accent/15 text-loom-text"
                onClick={finishArranging}
                aria-label="Finish arranging chart layout"
              >
                Done
              </button>
            </div>
          )}
          <div
            aria-live="polite"
            aria-atomic="true"
            className="sr-only"
          >
            {stageLiveMessage}
          </div>
          <div className="sr-only" aria-live="polite" aria-atomic="true">
            {markAnnouncement}
          </div>
          <p id="loom-chart-keys-hint" className="sr-only">
            {usesScatterNavigation(activeChart)
              ? "Scatter chart: arrow keys pan the view, plus and minus zoom, zero resets. Focus the scatter overlay for the full shortcut list. Enter pins the hovered mark in Pan mode, Escape clears pins."
              : "Arrow keys move between marks, Enter pins, Escape clears."}
            {orbitEnabled && " Shift plus arrows rotates the camera, plus and minus zoom, zero resets the view. Drag to rotate or pinch to zoom."}
          </p>
          {loadingSample && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-loom-bg/70" role="status">
              <p className="text-sm text-loom-text">Loading chart data…</p>
            </div>
          )}
          {chartDrawError && (
            <div className="absolute top-2 left-2 right-2 z-20 rounded border border-loom-warning/40 bg-loom-warning/10 px-3 py-2 text-2xs text-loom-text" role="alert">
              {chartDrawError}
            </div>
          )}
          {chartDataTableOpen && !socialExportReady && (
            <div
              className="absolute z-20 left-3 right-3 sm:right-16 bottom-3 max-h-[min(42%,18rem)] overflow-auto rounded-lg border border-loom-border bg-[color-mix(in_srgb,var(--loom-surface)_94%,transparent)] backdrop-blur-md shadow-lg"
              role="region"
              aria-label="Chart data table"
            >
              <div className="sticky top-0 z-[1] flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-loom-border/80 bg-loom-surface/90">
                <span className="text-2xs font-medium text-loom-text truncate">
                  Chart data{dataTableRows.length ? ` · ${dataTableRows.length}` : ""}
                </span>
                <button
                  type="button"
                  className="text-loom-muted hover:text-loom-text text-xs px-1.5 py-0.5 rounded"
                  onClick={() => setChartDataTableOpen(false)}
                  aria-label="Close data table"
                >
                  ×
                </button>
              </div>
              {dataTableRows.length === 0 ? (
                <p className="px-3 py-3 text-2xs text-loom-muted leading-relaxed">
                  Nothing to list yet. Wait for the chart to finish drawing, then use Redraw chart in the tool rail.
                </p>
              ) : (
                <table className="w-full text-2xs font-mono text-loom-text">
                  <caption className="sr-only">{displayTitle} data</caption>
                  <thead>
                    <tr className="border-b border-loom-border/60 text-loom-muted">
                      {dataTableRows[0]!.columns.map((c: string) => (
                        <th key={c} scope="col" className="px-2 py-1 text-left font-medium whitespace-nowrap">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {dataTableRows.map((row: { key: string; cells: unknown[] }) => (
                      <tr key={row.key} className="border-b border-loom-border/40 last:border-0">
                        {row.cells.map((cell: unknown, ci: number) => (
                          <td key={`${row.key}-${ci}`} className="px-2 py-1 whitespace-nowrap max-w-[10rem] truncate">
                            {cell == null ? "—" : String(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
          <div
            className={`relative flex max-w-full max-h-full ${
              isMobile ? "flex-col items-stretch gap-1.5" : "flex-row items-start gap-1.5"
            }`}
          >
          {!socialExportReady && activeChart && isMobile && !liveEdit && (
            <ChartToolRail orientation="horizontal" {...chartToolRailProps} />
          )}
          {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- chart stage: pointer orbit/scrub; keyboard on this node or scatter overlay */}
          <div
            ref={containerRef}
            // Not role=img: the stage holds real buttons, and arrow keys must reach handleMarkKeyDown.
            role={arranging ? "group" : activeChart && !usesScatterNavigation(activeChart) ? "application" : "group"}
            aria-roledescription="chart"
            aria-describedby="loom-chart-keys-hint"
            aria-label={chartA11yLabel}
            tabIndex={activeChart && !usesScatterNavigation(activeChart) ? 0 : undefined}
            onKeyDown={(e) => {
              if (orbitEnabled && !arranging && e.target === e.currentTarget && !e.metaKey && !e.ctrlKey && !e.altKey) {
                const camera = orbitCameraKey(sceneOrbit, e.key, e.shiftKey);
                if (camera) { e.preventDefault(); e.stopPropagation(); setSceneOrbit(camera); return; }
              }
              if (usesScatterNavigation(activeChart)) return;
              handleMarkKeyDown(e);
            }}
            className={`relative overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-loom-accent/60 ${
              !socialExportReady
                ? "rounded-lg border border-loom-border/90 shadow-[0_1px_0_color-mix(in_srgb,var(--loom-border)_40%,transparent),0_18px_40px_-28px_rgba(0,0,0,0.45)]"
                : ""
            } ${orbitEnabled ? "cursor-grab active:cursor-grabbing" : ""}`}
            onPointerDown={(e) => {
              if (!orbitEnabled || arranging || !e.isPrimary || e.button !== 0) return;
              if ((e.target as HTMLElement).closest("button, input, select, textarea, a, [role='dialog']")) return;
              e.currentTarget.focus({ preventScroll: true });
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              sceneOrbitDragRef.current = {
                x: e.clientX,
                y: e.clientY,
                yaw: sceneOrbit.yaw,
                pitch: sceneOrbit.pitch,
              };
            }}
            onPointerMove={(e) => {
              const drag = sceneOrbitDragRef.current;
              if (!drag) return;
              const dx = e.clientX - drag.x;
              const dy = e.clientY - drag.y;
              setSceneOrbit((o: { yaw: number; pitch: number; zoom: number }) => ({
                ...o,
                ...orbitRotation(drag.yaw + dx * 0.008, drag.pitch + dy * 0.008),
              }));
            }}
            onPointerUp={(e) => {
              const drag = sceneOrbitDragRef.current;
              sceneOrbitDragRef.current = null;
              // A click (not a drag) on the cube slices to that voxel's depth layer; empty space clears.
              if (activeChart?.kind === "dataCube" && drag && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) {
                const frame = cubeFrameRef.current;
                const rect = e.currentTarget.getBoundingClientRect();
                const cell = frame && pickDataCubeCell(frame.cube, dataCubeChartView(frame.cube, frame.w, frame.h, frame.opts),
                  (e.clientX - rect.left) / rect.width * frame.w, (e.clientY - rect.top) / rect.height * frame.h, frame.opts);
                const hz = cell?.zi;
                setCubeSlice((s: number | null) => (hz == null ? null : s === hz ? null : hz));
              }
            }}
            onPointerCancel={() => {
              sceneOrbitDragRef.current = null;
            }}
            onLostPointerCapture={() => { sceneOrbitDragRef.current = null; }}
            onTouchStart={(e) => {
              if (!orbitEnabled || arranging || e.touches.length !== 2) return;
              sceneOrbitDragRef.current = null;
              const [a, b] = [e.touches[0]!, e.touches[1]!];
              scenePinchRef.current = {
                dist: touchDistance(a, b),
                zoom: sceneOrbit.zoom,
              };
            }}
            onTouchMove={(e) => {
              if (!orbitEnabled || arranging || e.touches.length !== 2 || !scenePinchRef.current) return;
              const [a, b] = [e.touches[0]!, e.touches[1]!];
              const dist = touchDistance(a, b);
              if (scenePinchRef.current.dist < 1) return;
              const factor = dist / scenePinchRef.current.dist;
              const base = scenePinchRef.current.zoom;
              setSceneOrbit((o: { yaw: number; pitch: number; zoom: number }) => ({
                ...o,
                zoom: orbitZoom(base * factor),
              }));
            }}
            onTouchEnd={() => {
              scenePinchRef.current = null;
            }}
            onTouchCancel={() => { scenePinchRef.current = null; sceneOrbitDragRef.current = null; }}
            style={{
              width: chartFrameSize.width,
              height: chartFrameSize.height,
              maxWidth: socialExportTarget ? undefined : "100%",
              maxHeight: socialExportTarget ? undefined : "100%",
              flexShrink: 0,
              background: themeUi.bg,
            }}
          >
          <canvas
            ref={canvasRef}
            aria-label="WebGPU chart layer"
            className="absolute inset-0 w-full h-full"
            style={{
              zIndex: useWebGPUScatter || useWebGpuScene || useWebGpuGlobe || useWebGpuCube ? 1 : 0,
              // Default WebGPU clear is near-black; hide when Canvas 2D owns the frame
              // so aspect/device resizes never flash a black slab through a cleared 2D layer.
              visibility: useWebGPUScatter || useWebGpuScene || useWebGpuGlobe || useWebGpuCube ? "visible" : "hidden",
              pointerEvents: useWebGPUScatter || useWebGpuScene || useWebGpuGlobe || useWebGpuCube ? "auto" : "none",
            }}
          />
          <canvas
            ref={canvas2DRef}
            aria-label="Chart"
            data-loom-chart-canvas2d
            className="absolute inset-0 w-full h-full"
            style={{ zIndex: useWebGPUScatter || useWebGpuScene || useWebGpuCube ? 0 : 1 }}
          />
          <canvas
            ref={axesOverlayRef}
            aria-hidden
            className="absolute inset-0 w-full h-full pointer-events-none"
            style={{ zIndex: useWebGPUScatter || useWebGpuCube || useWebGpuScene || useWebGpuGlobe ? 2 : 0 }}
          />
          {/* Mark focus + pinned readouts (markFocus.ts) — above every chart layer, in exports too. */}
          <canvas
            ref={focusLayerRef}
            aria-hidden
            data-loom-focus-layer
            className="absolute inset-0 w-full h-full pointer-events-none"
            style={{ zIndex: 3 }}
          />
          {socialExportReady &&
            (chartAspect === "9:16" || socialExportTarget?.presetId === "stories") && (
            <div className="absolute inset-0 z-[5] pointer-events-none" aria-hidden>
              <div
                className="absolute inset-x-0 top-0 border-b border-dashed border-loom-warning/40 bg-loom-warning/10"
                style={{ height: "14%" }}
              />
              <div
                className="absolute inset-x-0 bottom-0 border-t border-dashed border-loom-warning/40 bg-loom-warning/10"
                style={{ height: "20%" }}
              />
              <span className="absolute top-1 left-1/2 -translate-x-1/2 text-[9px] font-mono text-loom-warning-text/90 bg-loom-bg/70 px-1 rounded">
                Stories safe zone
              </span>
            </div>
          )}
          {renderIssue && activeChart && (
            <div className="absolute inset-0 z-20 flex items-center justify-center p-6 bg-loom-bg/85 backdrop-blur-sm">
              <div className="loom-card max-w-md w-full p-4 space-y-3 border border-loom-accent/30 shadow-lg">
                <p className="text-sm font-semibold text-loom-text">{renderIssue.title}</p>
                <p className="text-2xs text-loom-muted leading-relaxed">{renderIssue.message}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={applyWorkingChart}
                    className="loom-btn-primary text-2xs py-1.5 px-3"
                  >
                    Pick a working suggestion
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPanelTab("chart");
                      if (!useLoomStore.getState().panelOpen) useLoomStore.getState().togglePanel();
                    }}
                    className="text-2xs py-1.5 px-3 rounded border border-loom-border text-loom-muted hover:border-loom-accent hover:text-loom-text"
                  >
                    Open Fields
                  </button>
                </div>
              </div>
            </div>
          )}
          {usesScatterNavigation(activeChart) && (
            <div
              ref={overlayRef}
              className="absolute inset-0 w-full h-full outline-none focus-visible:ring-2 focus-visible:ring-loom-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-loom-bg"
              tabIndex={0}
              role="application"
              aria-label="Scatter chart. Two-finger scroll pans, pinch or mouse wheel zooms toward cursor. Arrows pan, plus and minus zoom, zero resets. V pan, C crosshair, G lasso. Shift-drag to brush."
              style={{
                zIndex: 3,
                touchAction: "none",
                cursor:
                  chartInteractionMode === "crosshair"
                    ? "crosshair"
                    : chartInteractionMode === "lasso"
                      ? "crosshair"
                      : isPanning
                        ? "grabbing"
                        : "grab",
              }}
              onMouseMove={handleScatterMouseMove}
              onMouseLeave={() => {
                handleScatterPointerLeave();
                if (!brushStartRef.current) {
                  panStartRef.current = null;
                  setIsPanning(false);
                  setCrosshairPos(null);
                }
              }}
              onMouseDown={handleScatterMouseDown}
              onMouseUp={handleScatterMouseUp}
              onTouchStart={(e) => {
                if (e.touches.length === 2) {
                  panStartRef.current = null;
                  setIsPanning(false);
                  const [a, b] = [e.touches[0], e.touches[1]];
                  pinchRef.current = {
                    dist: touchDistance(a, b),
                    scale: scatterView.scale,
                    midX: (a.clientX + b.clientX) / 2,
                    midY: (a.clientY + b.clientY) / 2,
                  };
                } else if (e.touches.length === 1 && chartInteractionMode === "pan") {
                  const t = e.touches[0];
                  panStartRef.current = { x: t.clientX, y: t.clientY };
                  setIsPanning(true);
                }
              }}
              onTouchMove={(e) => {
                if (e.touches.length === 2 && pinchRef.current) {
                  e.preventDefault();
                  const [a, b] = [e.touches[0], e.touches[1]];
                  const dist = touchDistance(a, b);
                  if (pinchRef.current.dist < 1) return;
                  const factor = dist / pinchRef.current.dist;
                  const midX = (a.clientX + b.clientX) / 2;
                  const midY = (a.clientY + b.clientY) / 2;
                  applyPinchZoom(midX, midY, pinchRef.current.scale * factor, pinchRef.current.scale);
                } else if (e.touches.length === 1 && panStartRef.current) {
                  e.preventDefault();
                  const t = e.touches[0];
                  const dx = t.clientX - panStartRef.current.x;
                  const dy = t.clientY - panStartRef.current.y;
                  panStartRef.current = { x: t.clientX, y: t.clientY };
                  const d = scatterDataRef.current;
                  if (d) {
                    const cw = d.plot ? d.plot.right - d.plot.left : d.w - 2 * d.pad;
                    const ch = d.plot ? d.plot.bottom - d.plot.top : d.h - 2 * d.pad;
                    const dataPerPxX = cw > 0 ? (d.xMax - d.xMin) / cw : 0;
                    const dataPerPxY = ch > 0 ? (d.yMax - d.yMin) / ch : 0;
                    setScatterView((v: { scale: number; panX: number; panY: number }) => ({
                      ...v,
                      panX: v.panX + (dx * dataPerPxX) / v.scale,
                      panY: v.panY - (dy * dataPerPxY) / v.scale,
                    }));
                  }
                }
              }}
              onTouchEnd={() => {
                if (pinchRef.current) pinchRef.current = null;
                panStartRef.current = null;
                setIsPanning(false);
              }}
              onDoubleClick={(e) => {
                e.preventDefault();
                setScatterView({ scale: 1, panX: 0, panY: 0 });
              }}
              onPointerDown={(e) => {
                lastPointerTypeRef.current = e.pointerType;
              }}
              onClick={(e) => {
                if (lastPointerTypeRef.current === "touch" || wasDrag(e)) return;
                if (chartInteractionMode === "pan" && scatterTooltip && activeChart) {
                  pinMark(hoverMark, scatterTooltip);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape" && scatterTooltip) {
                  e.preventDefault();
                  e.stopPropagation();
                  setScatterTooltip(null);
                  setHoveredRowIndex(null);
                  return;
                }
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                if (chartInteractionMode === "pan" && scatterTooltip && activeChart) {
                  pinMark(hoverMark, scatterTooltip);
                }
              }}
            />
          )}
          {activeChart && !usesScatterNavigation(activeChart) && (() => {
            const hasCartesianZoom = Boolean(usesCartesianXZoom(activeChart) && cartesianInteractions);
            return (
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- canvas pointer/touch overlay; keyboard mark nav lives in useCanvas2DInteractions/useChartShortcuts
              <div
                ref={hasCartesianZoom ? overlayRef : undefined}
                tabIndex={hasCartesianZoom ? 0 : undefined}
                role={hasCartesianZoom ? "application" : undefined}
                aria-label={hasCartesianZoom ? "Cartesian chart. Shift+drag to zoom X. C for crosshair." : undefined}
                aria-hidden={hasCartesianZoom ? undefined : true}
                className={
                  hasCartesianZoom
                    ? "absolute inset-0 w-full h-full outline-none focus-visible:ring-2 focus-visible:ring-loom-accent/70"
                    : "absolute inset-0 w-full h-full"
                }
                // Pointer events + touch-action:none let a finger drag scrub the tooltip
                // (and orbit 3D scenes) instead of the browser claiming the gesture.
                style={{
                  zIndex: 2,
                  cursor:
                    activeChart.kind === "dataCube" || (hasCartesianZoom && chartInteractionMode !== "crosshair")
                      ? "grab"
                      : "crosshair",
                  touchAction: "none",
                }}
                onPointerMove={(e) => {
                  if (hasCartesianZoom && cartesianInteractions) {
                    cartesianInteractions.handleMouseMove(e);
                  }
                  if (!brushStartRef.current) {
                    handleCanvas2DPointerMove(e, "move");
                  }
                }}
                onPointerDown={(e) => {
                  lastPointerTypeRef.current = e.pointerType;
                  pointerDownAtRef.current = { x: e.clientX, y: e.clientY, brush: false };
                  if (hasCartesianZoom && cartesianInteractions) {
                    cartesianInteractions.handleMouseDown(e);
                  }
                  if (
                    !hasCartesianZoom ||
                    (!e.shiftKey && chartInteractionMode !== "select" && chartInteractionMode !== "crosshair")
                  ) {
                    handleCanvas2DPointerMove(e, "down");
                  }
                }}
                onPointerUp={() => {
                  if (hasCartesianZoom && cartesianInteractions) {
                    cartesianInteractions.handleMouseUp();
                  }
                }}
                onClick={(e) => {
                  // Click pins the hovered mark (touch pins from the readout's Pin button).
                  if (
                    lastPointerTypeRef.current === "touch" ||
                    wasDrag(e) ||
                    (hasCartesianZoom && (chartInteractionMode === "crosshair" || chartInteractionMode === "select"))
                  ) {
                    return;
                  }
                  pinMark(hoverMark, chartTooltip);
                }}
                onPointerLeave={(e) => {
                  if (hasCartesianZoom && !brushStartRef.current) {
                    setCrosshairPos(null);
                  }
                  if (e.pointerType !== "touch") handleCanvas2DPointerLeave();
                }}
              />
            );
          })()}
          {(() => {
            const hit = canvas2DHitRef.current;
            const outline = chromeHover ?? chartChromeFocus?.target ?? null;
            if (!outline || !hit || hit.w <= 0 || hit.h <= 0) return null;
            const r = chromeHighlightRect(outline, hit.w, hit.h, hit.pad);
            if (!r) return null;
            return (
              <div
                className="absolute pointer-events-none rounded-md border-2 border-loom-accent/70 bg-loom-accent/10 transition-[left,top,width,height,opacity] duration-150 z-[3]"
                style={{
                  left: `${(r.x / hit.w) * 100}%`,
                  top: `${(r.y / hit.h) * 100}%`,
                  width: `${(r.w / hit.w) * 100}%`,
                  height: `${(r.h / hit.h) * 100}%`,
                }}
                aria-hidden
              />
            );
          })()}
          {activeChart?.kind === "dataCube" && dataCube && !socialExportReady && !previewCaptureActive && (
            <>
              <DataCubePivotBar
                fontFamily={chartFontFamily}
                axisFontSize={chartRenderOpts.axisFontSize}
                cube={dataCube}
                ramp={continuousStops}
                showLegend={chartVisualOverrides.legendPosition !== "none"}
                slice={cubeSlice}
                tableOpen={cubeTableOpen}
                onSlice={setCubeSlice}
                onToggleTable={() => setCubeTableOpen((o: boolean) => !o)}
                onSwap={swapCubeAxes}
                onRotate={rotateCubeAxes}
                onReplace={replaceCubeAxis}
              />
              {cubeTableOpen && pivotTable && (
                <DataCubePivotTable
                  fillStage={isMobile && containerSize.h < 440}
                  fontFamily={chartFontFamily}
                  axisFontSize={chartRenderOpts.axisFontSize}
                  themeBg={themeUi.bg}
                  themeText={themeUi.text}
                  table={pivotTable}
                  ramp={continuousStops}
                  hover={cubeHover}
                  onHover={(cell) => {
                    setCubeHover(cell ? { ...cell, zi: cubeSlice } : null);
                    if (!cell) setChartTooltip(null);
                  }}
                />
              )}
            </>
          )}
          {brushRect && (
            <div
              className="fixed pointer-events-none border-2 border-loom-accent bg-loom-accent/10 z-[90]"
              style={{
                left: Math.min(brushRect.x1, brushRect.x2),
                top: Math.min(brushRect.y1, brushRect.y2),
                width: Math.abs(brushRect.x2 - brushRect.x1),
                height: Math.abs(brushRect.y2 - brushRect.y1),
              }}
            />
          )}
          {/* Lasso polygon overlay */}
          {lassoPoints.length > 1 && (
            <svg className="fixed inset-0 w-full h-full pointer-events-none z-[90]">
              <polyline
                points={lassoPoints.map((p: { x: number; y: number }) => `${p.x},${p.y}`).join(" ")}
                fill="none"
                stroke="var(--loom-accent)"
                strokeWidth={2}
                strokeDasharray="4 2"
              />
            </svg>
          )}
          {/* Crosshair overlay */}
          {crosshairPos && chartInteractionMode === "crosshair" && containerRef.current && (() => {
            const rect = containerRef.current!.getBoundingClientRect();
            const sx = crosshairPos.screenX - rect.left;
            const sy = crosshairPos.screenY - rect.top;
            const xType = activeChart?.xField ? (sampleRows?.types?.[sampleRows.columns.indexOf(activeChart.xField)] ?? "").toLowerCase() : "";
            return (
              <CrosshairTooltip
                crosshairPos={crosshairPos}
                sx={sx}
                sy={sy}
                xField={activeChart?.xField}
                yField={activeChart?.yField ?? undefined}
                xTypeHint={xType}
                fontFamily={chartFontFamily}
                axisFontSize={chartRenderOpts.axisFontSize ?? 12}
              />
            );
          })()}
          {/* Ruler measurement */}
          {rulerPins.length === 2 && (() => {
            const xUnit = chartRenderOpts.xUnit ?? null;
            const yUnit = chartRenderOpts.yUnit ?? columnStats.find((c) => c.name === activeChart?.yField)?.unit ?? null;
            const fmtX = (v: number) => formatUnitValue(v, { unit: xUnit, compact: true });
            const fmtY = (v: number) => formatUnitValue(v, { unit: yUnit, compact: true });
            return (
            <div className="absolute left-2 z-[6] max-w-[calc(100%-1rem)] tabular-nums text-loom-text bg-loom-surface/90 border border-loom-border rounded px-1.5 py-0.5" style={{ bottom: footerBandPx + 32, fontFamily: chartFontStack(chartFontFamily), fontSize: chartRenderOpts.axisFontSize, lineHeight: 1.5 }}>
              Δx={fmtX(Math.abs(rulerPins[1].x - rulerPins[0].x))} Δy={fmtY(Math.abs(rulerPins[1].y - rulerPins[0].y))}
              <button type="button" onClick={() => setRulerPins([])} aria-label="Clear ruler measurement" className="ml-1 text-loom-label hover:text-loom-text">×</button>
            </div>
            );
          })()}
          {/* Interactive series isolation chips on multi-series line / area charts */}
          {activeChart &&
            (activeChart.kind === "line" || activeChart.kind === "area") &&
            activeChart.colorField &&
            sampleRows &&
            !socialExportReady &&
            (() => {
              const ci = sampleRows.columns.indexOf(activeChart.colorField);
              if (ci < 0) return null;
              const seen: string[] = [];
              for (const row of sampleRows.rows) {
                const v = row[ci];
                if (v == null || v === "") continue;
                const s = String(v);
                if (!seen.includes(s)) {
                  seen.push(s);
                  if (seen.length > 8) break;
                }
              }
              if (seen.length < 2) return null;
              const q = seriesFilter.trim().toLowerCase();
              const filtered = q ? seen.filter((s) => s.toLowerCase().includes(q)) : seen;
              const shown = seen.length > 8 ? filtered.slice(0, 10) : filtered;
              return (
                <div
                  className="absolute left-2 z-[6] flex flex-col gap-1 max-w-[70%]"
                  style={{ bottom: footerBandPx + 6 }}
                  role="group"
                  aria-label="Isolate series"
                >
                  {seen.length > 8 && (
                    <input
                      type="search"
                      value={seriesFilter}
                      onChange={(e) => setSeriesFilter(e.target.value)}
                      placeholder={`Search ${seen.length} series…`}
                      aria-label="Filter series to isolate"
                      className="loom-input text-2xs py-0.5 px-2 max-w-[12rem]"
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-1">
                  {shown.map((seriesName) => {
                    const active = focusedSeries === seriesName;
                    return (
                      <button
                        key={seriesName}
                        type="button"
                        aria-pressed={active}
                        onClick={() => useLoomStore.getState().setFocusedSeries(seriesName)}
                        className={`text-2xs px-2 py-0.5 rounded-full border transition-colors ${
                          active
                            ? "border-loom-accent bg-loom-accent/20 text-loom-accent font-medium"
                            : focusedSeries
                              ? "border-loom-border/60 bg-loom-surface/70 text-loom-muted opacity-65 hover:opacity-100"
                              : "border-loom-border/70 bg-loom-surface/85 text-loom-text hover:border-loom-accent/60"
                        }`}
                        title={active ? `Show all ${activeChart.colorField} series` : `Isolate ${seriesName}`}
                      >
                        {seriesName}
                      </button>
                    );
                  })}
                  {focusedSeries && (
                    <button
                      type="button"
                      onClick={() => useLoomStore.getState().setFocusedSeries(null)}
                      aria-label="Show all series"
                      className="text-2xs px-1.5 py-0.5 rounded-full text-loom-muted hover:text-loom-text bg-loom-surface/85 border border-loom-border/60"
                    >
                      All
                    </button>
                  )}
                  {seen.length > 8 && filtered.length > 10 && (
                    <span className="text-2xs text-loom-muted">+{filtered.length - 10} more</span>
                  )}
                  </div>
                </div>
              );
            })()}
          {/* Pinned readouts are drawn on the focus layer; when 2 marks are pinned, show automatic Δ / % / ratio. */}
          {activeChart && pinnedTooltips.some((t: { chartId: string }) => t.chartId === activeChart.id) && (() => {
            const chartPins = pinnedTooltips.filter((t: { chartId: string }) => t.chartId === activeChart.id);
            const yUnit = chartRenderOpts.yUnit ?? columnStats.find((c) => c.name === activeChart.yField)?.unit ?? null;
            const deltaText =
              chartPins.length === 2
                ? formatPinDelta(chartPins[0]!, chartPins[1]!, activeChart.yField, activeChart.xField, yUnit)
                : null;
            return (
              <div
                className="absolute right-2 z-[6] flex items-center gap-1.5 text-2xs text-loom-text bg-loom-surface/95 border border-loom-border rounded-full pl-2.5 pr-1 py-0.5 shadow-sm"
                style={{ bottom: footerBandPx + (scatterViewMoved ? 40 : 8) }}
              >
                <span className="tabular-nums">
                  {chartPins.length} pinned
                  {deltaText ? (
                    <span className="ml-1.5 font-mono font-medium text-loom-accent">{deltaText}</span>
                  ) : (
                    <span className="hidden sm:inline text-loom-muted"> · in exports &amp; links</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setPinnedTooltips(pinnedTooltips.filter((t: { chartId: string }) => t.chartId !== activeChart.id))}
                  className="px-1.5 py-0.5 rounded-full text-loom-muted hover:text-loom-text hover:bg-loom-elevated"
                  aria-label="Clear pinned readouts"
                >
                  Clear
                </button>
              </div>
            );
          })()}
          {/* Mini-map when zoomed */}
          {usesScatterNavigation(activeChart) && scatterView.scale > 1.5 && scatterDataRef.current && (() => {
            const MH = 60, MW = 80;
            const sd = scatterDataRef.current;
            const xRange = sd.xMax - sd.xMin || 1, yRange = sd.yMax - sd.yMin || 1;
            const eff = getEffectiveScatterBounds(sd, scatterView);
            const vw = Math.max(2, ((eff.xMax - eff.xMin) / xRange) * MW);
            const vh = Math.max(2, ((eff.yMax - eff.yMin) / yRange) * MH);
            const vx0 = ((eff.xMin - sd.xMin) / xRange) * MW;
            const vy0 = MH - ((eff.yMax - sd.yMin) / yRange) * MH;
            return (
              <div className="absolute top-2 right-2 z-[6] border border-loom-border rounded bg-loom-surface/80 overflow-hidden" style={{ width: MW, height: MH }} aria-hidden>
                <svg width={MW} height={MH}>
                  {sd.points.slice(0, 500).map((p: { x: number; y: number }, i: number) => (
                    <circle key={i} cx={((p.x - sd.xMin) / xRange) * MW} cy={MH - ((p.y - sd.yMin) / yRange) * MH} r={1} fill="var(--loom-accent)" opacity={0.4} />
                  ))}
                  <rect x={vx0} y={vy0} width={vw} height={vh} fill="none" stroke="var(--loom-accent)" strokeWidth={1} />
                </svg>
              </div>
            );
          })()}
          {scatterViewMoved && (
            <button
              type="button"
              onClick={() => setScatterView({ scale: 1, panX: 0, panY: 0 })}
              aria-label="Reset pan and zoom"
              className="absolute bottom-2 right-2 z-10 px-2 py-1 text-2xs rounded border border-loom-border bg-loom-surface text-loom-text hover:bg-loom-elevated"
            >
              Reset view
            </button>
          )}
          {cartesianXViewMoved && setCartesianXView && (
            <button
              type="button"
              onClick={() => setCartesianXView(null)}
              aria-label="Reset horizontal zoom"
              className="absolute bottom-2 right-2 z-10 px-2 py-1 text-2xs rounded border border-loom-border bg-loom-surface text-loom-text hover:bg-loom-elevated"
            >
              Reset X zoom
            </button>
          )}
          <div className="absolute top-2 left-2 z-[6] flex flex-col items-start gap-1 pointer-events-none">
            <ChartEditSqlPill />
            {activeChart?.rowField && sampleRows && (() => {
              const ri = sampleRows.columns.indexOf(activeChart.rowField!);
              if (ri < 0 || countFacetGroupsDropped(sampleRows.rows, ri) <= 0) return null;
              const pages = facetGroupPageCount(sampleRows.rows, ri);
              return (
                <button
                  type="button"
                  onClick={() => setFacetPage?.(((facetPage ?? 0) + 1) % pages)}
                  aria-label={`Show next facet group (${facetPage + 1} of ${pages})`}
                  className="pointer-events-auto px-2 py-1 text-2xs rounded border border-loom-border bg-loom-surface/90 text-loom-text hover:bg-loom-elevated"
                >
                  More facet groups ({facetPage + 1}/{pages})
                </button>
              );
            })()}
          </div>
          {activeChart && (chartAnnotations[activeChart.id] ?? []).some((a: { arrowTo?: { x: number; y: number } }) => a.arrowTo) && (() => {
            const vw = Math.max(1, containerSize.w);
            const vh = Math.max(1, containerSize.h);
            const toneColor = (tone?: string) =>
              tone === "accent" ? "var(--loom-accent)" : tone === "warn" ? "var(--loom-warning)" : "var(--loom-border)";
            return (
              <svg
                className="absolute inset-0 w-full h-full pointer-events-none z-[3]"
                viewBox={`0 0 ${vw} ${vh}`}
                aria-hidden
              >
                <defs>
                  {(["neutral", "accent", "warn"] as const).map((tone) => (
                    <marker key={tone} id={`loom-arrow-${tone}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
                      <path d="M0,1 L7,4 L0,7 z" fill={toneColor(tone)} />
                    </marker>
                  ))}
                </defs>
                {(chartAnnotations[activeChart.id] ?? []).map((saved: import("@/lib/canvasArrangement").CanvasAnnotation) => {
                  const a = arrangementPreview && "annotation" in arrangementPreview && arrangementPreview.annotation.id === saved.id ? { ...saved, ...arrangementPreview.annotation } : saved;
                  if (!a.arrowTo) return null;
                  const tone = a.tone === "accent" || a.tone === "warn" ? a.tone : "neutral";
                  const tx = a.arrowTo.x * vw;
                  const ty = a.arrowTo.y * vh;
                  return (
                    <g key={`arrow-${a.id}`}>
                      <line
                        x1={a.x * vw}
                        y1={a.y * vh}
                        x2={tx}
                        y2={ty}
                        stroke={toneColor(tone)}
                        strokeWidth={1.5}
                        strokeLinecap="round"
                        markerEnd={`url(#loom-arrow-${tone})`}
                      />
                      <circle cx={tx} cy={ty} r={2.2} fill={toneColor(tone)} opacity={0.85} />
                    </g>
                  );
                })}
              </svg>
            );
          })()}
          {activeChart && (chartAnnotations[activeChart.id] ?? []).map((saved: import("@/lib/canvasArrangement").CanvasAnnotation) => {
            const a = arrangementPreview && "annotation" in arrangementPreview && arrangementPreview.annotation.id === saved.id ? { ...saved, ...arrangementPreview.annotation } : saved;
            const toneClass =
              a.tone === "accent"
                ? "border-loom-accent/80 bg-[color-mix(in_srgb,var(--loom-accent)_8%,var(--loom-surface)_94%)] shadow-sm"
                : a.tone === "warn"
                  ? "border-loom-warning/80 bg-[color-mix(in_srgb,var(--loom-warning)_10%,var(--loom-surface)_94%)] shadow-sm"
                  : "border-loom-border bg-loom-surface/95";
            return (
            // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- double-click edits note text; keyboard edit also lives in Visual → Notes
            <div
              key={a.id}
              onDoubleClick={() => {
                useLoomStore.getState().setPromptDialog({
                  title: "Edit note",
                  defaultValue: a.text,
                  confirmLabel: "Save",
                  onConfirm: (next) => {
                    if (next?.trim()) {
                      useLoomStore.getState().updateChartAnnotation(activeChart.id, a.id, { text: next.trim() });
                    }
                  },
                });
              }}
              title="Double-click to edit note"
              className={`absolute text-2xs font-mono px-1.5 py-0.5 rounded bg-loom-surface/95 border ${toneClass} text-loom-text z-[4] cursor-text`}
              style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${(a.width ?? .25) * 100}%`, fontFamily: chartFontStack(chartFontFamily), fontSize: a.fontSize ?? chartTypeRamp(chartRenderOpts.axisFontSize).mark, lineHeight: 1.4, padding: "4px 6px", whiteSpace: "pre-wrap", overflowWrap: "anywhere", transform: "translate(-50%, -50%)" }}
            >
              {a.text}
            </div>
          ); })}
          {arranging && arrangeReady && arrangementLayout && activeChart && !socialExportReady && !socialExportTarget && (
            <CanvasArrangeOverlay
              key={activeChart.id}
              width={containerSize.w}
              height={containerSize.h}
              frameInset={2}
              contentHeight={
                containerSize.h -
                ((chartFootnoteText || chartColorInfo?.stops?.length) &&
                (chartVisualOverrides.chromeInfoBand ?? "footer") === "footer"
                  ? FOOTNOTE_BAND_PX
                  : 0)
              }
              frameMax={chartFrameMax}
              layout={arrangementLayout}
              visual={chartVisualOverrides}
              annotations={chartAnnotations[activeChart.id] ?? []}
              allowPlot={ARRANGE_PLOT_KINDS.has(activeChart.kind) && !activeChart.rowField && !showMarginals}
              onPreview={setArrangementPreview}
              onCommit={commitArrangement}
              onDone={finishArranging}
            />
          )}
          </div>
          {!socialExportReady && activeChart && !isMobile && (
            <ChartToolRail
              orientation="vertical"
              {...chartToolRailProps}
              whyPanelClassName="w-[11.5rem] rounded-lg border border-loom-border bg-[color-mix(in_srgb,var(--loom-surface)_95%,transparent)] backdrop-blur-md p-2.5 shadow-sm"
            />
          )}
          </div>
        </div>
        <ChartHoverTooltip
          visible={!readoutsObscured && tooltipPresentation !== "off" && !!hoverTip}
          tip={hoverTip!}
          presentation={tooltipPresentation}
          fontFamily={chartFontFamily}
          axisFontSize={chartRenderOpts.axisFontSize ?? 12}
          tooltipLink={tooltipLink}
          hoverMark={hoverMark}
          hoverRef={hoverRef}
          activeChartId={activeChart?.id}
          pinnedTooltips={pinnedTooltips}
          stickyTooltip={stickyTooltip}
          stageRect={containerRef.current?.getBoundingClientRect() ?? null}
          entityBadge={
            activeChart && sampleRows && hoverTip && hoverTip.rowIndex >= 0
              ? resolveDiscoverEntityHover(activeChart, sampleRows.columns, sampleRows.rows, hoverTip.rowIndex)
              : null
          }
          comparisonBadge={(() => {
            if (!activeChart || !hoverTip) return null;
            const pins = pinnedTooltips.filter((t) => t.chartId === activeChart.id);
            if (pins.length !== 1 || (hoverRef && sameMark(pins[0]!.ref, hoverRef))) return null;
            const yUnit = chartRenderOpts.yUnit ?? columnStats.find((c) => c.name === activeChart.yField)?.unit ?? null;
            return formatPinDelta(pins[0]!, hoverTip, activeChart.yField, activeChart.xField, yUnit);
          })()}
          onFilterMark={
            hoverMark?.match?.length && sampleRows?.columns?.length
              ? () => {
                  const [ci, val] = hoverMark.match[0]!;
                  const col = sampleRows.columns[ci];
                  if (!col) return;
                  const st = useLoomStore.getState();
                  st.setTableColumnFilters({ ...st.tableColumnFilters, [col]: val });
                  st.setToast(`Filtered by ${col} = ${val}`);
                }
              : undefined
          }
          onPin={() => {
            if (!hoverMark || !hoverTip) return;
            const wasPinned = !!hoverRef && pinnedTooltips.some((t: { chartId: string; ref: Parameters<typeof sameMark>[0] }) => t.chartId === activeChart?.id && sameMark(t.ref, hoverRef));
            pinMark(hoverMark, hoverTip);
            if (stickyTooltip && !wasPinned) {
              setScatterTooltip(null);
              setChartTooltip(null);
              setHoveredRowIndex(null);
            }
          }}
          onDismiss={
            stickyTooltip
              ? () => {
                  setScatterTooltip(null);
                  setChartTooltip(null);
                  setHoveredRowIndex(null);
                }
              : undefined
          }
        />

        {activeChart && !liveEdit && (
          <div
            className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 border-t border-loom-border text-2xs text-loom-muted font-mono ${
              isMobile
                ? "min-h-7 py-1 pb-[max(0.25rem,env(safe-area-inset-bottom,0px))]"
                : "min-h-[var(--statusbar-height)] py-0.5"
            }`}
          >
            <span
              className={`truncate ${isMobile ? "max-w-[min(18rem,70vw)]" : "max-w-[min(28rem,45vw)]"}`}
              title={activeChart.subtitle ?? undefined}
            >
              {CHART_KIND_CATALOG.find((e) => e.value === activeChart.kind)?.label ?? activeChart.kind}
              {" · "}
              {activeChart.xField}
              {activeChart.yField ? ` × ${activeChart.yField}` : ""}
            </span>
            {!isMobile && (
              <>
                <span className="text-loom-border">·</span>
                <span
                  title={
                    [
                      !(useWebGPUScatter || useWebGpuScene || useWebGpuCube)
                        ? webGpuScatterFallbackReason({
                            kind: activeChart.kind,
                            gpuReady: Boolean(d.gpuReady),
                            forceCanvasCapture: Boolean(d.forceCanvasCapture),
                            hasSmartOverlays: Boolean(d.hasSmartOverlays),
                            connectScatterTrail,
                            showMarginals: Boolean(showMarginals),
                            customRefLineCount: (customRefLines[activeChart.id] ?? []).length,
                            chart: activeChart,
                            overrides: chartVisualOverrides,
                          })
                        : "WebGPU hardware acceleration active",
                      aggregationHint || null,
                    ]
                      .filter(Boolean)
                      .join(" · ") || undefined
                  }
                >
                  {useWebGPUScatter || useWebGpuScene || useWebGpuCube ? "Accelerated" : "Standard"}
                </span>
              </>
            )}
            {sampleHonestyLabel && (
              <>
                <span className="text-loom-border">·</span>
                <span className="tabular-nums" title={`${sampleHonestyLabel}${aggregationHint ? ` · ${aggregationHint}` : ""}`}>
                  {sampleHonestyLabel}
                </span>
              </>
            )}
            {!isMobile && (activeChart.kind === "scatter" || activeChart.kind === "bubble") && (
              <>
                <span className="text-loom-border">·</span>
                <span title="Press L while hovering to lock tooltip across charts">L = link</span>
              </>
            )}
            {tooltipLink && (
              <>
                <span className="text-loom-accent truncate max-w-[160px]">
                  {tooltipLink.field}={tooltipLink.value}
                </span>
                <button
                  type="button"
                  onClick={() => setTooltipLink(null)}
                  aria-label="Clear linked tooltip filter"
                  className="text-loom-muted hover:text-loom-text underline"
                >
                  Clear
                </button>
              </>
            )}
            {!isMobile &&
              !socialExportReady &&
              (chartAspect !== "free" ||
                chartDevice !== "desktop" ||
                (appSettings.chartDevice ?? "auto") !== "auto") && (
              <span
                className="ml-auto text-2xs font-mono text-loom-muted/80 tabular-nums"
                title="Chart frame aspect · device · pixel size"
              >
                {aspectLabel(chartAspect)}
                {" · "}
                {chartFrameSize.width}×{chartFrameSize.height}
              </span>
            )}
          </div>
        )}
      </div>
  );
}

function ChartEditSqlPill() {
  const querySql = useLoomStore((s) => s.querySql);
  if (!querySql.trim()) return null;
  return (
    <button
      type="button"
      onClick={() => useLoomStore.getState().setViewMode("query")}
      aria-label="Edit SQL query"
      title="Return to Query view to edit this SQL"
      className="pointer-events-auto px-2 py-0.5 text-2xs font-mono rounded-full border border-loom-border bg-loom-surface/90 text-loom-muted hover:text-loom-accent hover:border-loom-accent"
    >
      Edit SQL
    </button>
  );
}
