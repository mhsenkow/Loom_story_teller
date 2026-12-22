// Cohesive rendering sub-passes extracted from paintActiveChart (5.15).
import { categoryIndex, radiusFromPointSize } from "@/lib/chartInk";
import { groupChartChannels } from "@/lib/channelGroups";
import { notifyChartPainted } from "@/lib/chartPaintSignal";
import { chartFont, chartTypeRamp } from "@/lib/chartType";
import { FOOTNOTE_BAND_PX, resolveChartPad } from "@/lib/chartLayout";
import { chartFootnoteReservePx, drawChartSourceFootnote } from "@/lib/chartLooks";
import { drawLegend } from "@/lib/chartLegend";
import type { ChartRenderOpts } from "@/lib/chartRenderTypes";
import type { ChartChromeLayout } from "@/lib/chartChromeLink";
import { easeOutCubic } from "@/lib/motion";
import { hexToRgb01 } from "@/lib/chartPalettes";
import { markSymbols } from "@/lib/markSymbols";
import { DEFAULT_PAD } from "@/lib/canvasCharts/shared";
import {
  extractGpuScenePoints,
  fireflyDensity,
  fireflyGlowPoints,
  fireflyPalette,
  fireflyLayout,
  orbitSceneLayout,
  normalizeOrbitValue,
  type OrbitFrame,
  type GpuSceneKind,
} from "@/lib/gpuScenes";
import { isGeoMapKind, isWebGpuGlobeKind } from "@/lib/geoMaps";
import {
  cubeCellCenter,
  cubeCellKey,
  dataCubeChartView,
  type DataCube,
  type DataCubeRenderOpts,
  drawDataCubeBackLayer,
  drawDataCubeFrontLayer,
  renderDataCubeCanvas,
} from "@/lib/dataCube";
import { isOddChartKind } from "@/lib/oddCharts";
import type { HitTarget } from "@/lib/chartTooltip";
import type { ChartRecommendation } from "@/lib/recommendations";
import { stageDpr } from "./constants";
import type { ChartPaintParams } from "./paintActiveChart";

/** Data cube: back walls on 2D canvas → voxels on WebGPU (or 2D) → labels on the overlay. */
export function paintDataCubePass(
  p: ChartPaintParams,
  reportArrangementLayout: (layout: ChartChromeLayout) => void,
): void {
  const {
    refs: { canvas2DRef, axesOverlayRef, cubeRendererRef, canvas2DHitRef, cubeFrameRef, cubeTransitionRef },
    dataCube,
    cubeHover,
    cubeSlice,
    cubeTableOpen,
    cubeAnim,
    sceneOrbit,
    continuousStops,
    opacity,
    forceCanvasCapture,
    socialExportReady,
    isMobile,
    chartFontFamily,
    chartRenderOpts,
    chartVisualOverrides,
    themeUi,
    chartAnomalies,
    chartFootnoteText,
    chartColorInfo,
    footnoteOpts,
    useWebGpuCube,
  } = p;

  canvas2DHitRef.current = null;
  const canvas2D = canvas2DRef.current;
  const overlay = axesOverlayRef.current;
  const ctx = canvas2D?.getContext("2d", { willReadFrequently: true });
  const octx = overlay?.getContext("2d");
  if (!canvas2D || !ctx) return;

  const dpr = stageDpr();
  const w = canvas2D.width / dpr;
  const h = canvas2D.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (octx && overlay) {
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, overlay.width, overlay.height);
  }

  if (!dataCube) {
    cubeFrameRef.current = null;
    ctx.fillStyle = themeUi.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = themeUi.muted;
    ctx.font = chartFont(chartRenderOpts.axisFontSize ?? 12, chartFontFamily);
    ctx.textAlign = "center";
    ctx.fillText("No rows land in the cube — try other Rows / Columns / Depth fields", w / 2, h / 2);
    ctx.textAlign = "left";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return;
  }

  const tr = cubeTransitionRef.current;
  const animating = !!tr && tr.cube === dataCube && cubeAnim < 1;
  const ease = easeOutCubic(cubeAnim);
  const centerOf = animating
    ? (cell: DataCube["cells"][number]): [number, number, number] => {
        const to = cubeCellCenter(dataCube, cell.xi, cell.yi, cell.zi);
        const from = tr!.from.get(cubeCellKey(dataCube, cell));
        if (!from) return to;
        return [
          from[0] + (to[0] - from[0]) * ease,
          from[1] + (to[1] - from[1]) * ease,
          from[2] + (to[2] - from[2]) * ease,
        ];
      }
    : undefined;

  const cubeOpts: DataCubeRenderOpts = {
    ramp: continuousStops,
    opacity,
    camera: sceneOrbit,
    slice: cubeSlice,
    contentInsets:
      !forceCanvasCapture && !socialExportReady
        ? { top: isMobile ? 56 : 88, bottom: cubeTableOpen ? h * 0.44 : 0 }
        : undefined,
    centerOf,
    fontFamily: chartFontFamily,
    axisFontSize: chartRenderOpts.axisFontSize,
    spaceUse: chartVisualOverrides.spaceUse,
    themeText: themeUi.text,
    themeMuted: themeUi.label,
    themeBorder: themeUi.border,
    themeBg: themeUi.bg,
    // The HTML pivot bar carries the legend live; Canvas draws it only for capture / export.
    showLegend: chartVisualOverrides.legendPosition !== "none" && (forceCanvasCapture || !!socialExportReady),
    hovered: cubeHover,
    anomalyCells: chartAnomalies?.cells,
    footerReserve: chartFootnoteReservePx(chartFootnoteText, {
      hasColorRamp: !!chartColorInfo?.stops?.length,
      pad: 24,
      axisFontSize: chartRenderOpts.axisFontSize,
    }),
  };

  cubeFrameRef.current = { cube: dataCube, opts: cubeOpts, w, h, baseCamera: sceneOrbit };
  reportArrangementLayout({ plot: { x: 24, y: 24, w: Math.max(0, w - 48), h: Math.max(0, h - 48) } });

  if (useWebGpuCube && cubeRendererRef.current && octx) {
    const view = dataCubeChartView(dataCube, w, h, cubeOpts);
    ctx.fillStyle = themeUi.bg;
    ctx.fillRect(0, 0, w, h);
    const far = drawDataCubeBackLayer(ctx, dataCube, view, cubeOpts);
    cubeRendererRef.current.render(dataCube, view, continuousStops, opacity, cubeOpts);
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawDataCubeFrontLayer(octx, dataCube, view, far, cubeOpts);
    if (chartFootnoteText || chartColorInfo?.stops?.length) {
      drawChartSourceFootnote(octx, w, h, 24, chartFootnoteText ?? "", {
        ...footnoteOpts(themeUi.label, themeUi.border),
      });
    }
    drawGhostWatermark(octx, chartRenderOpts, p.sampleRows.total_rows, w, h, 24, chartFontFamily, themeUi.text);
    octx.setTransform(1, 0, 0, 1, 0, 0);
  } else {
    renderDataCubeCanvas(ctx, dataCube, w, h, cubeOpts);
    if (chartFootnoteText || chartColorInfo?.stops?.length) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawChartSourceFootnote(ctx, w, h, 24, chartFootnoteText ?? "", {
        ...footnoteOpts(themeUi.label, themeUi.border),
      });
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawGhostWatermark(ctx, chartRenderOpts, p.sampleRows.total_rows, w, h, 24, chartFontFamily, themeUi.text);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  notifyChartPainted();
}

/** WebGPU particle / 3D scenes (scatter3d, firefly) + live globe points. */
export function paintGpuScenePass(p: ChartPaintParams): void {
  const {
    refs: { canvasRef, canvas2DRef, sceneRendererRef, canvas2DHitRef },
    activeChart,
    sampleRows,
    chartSampleRows,
    chartFootnoteText,
    chartColorInfo,
    chartRenderOpts,
    chartVisualOverrides,
    themeUi,
    colors,
    opacity,
    pointSize,
    isCompact,
    sceneOrbit,
    setHitsVersion,
  } = p;

  if (!sceneRendererRef.current) return;
  // Drop the previous chart's marks so hover / focus / pins never resolve against them.
  canvas2DHitRef.current = null;
  const canvas2D = canvas2DRef.current;
  if (canvas2D) {
    const ctx = canvas2D.getContext("2d", { willReadFrequently: true });
    if (ctx) {
      const dpr = stageDpr();
      const w = canvas2D.width / dpr;
      const h = canvas2D.height / dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = themeUi.bg;
      ctx.fillRect(0, 0, w, h);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
  }

  // Title + credit live on the axes overlay (raised above the GPU canvas) and are
  // painted by the overlay effect — don't clear it here, or orbiting the scene
  // (which re-runs this effect, not that one) would wipe the title.
  const sceneRows = chartSampleRows?.rows ?? sampleRows.rows;
  const sceneCols = chartSampleRows?.columns ?? sampleRows.columns;
  const groupedScene = groupChartChannels(sceneRows, sceneCols, activeChart);
  const packed = extractGpuScenePoints(groupedScene.rows, groupedScene.columns, {
    xField: activeChart.xField,
    yField: activeChart.yField,
    zField: activeChart.zField,
    colorField: groupedScene.colorField,
    sizeField: activeChart.sizeField,
    timeField: activeChart.timeField,
    trailId: activeChart.trailId,
    invertSize: !!activeChart.channelInvert?.size,
    invertZ: !!activeChart.channelInvert?.z,
  });

  if (packed) {
    const canvas = canvasRef.current;
    const dpr = stageDpr();
    const w = canvas ? canvas.width / dpr : 800;
    const h = canvas ? canvas.height / dpr : 600;
    const mode = isWebGpuGlobeKind(activeChart.kind)
      ? "globe"
      : (activeChart.kind as GpuSceneKind);

    let points = packed.points;
    let bounds: { xMin: number; xMax: number; yMin: number; yMax: number; zMin: number; zMax: number } = packed;
    let plotRect: { left: number; top: number; right: number; bottom: number } | undefined;
    let orbitFrame: OrbitFrame | undefined;
    let crowd = { alpha: 1, size: 1 };

    const scenePad = () =>
      resolveChartPad({
        kind: activeChart.kind,
        width: w,
        height: h,
        basePad: chartRenderOpts.chartPadding ?? DEFAULT_PAD,
        titleLayout: chartRenderOpts.titleLayout,
        tickRotation: chartRenderOpts.tickRotation,
        chartFrame: chartRenderOpts.chartFrame,
        isCompact,
        legendPosition: chartRenderOpts.legendPosition,
        axisFontSize: chartRenderOpts.axisFontSize,
        sourceFootnote: chartRenderOpts.sourceFootnote,
        chromeInfoBand: chartRenderOpts.chromeInfoBand,
      });
    const sceneHeight = () =>
      h -
      ((chartFootnoteText || chartColorInfo?.stops?.length) &&
      (chartVisualOverrides.chromeInfoBand ?? "footer") === "footer"
        ? FOOTNOTE_BAND_PX
        : 0);

    const buildSceneHit = (
      cx: number,
      cy: number,
      r: number,
      rowIndex: number | undefined,
      yVal: number,
      cols: string[],
      fieldList: (string | null | undefined)[],
    ): HitTarget => {
      const row = rowIndex != null && rowIndex >= 0 && rowIndex < sceneRows.length ? sceneRows[rowIndex] : null;
      const fields = fieldList.filter((f): f is string => !!f && cols.includes(f));
      const label = row && fields.length ? String(row[cols.indexOf(fields[0]!)] ?? "") : "";
      return {
        shape: "circle",
        cx,
        cy,
        r,
        match: [],
        rowIndex,
        ...(row && fields.length
          ? {
              summary: {
                columns: fields,
                row: fields.map((f) => {
                  const v = row[cols.indexOf(f)];
                  return v == null || typeof v === "boolean" ? (v == null ? null : String(v)) : v;
                }),
              },
              reading: Number.isFinite(yVal) ? { label, value: yVal, measure: activeChart.yField ?? activeChart.xField } : undefined,
            }
          : {}),
      };
    };

    if (activeChart.kind === "scatter3d") {
      const orbitPad = scenePad();
      const orbitHeight = sceneHeight();
      const layout = orbitSceneLayout(packed, w, orbitHeight, orbitPad, sceneOrbit);
      orbitFrame = layout.frame;
      // Painter order is required for translucent sprites; normalize before float32 upload
      // so timestamps and close, large-valued coordinates retain their detail.
      points = layout.projected.map(({ p: pt }) => ({
        ...pt,
        x: normalizeOrbitValue(pt.x, packed.xMin, packed.xMax),
        y: normalizeOrbitValue(pt.y, packed.yMin, packed.yMax),
        z: normalizeOrbitValue(pt.z, packed.zMin, packed.zMax),
      }));
      bounds = { xMin: -1, xMax: 1, yMin: -1, yMax: 1, zMin: -1, zMax: 1 };
      crowd = {
        alpha: packed.sizeRange ? 1 : 0,
        size: points.length > 4000 ? 0.65 : points.length > 1500 ? 0.8 : 1,
      };
      const targets: HitTarget[] = layout.projected.map((pt) =>
        buildSceneHit(
          pt.sx,
          pt.sy,
          Math.max(6, radiusFromPointSize(pointSize, 3) * 2),
          pt.p.row ?? pt.p.trail,
          pt.p.y,
          sceneCols,
          [activeChart.xField, activeChart.yField, activeChart.zField, activeChart.colorField],
        ),
      );
      canvas2DHitRef.current = {
        kind: activeChart.kind,
        frameH: h,
        rows: sceneRows,
        columns: sceneCols,
        rowSourceIndices: chartSampleRows?.rowSourceIndices,
        pad: orbitPad,
        w,
        h: orbitHeight,
        xIdx: sceneCols.indexOf(activeChart.xField),
        yIdx: sceneCols.indexOf(activeChart.yField ?? ""),
        cIdx: sceneCols.indexOf(activeChart.colorField ?? ""),
        sizeIdx: sceneCols.indexOf(activeChart.sizeField ?? ""),
        targets,
      };
    } else if (activeChart.kind === "firefly") {
      const ffPad = scenePad();
      const ffHeight = sceneHeight();
      const lay = fireflyLayout(packed, w, ffHeight, ffPad, false, chartRenderOpts.axisFontSize);
      points = fireflyGlowPoints(packed);
      bounds = { xMin: lay.xs.min, xMax: lay.xs.max, yMin: lay.ys.min, yMax: lay.ys.max, zMin: 0, zMax: 1 };
      plotRect = { left: lay.left, top: lay.top, right: lay.right, bottom: lay.bottom };
      crowd = fireflyDensity(points.length, lay.right - lay.left, lay.bottom - lay.top);
      const ffCols = sampleRows.columns;
      const targets: HitTarget[] = points.map((pt) =>
        buildSceneHit(
          lay.sx(pt.x),
          lay.sy(pt.y),
          6,
          pt.row ?? pt.trail,
          pt.y,
          ffCols,
          [activeChart.xField, activeChart.yField, activeChart.colorField],
        ),
      );
      canvas2DHitRef.current = {
        kind: activeChart.kind,
        frameH: h,
        rows: sceneRows,
        columns: ffCols,
        rowSourceIndices: chartSampleRows?.rowSourceIndices,
        pad: ffPad,
        w,
        h: ffHeight,
        xIdx: ffCols.indexOf(activeChart.xField),
        yIdx: activeChart.yField ? ffCols.indexOf(activeChart.yField) : -1,
        cIdx: activeChart.colorField ? ffCols.indexOf(activeChart.colorField) : -1,
        sizeIdx: activeChart.sizeField ? ffCols.indexOf(activeChart.sizeField) : -1,
        targets,
      };
    }

    sceneRendererRef.current.uploadData(points, bounds, {
      plotRect,
      orbitFrame,
      pointSize:
        activeChart.kind === "scatter3d"
          ? radiusFromPointSize(pointSize, 3) * 2
          : activeChart.kind === "firefly"
            ? radiusFromPointSize(pointSize, 3) * 5.2 * crowd.size
            : pointSize * (activeChart.kind === "globe" ? 1.6 : 1),
      opacity,
      glowDensity: crowd.alpha,
      sizeScale: activeChart.kind === "scatter3d" ? crowd.size : chartVisualOverrides.sizeScale ?? 1,
      palette: activeChart.kind === "firefly" ? fireflyPalette(colors, themeUi.bg) : colors,
      clearColor: hexToRgb01(themeUi.bg),
      yaw: sceneOrbit.yaw,
      pitch: sceneOrbit.pitch,
      zoom: sceneOrbit.zoom,
      mode,
    });
    sceneRendererRef.current.setCamera(sceneOrbit.yaw, sceneOrbit.pitch, sceneOrbit.zoom);
    sceneRendererRef.current.render(w, h);
  } else {
    sceneRendererRef.current.uploadData(
      [],
      { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 },
      { clearColor: hexToRgb01(themeUi.bg) },
    );
    sceneRendererRef.current.render(
      (canvasRef.current?.width ?? 1) / stageDpr(),
      (canvasRef.current?.height ?? 1) / stageDpr(),
    );
  }

  setHitsVersion((v) => v + 1);
  notifyChartPainted();
}

/** Resolve legend entries (renderer-reported, symbol, or color fallback) and draw when visible. */
export function resolveAndDrawLegend(params: {
  ctx: CanvasRenderingContext2D;
  activeChart: ChartRecommendation;
  opts: ChartRenderOpts;
  ropts: ChartRenderOpts;
  rows: (string | number | boolean | null)[][];
  cols: string[];
  cIdx: number;
  groupedShapeField: string | null | undefined;
  paintsOwnBackground: boolean;
  useFacets: boolean;
  w: number;
  h: number;
  pad: number;
  fontFamily: string;
  visualOverrides: ChartPaintParams["chartVisualOverrides"];
}): ReturnType<typeof drawLegend> {
  const {
    ctx,
    activeChart,
    opts,
    ropts,
    rows,
    cols,
    cIdx,
    groupedShapeField,
    paintsOwnBackground,
    useFacets,
    w,
    h,
    pad,
    fontFamily,
    visualOverrides,
  } = params;
  const kind = activeChart.kind;
  let legendEntries = ropts.legend;
  const categoricalMap = isGeoMapKind(kind) && kind !== "geoHex";
  const symbolField = activeChart.emojiField ?? activeChart.shapeField;
  if (legendEntries == null && symbolField && (categoricalMap || kind === "scatter")) {
    const symbols = markSymbols(
      { ...opts, shapeField: groupedShapeField, emojiField: activeChart.emojiField, emojiMap: activeChart.emojiMap },
      cols,
      rows,
      rows.length,
    );
    const colorSeen = new Map<string, number>();
    if (cIdx >= 0) for (const r of rows) if (!colorSeen.has(String(r[cIdx]))) colorSeen.set(String(r[cIdx]), colorSeen.size);
    legendEntries = symbols.legend((r) =>
      opts.colors[(cIdx >= 0 ? (colorSeen.get(String(r[cIdx])) ?? 0) : 0) % opts.colors.length]!,
    );
  }
  if (legendEntries == null && cIdx >= 0 && (!paintsOwnBackground || categoricalMap) && !isOddChartKind(kind)) {
    const seen = categoryIndex(rows, cIdx);
    legendEntries = [...seen.entries()].map(([label, i]) => ({
      label,
      color: opts.colors[i % opts.colors.length]!,
    }));
  }
  const legendPos = opts.legendPosition ?? "auto";
  if (legendPos === "none" || !legendEntries || legendEntries.length <= 1) return null;

  const legendTitle =
    kind === "waterfall" || kind === "dumbbell"
      ? undefined
      : (activeChart.emojiField ?? activeChart.shapeField ?? activeChart.colorField ?? undefined);
  const plotRect =
    !useFacets && ropts.scales?.rect
      ? ropts.scales.rect
      : categoricalMap && legendPos === "auto"
        ? { left: 12, top: pad, right: w - 12, bottom: h - 12 }
        : pad;
  const avoid = activeChart.sizeField
    ? categoricalMap
      ? ["bottom-left"]
      : kind === "bubble"
        ? ["bottom-right"]
        : []
    : [];
  return drawLegend(
    ctx,
    legendEntries,
    legendPos,
    w,
    h,
    plotRect,
    fontFamily,
    opts.themeBg,
    opts.themeBorder,
    opts.themeText,
    legendTitle,
    avoid,
    {
      x: visualOverrides.legendOffsetX,
      y: visualOverrides.legendOffsetY,
      width: visualOverrides.legendWidth,
      height: visualOverrides.legendHeight,
    },
    opts.axisFontSize,
  );
}

/** Optional ghost row-count watermark anchored in a corner of the plot. */
export function drawGhostWatermark(
  ctx: CanvasRenderingContext2D,
  opts: ChartRenderOpts,
  totalRows: number,
  w: number,
  h: number,
  pad: number,
  fontFamily: string,
  fallbackTextColor: string,
): void {
  if (!opts.ghostEnabled || !Number.isFinite(totalRows) || totalRows <= 0 || w < 100 || h < 70) return;
  const weight = opts.ghostWeight === "whisper" ? 0.12 : opts.ghostWeight === "firm" ? 0.35 : 0.22;
  const place = opts.ghostPlace ?? "se";
  const gw = Math.min(160, w * 0.28);
  const gh = 48;
  const gx = place === "sw" || place === "nw" ? pad : w - pad - gw;
  const gy = place === "ne" || place === "nw" ? pad + 8 : h - pad - gh - 8;
  ctx.save();
  ctx.fillStyle = opts.themeText ?? fallbackTextColor;
  ctx.font = chartFont(28, fontFamily, 600);
  ctx.textAlign = place.endsWith("e") ? "right" : "left";
  const tx = place.endsWith("e") ? gx + gw : gx;
  const paintText = (text: string, y: number, alpha: number) => {
    if (opts.themeBg) {
      ctx.globalAlpha = alpha * 0.7;
      ctx.strokeStyle = opts.themeBg;
      ctx.lineWidth = 3;
      ctx.lineJoin = "round";
      ctx.strokeText(text, tx, y);
    }
    ctx.globalAlpha = alpha;
    ctx.fillText(text, tx, y);
  };
  paintText(String(totalRows), gy + 30, weight);
  ctx.font = chartFont(chartTypeRamp(opts.axisFontSize).mark, fontFamily);
  paintText("rows", gy + 44, weight * 0.8);
  ctx.restore();
}
