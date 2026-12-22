// PNG/SVG export handler registration for the Export tab (LOOM-141).
import { useEffect, type MutableRefObject, type RefObject } from "react";
import { useLoomStore } from "@/lib/store";
import type { ChartRecommendation } from "@/lib/recommendations";
import type { ChartVisualOverrides } from "@/lib/chartVisualTypes";
import type { DataCube, DataCubeRenderOpts } from "@/lib/dataCube";
import { canUseWebGpuScatter } from "@/lib/webGpuScatterEligibility";
import { getThemeUiColors } from "@/lib/chartPalettes";
import { resolveRuntimeTheme } from "@/lib/resolveEffectiveTheme";
import { resolveThemeChartStyle } from "@/lib/themeChartStyle";
import { stageDpr } from "./constants";
import { drawCanvasAnnotations } from "@/lib/canvasAnnotationDraw";
import { resolveChartPad } from "@/lib/chartLayout";
import { DEFAULT_PAD } from "@/lib/canvasCharts/shared";
import { isGpuSceneKind, extractGpuScenePoints, renderGpuSceneCanvas, type GpuSceneKind } from "@/lib/gpuScenes";
import { isWebGpuGlobeKind } from "@/lib/geoMaps";
import { ARRANGEMENT_KEYS, hasCanvasArrangement } from "@/lib/canvasArrangement";
import { renderDataCubeCanvas } from "@/lib/dataCube";
import { ensureChartFontLoaded, resolveChartFontFamily } from "@/lib/fontCatalog";
import { resolveChartAxisFontSize } from "@/lib/chartType";
import { applyChartSpecColors } from "@/lib/chartSpecColors";
import { svgExportMode } from "@/lib/chartSupport";
import { injectAnnotationsIntoSvg, injectRefLinesIntoSvg, wrapSnapshotAsVisualSvg, type SvgPlotBounds } from "@/lib/svgExportEnrich";
import { svgExportFootnote } from "@/lib/specParityUi";
import { registerStageProbe } from "@/lib/captureHelpers";


function numericDomainBounds(
  sampleRows: ChartExportState["sampleRows"],
  active: ChartRecommendation | null,
  left: number,
  top: number,
  right: number,
  bottom: number,
): SvgPlotBounds | null {
  if (!sampleRows?.rows.length || !active || right <= left || bottom <= top) return null;
  const extent = (field?: string | null): [number, number] | null => {
    if (!field) return null;
    const idx = sampleRows.columns.indexOf(field);
    if (idx < 0) return null;
    let lo = Infinity;
    let hi = -Infinity;
    for (const r of sampleRows.rows) {
      const v = Number(r[idx]);
      if (!Number.isFinite(v)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return Number.isFinite(lo) && Number.isFinite(hi) ? [lo, hi] : null;
  };
  const xExt = extent(active.xField);
  const yExt = extent(active.yField);
  if (!xExt && !yExt) return null;
  const isBarLike = active.kind === "bar" || active.kind === "lollipop" || active.kind === "histogram";
  const horizontal = active.layoutDirection === "right" || active.layoutDirection === "left";
  return {
    left,
    top,
    right,
    bottom,
    ...(xExt ? { xMin: xExt[0], xMax: xExt[1] } : {}),
    ...(yExt
      ? {
          yMin: isBarLike && yExt[0] > 0 ? 0 : yExt[0],
          yMax: isBarLike && yExt[1] < 0 ? 0 : yExt[1],
        }
      : {}),
    valueAxis: horizontal ? "x" : "y",
  };
}

/** Draw a stage layer onto the w×h composite: 1:1 when sizes match, scaled otherwise (preset captures). */
function drawLayer(ctx: CanvasRenderingContext2D, layer: CanvasImageSource & { width: number; height: number }, w: number, h: number): void {
  if (layer.width === w && layer.height === h) ctx.drawImage(layer, 0, 0);
  else ctx.drawImage(layer, 0, 0, w, h);
}

export type ChartExportState = {
  activeChart: ChartRecommendation | null;
  gpuReady: boolean;
  chartVisualOverrides: ChartVisualOverrides;
  hasChartAnomalies?: boolean;
  vegaSpec?: object | null;
  sampleRows: { columns: string[]; rows: (string | number | boolean | null)[][] } | null | undefined;
  colors?: string[];
  continuousStops?: string[];
  sceneOrbit?: { yaw: number; pitch: number; zoom: number };
  opacity?: number;
  pointSize?: number;
  chartFootnoteText?: string | null;
};

export type UseChartExportArgs = {
  setPngExportHandler: (fn: (() => Promise<Blob | null>) | null) => void;
  setSvgExportHandler: (fn: (() => Promise<string | null>) | null) => void;
  setSvgExportLabel: (label: string | null) => void;
  vegaSpec: object | null;
  savedChartVisualOverrides: ChartVisualOverrides;
  exportStateRef: MutableRefObject<ChartExportState>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  canvas2DRef: RefObject<HTMLCanvasElement | null>;
  axesOverlayRef: RefObject<HTMLCanvasElement | null>;
  focusLayerRef: RefObject<HTMLCanvasElement | null>;
  cubeFrameRef: MutableRefObject<{
    cube: DataCube;
    opts: DataCubeRenderOpts;
    w: number;
    h: number;
    baseCamera: { yaw: number; pitch: number; zoom: number };
  } | null>;
};

/** Registers PNG compositing and Vega SVG export handlers on the chart store. */
export function useChartExport(ctx: UseChartExportArgs): void {
  const {
    setPngExportHandler, setSvgExportHandler, setSvgExportLabel, vegaSpec, savedChartVisualOverrides,
    exportStateRef, canvasRef, canvas2DRef, axesOverlayRef, focusLayerRef, cubeFrameRef,
  } = ctx;

  // Let capture code size the "Current frame" export and see the on-chart footnote.
  useEffect(
    () =>
      registerStageProbe({
        cssSize: () => {
          const c = canvas2DRef.current;
          if (!c || c.width <= 0 || c.height <= 0) return null;
          const dpr = stageDpr();
          return { width: c.width / dpr, height: c.height / dpr };
        },
        footnoteText: () => exportStateRef.current.chartFootnoteText ?? null,
      }),
    [canvas2DRef, exportStateRef],
  );

  useEffect(() => {
      setPngExportHandler(async (): Promise<Blob | null> => {
        const { activeChart: ac, gpuReady: gpu, chartVisualOverrides: overrides } = exportStateRef.current;
        const canvas = canvasRef.current;
        const canvas2D = canvas2DRef.current;
        const axesOverlay = axesOverlayRef.current;
        if (!canvas || !canvas2D || !ac) return null;
        const st = useLoomStore.getState();
        const family = resolveChartFontFamily(overrides.fontFamily, st.appSettings.font, st.appSettings.faces);
        await Promise.all([
          ensureChartFontLoaded(family, st.appSettings.faces, overrides.titleFontWeight ?? 600),
          ...(ac.kind === "wordCloud" ? [ensureChartFontLoaded(overrides.wordCloudFont || family, st.appSettings.faces, 500)] : []),
        ]);
        // Font loading triggers the chart repaint; capture after React and canvas have painted.
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const capturing =
          !!st.previewCapture || !!st.socialExportTarget || st.socialExportReady;
        const smart = st.smartResults;
        const hasChartAnomalies = !!exportStateRef.current.hasChartAnomalies;
        const exportHasSmartOverlays = hasChartAnomalies || Boolean(
          smart &&
            ((smart.anomaly?.rowIndices?.length ?? 0) > 0 ||
              (smart.trend?.points?.length ?? 0) >= 2 ||
              (smart.forecast?.points?.length ?? 0) > 0 ||
              (smart.referenceLines?.lines?.length ?? 0) > 0 ||
              (smart.clusters && Object.keys(smart.clusters.rowToCluster).length > 0)),
        );
        const useWebGPU = canUseWebGpuScatter({
          kind: ac.kind,
          gpuReady: gpu,
          forceCanvasCapture: capturing,
          hasSmartOverlays: exportHasSmartOverlays,
          connectScatterTrail: st.connectScatterTrail,
          showMarginals: st.showMarginals,
          customRefLineCount: st.customRefLines[ac.id]?.length ?? 0,
          chart: ac,
          overrides,
        });
        // Prefer the layer that actually holds pixels; size from whichever is ready
        const w = Math.max(canvas2D.width, useWebGPU ? canvas.width : 0);
        const h = Math.max(canvas2D.height, useWebGPU ? canvas.height : 0);
        if (w === 0 || h === 0) return null;
        try {
          const off = document.createElement("canvas");
          off.width = w;
          off.height = h;
          const ctx = off.getContext("2d");
          if (!ctx) return null;
          const themeUi = getThemeUiColors(resolveRuntimeTheme(st.appSettings.theme));
          ctx.fillStyle = themeUi.bg;
          ctx.fillRect(0, 0, w, h);
          const cubeFrame = ac.kind === "dataCube" ? cubeFrameRef.current : null;
          if (cubeFrame) {
            // Voxels may live on the WebGPU layer — redraw the whole cube on Canvas instead of compositing.
            ctx.save();
            ctx.scale(w / cubeFrame.w, h / cubeFrame.h);
            renderDataCubeCanvas(ctx, cubeFrame.cube, cubeFrame.w, cubeFrame.h, {
              ...cubeFrame.opts,
              camera: cubeFrame.baseCamera,
              contentInsets: undefined,
              centerOf: undefined,
              showLegend: overrides.legendPosition !== "none",
              hovered: null,
            });
            ctx.restore();
          } else {
            const exp = exportStateRef.current;
            const cssW = canvas2D.width / stageDpr();
            const cssH = canvas2D.height / stageDpr();
            // Geo maps / globes already paint title, categorical legend, size key, and
            // footnote on canvas2D (and GPU globe sits on the WebGPU layer). Re-rendering
            // them here dropped the city color key from Share / Save PNGs — composite the
            // live stage instead so the export matches what you see.
            // Particle GPU scenes still re-draw on Canvas for a reliable readback.
            const needsSceneCanvas = !hasChartAnomalies && isGpuSceneKind(ac.kind) && !isWebGpuGlobeKind(ac.kind) && !hasCanvasArrangement(overrides);
            if (needsSceneCanvas && exp.sampleRows?.rows.length) {
              ctx.save();
              ctx.scale(w / cssW, h / cssH);
              const pad = resolveChartPad({
                kind: ac.kind,
                width: cssW,
                height: cssH,
                basePad: overrides.chartPadding ?? DEFAULT_PAD,
                titleLayout: overrides.titleLayout,
                tickRotation: overrides.tickRotation ?? 0,
                chartFrame: overrides.chartFrame,
                isCompact: false,
                legendPosition: overrides.legendPosition,
                axisFontSize: overrides.axisFontSize,
                // Match the live stage (useChartRenderOpts): the band is reserved when a footnote
                // actually renders — sourceFootnote defaults to "credit", not "off".
                sourceFootnote: Boolean(exp.chartFootnoteText),
                chromeInfoBand: overrides.chromeInfoBand ?? "footer",
              });
              const ui = themeUi;
              const sceneOpts = {
                ...overrides,
                colors: exp.colors ?? [],
                lineCap: overrides.lineCap, lineJoin: overrides.lineJoin,
                opacity: exp.opacity ?? 0.85,
                fontFamily: resolveChartFontFamily(overrides.fontFamily, st.appSettings.font, st.appSettings.faces),
                axisFontSize: resolveChartAxisFontSize(overrides.axisFontSize),
                themeText: ui.text,
                themeMuted: ui.label,
                themeBorder: ui.border,
                themeBg: ui.bg,
                pointSize: exp.pointSize ?? 5,
                channelInvert: ac.channelInvert ?? undefined,
                yaw: exp.sceneOrbit?.yaw ?? 0.55,
                pitch: exp.sceneOrbit?.pitch ?? 0.35,
                zoom: exp.sceneOrbit?.zoom ?? 1,
              };
              const cols = exp.sampleRows.columns;
              const rows = exp.sampleRows.rows;
              const packed = extractGpuScenePoints(rows, cols, {
                xField: ac.xField,
                yField: ac.yField,
                zField: ac.zField,
                colorField: ac.colorField,
                sizeField: ac.sizeField,
                timeField: ac.timeField,
                trailId: ac.trailId,
                invertSize: !!ac.channelInvert?.size,
                invertZ: !!ac.channelInvert?.z,
              });
              if (packed) {
                renderGpuSceneCanvas(ac.kind as GpuSceneKind, ctx, packed, cssW, cssH, pad, sceneOpts);
              }
              ctx.restore();
            } else {
              try {
                drawLayer(ctx, canvas2D, w, h);
              } catch {
                /* tainted / lost context */
              }
              if (useWebGPU && canvas.width > 0 && canvas.height > 0) {
                try {
                  drawLayer(ctx, canvas, w, h);
                } catch {
                  /* WebGPU readback can fail mid-resize */
                }
              }
            }
            if (axesOverlay && axesOverlay.width > 0 && axesOverlay.height > 0) {
              try {
                drawLayer(ctx, axesOverlay, w, h);
              } catch {
                /* ignore */
              }
            }
          }
          // Pinned readouts + focus rings: the highlighted story travels with the PNG.
          const focusLayer = focusLayerRef.current;
          if (focusLayer && focusLayer.width > 0 && focusLayer.height > 0 && Math.abs(focusLayer.width / focusLayer.height - w / h) < 0.02) {
            try {
              drawLayer(ctx, focusLayer, w, h);
            } catch {
              /* ignore */
            }
          }
          drawCanvasAnnotations(ctx, w, h, st.chartAnnotations[ac.id] ?? [], themeUi, { width: canvas2D.width / stageDpr(), height: canvas2D.height / stageDpr() }, { fontFamily: resolveChartFontFamily(overrides.fontFamily, st.appSettings.font, st.appSettings.faces), axisFontSize: overrides.axisFontSize });
          // Attribution (source / time / handle / Loom mark) is not drawn here: capturePlatformPng
          // reserves its own band under the chart instead of overlaying chart ink.
          return new Promise<Blob | null>((resolve) => {
            off.toBlob((blob) => resolve(blob), "image/png");
          });
        } catch {
          return null;
        }
      });
    const chartKind = exportStateRef.current.activeChart?.kind;
    const svgMode = svgExportMode(vegaSpec, chartKind);
    const hasArrangement = ARRANGEMENT_KEYS.some((key) => savedChartVisualOverrides[key] != null);
    setSvgExportLabel(
      svgMode === "off"
        ? "Visual SVG snapshot (embedded raster with vector annotations)"
        : svgExportFootnote(chartKind, hasArrangement),
    );
    setSvgExportHandler(
      svgMode === "off"
        ? async (): Promise<string | null> => {
            const st = useLoomStore.getState();
            const png = st.pngExportHandler ? await st.pngExportHandler() : null;
            if (!png) return null;
            const dataUrl = await new Promise<string | null>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
              reader.onerror = () => resolve(null);
              reader.readAsDataURL(png);
            });
            if (!dataUrl) return null;
            const active = exportStateRef.current.activeChart;
            const anns = active ? (st.chartAnnotations[active.id] ?? []) : [];
            const refLines = active ? (st.customRefLines[active.id] ?? []) : [];
            const theme = resolveRuntimeTheme(st.appSettings.theme);
            const ui = getThemeUiColors(theme);
            const host = canvas2DRef.current || canvasRef.current || axesOverlayRef.current;
            const w = host?.clientWidth || 800;
            const h = host?.clientHeight || 500;
            const pad = active
              ? resolveChartPad({
                  kind: active.kind,
                  width: w,
                  height: h,
                  basePad: st.chartVisualOverrides.chartPadding ?? DEFAULT_PAD,
                  titleLayout: st.chartVisualOverrides.titleLayout,
                  tickRotation: st.chartVisualOverrides.tickRotation ?? 0,
                  chartFrame: st.chartVisualOverrides.chartFrame,
                  isCompact: false,
                  legendPosition: st.chartVisualOverrides.legendPosition,
                  axisFontSize: st.chartVisualOverrides.axisFontSize,
                  sourceFootnote: Boolean(exportStateRef.current.chartFootnoteText),
                  chromeInfoBand: st.chartVisualOverrides.chromeInfoBand ?? "footer",
                })
              : DEFAULT_PAD;
            const refBounds = refLines.length
              ? numericDomainBounds(exportStateRef.current.sampleRows, active, pad, pad, w - pad, h - pad)
              : null;
            return wrapSnapshotAsVisualSvg(
              dataUrl,
              w,
              h,
              anns,
              {
                bg: ui.bg,
                border: ui.border,
                text: ui.text,
                accent: ui.accent,
              },
              refLines,
              refBounds ?? undefined,
            );
          }
        : async (): Promise<string | null> => {
            const { vegaSpec: spec, sampleRows: rows, colors: exportColors, continuousStops: exportStops } =
              exportStateRef.current;
            if (!spec || !rows?.rows?.length) return null;
            try {
              const { compile } = await import("vega-lite");
              const vega = await import("vega");
              // Cap SVG rows at 5,000 evenly spaced samples so large tables don't stall Vega.
              const MAX_SVG_ROWS = 5_000;
              const srcRows = rows.rows;
              const sampledRows =
                srcRows.length <= MAX_SVG_ROWS
                  ? srcRows
                  : Array.from({ length: MAX_SVG_ROWS }, (_, k) =>
                      srcRows[Math.floor((k * srcRows.length) / MAX_SVG_ROWS)]!,
                    );
              const values = sampledRows.map((row) => {
                const obj: Record<string, unknown> = {};
                rows.columns.forEach((col, i) => {
                  obj[col] = row[i];
                });
                return obj;
              });
              // Specs carry dark-theme text colors; an exported file needs the current theme's
              // colors on an opaque background so it reads wherever it's opened.
              const { vegaExportConfigForTheme } = await import("@/lib/vegaThemeConfig");
              const current = useLoomStore.getState();
              const visual = resolveThemeChartStyle(
                resolveRuntimeTheme(current.appSettings.theme),
                current.chartVisualOverrides,
              );
              await ensureChartFontLoaded(
                resolveChartFontFamily(visual.fontFamily, current.appSettings.font, current.appSettings.faces),
                current.appSettings.faces,
                visual.titleFontWeight ?? 600,
              );
              const exportConfig = vegaExportConfigForTheme(resolveRuntimeTheme(current.appSettings.theme), {
                ...visual,
                colorblindCharts: current.appSettings.colorblindCharts,
                fontFamily: resolveChartFontFamily(
                  visual.fontFamily,
                  current.appSettings.font,
                  current.appSettings.faces,
                ),
              });
              const base = (spec as { config?: Record<string, unknown> }).config ?? {};
              const specWithData = {
                ...applyChartSpecColors(spec as Record<string, unknown>, exportColors ?? [], exportStops ?? []),
                data: { values },
                config: {
                  ...base,
                  ...exportConfig,
                  axis: { ...(base.axis as object | undefined), ...(exportConfig.axis as object) },
                  title: { ...(base.title as object | undefined), ...(exportConfig.title as object) },
                  legend: { ...(base.legend as object | undefined), ...(exportConfig.legend as object) },
                },
              };
              const compiled = compile(specWithData as Parameters<typeof compile>[0]);
              const view = new vega.View(vega.parse(compiled.spec), { renderer: "none" });
              await view.runAsync();
              let svg = await view.toSVG();
              const active = exportStateRef.current.activeChart;
              const refLines = active ? (current.customRefLines[active.id] ?? []) : [];
              let vegaBounds: SvgPlotBounds | null = null;
              if (refLines.length) {
                try {
                  const vp = view.padding() as { left?: number; top?: number; right?: number; bottom?: number } | undefined;
                  const pl = Number.isFinite(vp?.left) ? vp!.left! : 0;
                  const pt = Number.isFinite(vp?.top) ? vp!.top! : 0;
                  const left = pl;
                  const top = pt;
                  const right = pl + view.width();
                  const bottom = pt + view.height();
                  const numDomain = (name: string): [number, number] | null => {
                    const sc = view.scale(name) as { domain?: () => unknown[] } | undefined;
                    const dom = typeof sc?.domain === "function" ? sc.domain() : null;
                    if (!Array.isArray(dom) || dom.length !== 2) return null;
                    const a = Number(dom[0]);
                    const b = Number(dom[1]);
                    return Number.isFinite(a) && Number.isFinite(b) && a !== b ? [a, b] : null;
                  };
                  const xDom = numDomain("x");
                  const yDom = numDomain("y");
                  if (xDom || yDom) {
                    const horizontal = active?.layoutDirection === "right" || active?.layoutDirection === "left";
                    vegaBounds = {
                      left,
                      top,
                      right,
                      bottom,
                      ...(xDom ? { xMin: xDom[0], xMax: xDom[1] } : {}),
                      ...(yDom ? { yMin: yDom[0], yMax: yDom[1] } : {}),
                      valueAxis: horizontal ? "x" : "y",
                    };
                  } else {
                    vegaBounds = numericDomainBounds(rows, active, left, top, right, bottom);
                  }
                } catch {
                  vegaBounds = null;
                }
              }
              view.finalize();
              const anns = active ? (current.chartAnnotations[active.id] ?? []) : [];
              if (!anns.length && !refLines.length) return svg;
              const ui = getThemeUiColors(resolveRuntimeTheme(current.appSettings.theme));
              const theme = {
                bg: ui.bg,
                border: ui.border,
                text: ui.text,
                accent: ui.accent,
              };
              if (refLines.length && vegaBounds) {
                svg = injectRefLinesIntoSvg(svg, refLines, vegaBounds, theme);
              }
              return anns.length ? injectAnnotationsIntoSvg(svg, anns, theme) : svg;
            } catch (e) {
              console.warn("[Loom] SVG export failed:", e);
              return null;
            }
          },
    );
    return () => {
      setPngExportHandler(null);
      setSvgExportHandler(null);
      setSvgExportLabel(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handlers snapshot DOM via refs; re-bind when export spec/overrides change
  }, [setPngExportHandler, setSvgExportHandler, setSvgExportLabel, vegaSpec, savedChartVisualOverrides]);
}
