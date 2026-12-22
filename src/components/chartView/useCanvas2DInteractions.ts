// Canvas 2D mark hover, keyboard focus, pins, and tooltip picking (LOOM-141).
import { usesScatterNavigation } from "@/lib/chartInteractionSurface";
import { useCallback, useEffect, useMemo, type MutableRefObject, type RefObject } from "react";
import type React from "react";
import { stageDpr } from "./constants";
import { chartFontStack } from "@/lib/fontCatalog";
import { keyboardNavigableHits, nextMarkIndex } from "@/lib/chartMarkKeyboard";
import { isEntityRowMatch, resolveDiscoverEntityHover, type DiscoverEntityHoverState } from "@/lib/discoverEntityHover";
import {
  calloutLines,
  drawMarkFocus,
  drawPinnedCallout,
  findHitForMark,
  markFocusStyle,
  markRefForHit,
  markRefForRow,
  sameMark,
  type CalloutBox,
  type MarkRef,
} from "@/lib/markFocus";
import { scaleY, type YScaleKind } from "@/lib/dsTransforms";
import { scatterYDomain } from "@/lib/canvasCharts/shared";
import {
  allowedRowIndices,
  canvasHitReadout,
  type Canvas2DHitContext,
  type HitTarget,
  mergeChartTooltip,
  pickCanvasTooltipRowIndex,
  pickHitTarget,
  resolveTooltipFieldNames,
} from "@/lib/chartTooltip";
import {
  chromeSectionFor,
  pickChartChromeRegion,
  type ChartChromeFocus,
  type ChartChromeSection,
  type ChartChromeTarget,
} from "@/lib/chartChromeLink";
import { pickLegendSwatch } from "@/lib/chartLegend";
import { cubeCellTooltip, dataCubeChartView, pickDataCubeCell, type DataCube, type DataCubeRenderOpts } from "@/lib/dataCube";
import type { CubeHoverCell } from "@/components/DataCubePivot";
import { useLoomStore, type PanelTab } from "@/lib/store";
import type { ChartRenderOpts } from "@/lib/chartRenderTypes";
import type { ChartRecommendation } from "@/lib/recommendations";

export type ChartTooltipState = {
  clientX: number;
  clientY: number;
  rowIndex: number;
  row: (string | number | boolean | null)[];
  columns: string[];
} | null;

export type UseCanvas2DInteractionsArgs = {
  activeChart: ChartRecommendation | null;
  markIdentity: string[];
  pointSize: number;
  tooltipPresentation: string;
  stickyTooltip: boolean;
  canvasSized: boolean;
  pinnedTooltips: {
    chartId: string;
    ref: MarkRef;
    rowIndex: number;
    row: (string | number | boolean | null)[];
    columns: string[];
    caption?: string;
  }[];
  togglePinnedTooltip: (args: {
    chartId: string;
    ref: MarkRef;
    rowIndex: number;
    row: (string | number | boolean | null)[];
    columns: string[];
  }) => void;
  hoverMark: HitTarget | null;
  setHoverMark: React.Dispatch<React.SetStateAction<HitTarget | null>>;
  setChartTooltip: React.Dispatch<React.SetStateAction<ChartTooltipState>>;
  setScatterTooltip?: React.Dispatch<React.SetStateAction<ChartTooltipState>>;
  setHoveredRowIndex: (index: number | null) => void;
  setCubeHover: React.Dispatch<React.SetStateAction<CubeHoverCell | null>>;
  setChartChromeFocus: (focus: ChartChromeFocus | null) => void;
  setPanelOpen: (open: boolean) => void;
  setPanelTab: (tab: PanelTab) => void;
  setChartPanelSection: (section: ChartChromeSection) => void;
  chromeHover: ChartChromeTarget | null;
  setChromeHover: React.Dispatch<React.SetStateAction<ChartChromeTarget | null>>;
  chartChromeFocus: { target?: ChartChromeTarget } | null;
  keyboardMarkIndex: number;
  setKeyboardMarkIndex: React.Dispatch<React.SetStateAction<number>>;
  chartTooltip: ChartTooltipState;
  setMarkAnnouncement: React.Dispatch<React.SetStateAction<string>>;
  announceKeyStepRef: MutableRefObject<boolean>;
  hitsVersion: number;
  refreshKey: number;
  containerSize: { w: number; h: number };
  themeUi: { accent: string; bg: string; text: string; label: string; border: string };
  chartFontFamily: string;
  chartRenderOpts: ChartRenderOpts;
  containerRef: RefObject<HTMLDivElement | null>;
  canvas2DHitRef: MutableRefObject<Canvas2DHitContext | null>;
  scatterDataRef: MutableRefObject<{
    rowIndices: number[];
    xMin: number;
    xMax: number;
    yMin: number;
    yMax: number;
    pad: number;
    w: number;
    h: number;
    points: { x: number; y: number }[];
    yScale?: YScaleKind;
    plot?: { left: number; top: number; right: number; bottom: number };
  } | null>;
  sampleRowsRef: MutableRefObject<{ rows: (string | number | boolean | null)[][]; columns: string[] } | null | undefined>;
  focusLayerRef: RefObject<HTMLCanvasElement | null>;
  pinnedBoxesRef: MutableRefObject<CalloutBox[]>;
  cubeFrameRef: MutableRefObject<{
    cube: DataCube;
    opts: DataCubeRenderOpts;
    w: number;
    h: number;
  } | null>;
  sceneOrbitDragRef: MutableRefObject<{ x: number; y: number; yaw: number; pitch: number } | null>;
};

export function stepMarkIndex(current: number, len: number, key: string): number {
  if (len <= 0) return -1;
  if (key === "ArrowRight" || key === "ArrowDown") return nextMarkIndex(current, len, 1);
  if (key === "ArrowLeft" || key === "ArrowUp") return nextMarkIndex(current, len, -1);
  if (key === "Home") return 0;
  if (key === "End") return len - 1;
  return -1;
}

/** Partition hits into entity-matching peers and non-matching marks for hover emphasis. */
export function partitionEntityHoverTargets(
  targets: HitTarget[],
  rows: readonly (readonly unknown[])[],
  entityHover: DiscoverEntityHoverState | null,
  maxTargets = 800,
): { matching: HitTarget[]; dimmed: HitTarget[] } {
  if (!entityHover || targets.length === 0 || targets.length > maxTargets || entityHover.matchCount >= entityHover.totalCount) {
    return { matching: [], dimmed: [] };
  }
  const matching: HitTarget[] = [];
  const dimmed: HitTarget[] = [];
  for (const t of targets) {
    const ri = t.rowIndex;
    const row = ri != null && ri >= 0 && ri < rows.length ? rows[ri] : null;
    if (row && isEntityRowMatch(entityHover.fieldIdx, entityHover.value, row)) matching.push(t);
    else if (row) dimmed.push(t);
  }
  return { matching, dimmed };
}

function dimHitGeometry(ctx: CanvasRenderingContext2D, hit: HitTarget, bg: string): void {
  ctx.save();
  ctx.fillStyle = bg;
  ctx.globalAlpha = 0.44;
  if (hit.shape === "circle") {
    ctx.beginPath();
    ctx.arc(hit.cx, hit.cy, Math.max(4, hit.r) + 1.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (hit.shape === "arc") {
    ctx.beginPath();
    ctx.arc(hit.cx, hit.cy, hit.r1 + 0.5, hit.a0, hit.a1);
    if (hit.r0 > 0) ctx.arc(hit.cx, hit.cy, Math.max(0, hit.r0 - 0.5), hit.a1, hit.a0, true);
    else ctx.lineTo(hit.cx, hit.cy);
    ctx.closePath();
    ctx.fill();
  } else {
    const m = hit.mark ?? hit;
    ctx.fillRect(m.x, m.y, m.w, m.h);
  }
  ctx.restore();
}

export function buildScatterHitForRow(
  data: UseCanvas2DInteractionsArgs["scatterDataRef"]["current"],
  rowIndex: number,
  pointSize: number,
): HitTarget | null {
  if (!data) return null;
  const i = data.rowIndices.indexOf(rowIndex);
  if (i < 0) return null;
  const { xMin, xMax, yMin, yMax, pad, w, h, points, yScale: ySk, plot } = data;
  const yKind = (ySk ?? "linear") as YScaleKind;
  const yd = scatterYDomain(yMin, yMax, yKind);
  const chartW = plot ? plot.right - plot.left : w - 2 * pad;
  const chartH = plot ? plot.bottom - plot.top : h - 2 * pad;
  const p = points[i]!;
  return {
    shape: "circle",
    cx: (plot?.left ?? pad) + ((p.x - xMin) / (xMax - xMin || 1)) * chartW,
    cy: (plot?.top ?? pad) + (1 - scaleY(p.y, yd.min, yd.max, yKind)) * chartH,
    r: Math.max(4, pointSize / 2 + 1),
    match: [],
    rowIndex,
  };
}

export function useCanvas2DInteractions(args: UseCanvas2DInteractionsArgs) {
  const {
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
  } = args;

  const resolveMarkHit = useCallback(
    (ref: MarkRef): HitTarget | null => {
      if (!activeChart) return null;
      if (usesScatterNavigation(activeChart)) {
        const data = scatterDataRef.current;
        const st = useLoomStore.getState().sampleRows;
        if (!data || !st) return null;
        for (const ri of data.rowIndices) {
          if (sameMark(markRefForRow(ri, st.columns, st.rows, markIdentity), ref))
            return buildScatterHitForRow(data, ri, pointSize);
        }
        return null;
      }
      const sr = canvas2DHitRef.current;
      const targets = sr?.targets;
      return sr && targets?.length ? findHitForMark(targets, ref, sr.columns, sr.rows, markIdentity) : null;
    },
    [activeChart, markIdentity, pointSize, scatterDataRef, canvas2DHitRef],
  );

  const pinMark = useCallback(
    (hit: HitTarget | null, tip: ChartTooltipState) => {
      if (!hit || !tip || !activeChart) return;
      let ref: MarkRef | null = null;
      if (usesScatterNavigation(activeChart)) {
        const st = useLoomStore.getState().sampleRows;
        if (st) ref = markRefForRow(tip.rowIndex, st.columns, st.rows, markIdentity);
      } else {
        const sr = canvas2DHitRef.current;
        if (sr) ref = markRefForHit(hit, sr.columns, sr.rows, markIdentity);
      }
      if (!ref) return;
      togglePinnedTooltip({ chartId: activeChart.id, ref, rowIndex: tip.rowIndex, row: tip.row, columns: tip.columns });
    },
    [activeChart, markIdentity, togglePinnedTooltip, canvas2DHitRef],
  );

  const hoverRef = useMemo(() => {
    if (!hoverMark || !activeChart) return null;
    if (usesScatterNavigation(activeChart)) {
      const st = useLoomStore.getState().sampleRows;
      return st && hoverMark.rowIndex != null
        ? markRefForRow(hoverMark.rowIndex, st.columns, st.rows, markIdentity)
        : null;
    }
    const sr = canvas2DHitRef.current;
    return sr ? markRefForHit(hoverMark, sr.columns, sr.rows, markIdentity) : null;
  }, [hoverMark, activeChart, markIdentity, canvas2DHitRef]);

  const resolvedPins = useMemo(
    () =>
      activeChart
        ? pinnedTooltips.filter((t) => t.chartId === activeChart.id).map((p) => ({ p, hit: resolveMarkHit(p.ref) }))
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hitsVersion/refreshKey/size signal repaints of the ref-held hits
    [activeChart, pinnedTooltips, hitsVersion, refreshKey, containerSize.w, containerSize.h, resolveMarkHit],
  );

  const handleCanvas2DPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, intent: "move" | "down" = "move") => {
      const hit = canvas2DHitRef.current;
      const ac = activeChart;
      const sr = sampleRowsRef.current;
      if (ac?.kind === "dataCube") {
        const frame = cubeFrameRef.current;
        const el = containerRef.current;
        if (!frame || !el || sceneOrbitDragRef.current) {
          setChartTooltip(null);
          setHoverMark(null);
          setCubeHover(null);
          return;
        }
        const rect = el.getBoundingClientRect();
        const px = ((e.clientX - rect.left) / rect.width) * frame.w;
        const py = ((e.clientY - rect.top) / rect.height) * frame.h;
        const cell = pickDataCubeCell(frame.cube, dataCubeChartView(frame.cube, frame.w, frame.h, frame.opts), px, py, frame.opts);
        if (!cell) {
          setChartTooltip(null);
          setHoverMark(null);
          setCubeHover(null);
          setHoveredRowIndex(null);
          return;
        }
        const tip = cubeCellTooltip(frame.cube, cell);
        const srCube = sampleRowsRef.current;
        const rawCube = srCube?.rows[cell.rowIndex] ?? null;
        const fields = resolveTooltipFieldNames(ac, srCube?.columns ?? []);
        const merged = mergeChartTooltip(tip, srCube?.columns ?? [], rawCube, fields);
        setChartTooltip({
          clientX: e.clientX,
          clientY: e.clientY,
          rowIndex: cell.rowIndex,
          row: merged.row,
          columns: merged.columns,
        });
        setCubeHover((prev) =>
          prev && prev.xi === cell.xi && prev.yi === cell.yi && prev.zi === cell.zi ? prev : { xi: cell.xi, yi: cell.yi, zi: cell.zi },
        );
        return;
      }
      if (!hit || !containerRef.current || !ac || !sr?.rows.length) return;
      const rect = containerRef.current.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      const relY = e.clientY - rect.top;
      const scaleX = hit.w / rect.width;
      const scaleYFactor = (hit.frameH ?? hit.h) / rect.height;
      const chartX = relX * scaleX;
      const chartY = relY * scaleYFactor;
      const { pad, w, h } = hit;

      if (tooltipPresentation === "off") {
        setChartTooltip(null);
        setHoverMark(null);
        setHoveredRowIndex(null);
        return;
      }

      if (chartX < 0 || chartX > w || chartY < 0 || chartY > h) {
        if (!stickyTooltip) {
          setChartTooltip(null);
          setHoverMark(null);
          setHoveredRowIndex(null);
        }
        return;
      }
      const link = useLoomStore.getState().tooltipLink;
      const target = hit.targets?.length ? pickHitTarget(hit.targets, chartX, chartY) : null;
      if (!target) {
        const chrome = pickChartChromeRegion(chartX, chartY, w, h, pad, hit.chromeLayout);
        if (chrome) {
          setChromeHover((prev) => (prev === chrome ? prev : chrome));
          if (intent === "down") {
            if (chrome === "legend") {
              const series = pickLegendSwatch(chartX, chartY, hit.chromeLayout?.legendSwatches);
              if (series) {
                const st = useLoomStore.getState();
                st.setFocusedSeries(st.focusedSeries === series ? null : series);
                return;
              }
            }
            const section = chromeSectionFor(chrome);
            setChartChromeFocus({ section, target: chrome, source: "chart" });
            setPanelOpen(true);
            setPanelTab("chart");
            setChartPanelSection(section);
          }
          if (!stickyTooltip) {
            setChartTooltip(null);
            setHoverMark(null);
            setHoveredRowIndex(null);
          }
          return;
        }
      }
      if (chromeHover) setChromeHover(null);
      const rawSample = useLoomStore.getState().sampleRows;
      if (target && rawSample) {
        if (intent === "down" && e.shiftKey && target.match?.length) {
          const [ci, val] = target.match[0]!;
          const col = hit.columns[ci] ?? rawSample.columns[ci];
          if (col) {
            const st = useLoomStore.getState();
            st.setTableColumnFilters({ ...st.tableColumnFilters, [col]: val });
            st.setToast(`Filtered by ${col} = ${val}`);
            return;
          }
        }
        const readout = canvasHitReadout(hit, target, rawSample, ac, link);
        setChartTooltip(readout ? { clientX: e.clientX, clientY: e.clientY, ...readout } : null);
        setHoverMark(readout ? target : null);
        setHoveredRowIndex(readout && readout.rowIndex >= 0 ? readout.rowIndex : null);
        return;
      }
      const rowIdx = hit.targets?.length ? null : pickCanvasTooltipRowIndex(hit, chartX, chartY, allowedRowIndices(hit.rows, hit.columns, link));
      if (rowIdx == null) {
        setChartTooltip(null);
        setHoverMark(null);
        setHoveredRowIndex(null);
        return;
      }
      if (rowIdx === -1 && target?.summary) {
        setChartTooltip({
          clientX: e.clientX,
          clientY: e.clientY,
          rowIndex: -1,
          row: target.summary.row,
          columns: target.summary.columns,
        });
        setHoverMark((prev) => (prev === target ? prev : target));
        setHoveredRowIndex(null);
        return;
      }
      const rawRow = sr.rows[rowIdx]!;
      const fields = resolveTooltipFieldNames(ac, sr.columns);
      const proj = mergeChartTooltip(target?.summary ?? null, sr.columns, rawRow, fields);
      setChartTooltip({
        clientX: e.clientX,
        clientY: e.clientY,
        rowIndex: rowIdx,
        row: proj.row,
        columns: proj.columns,
      });
      setHoverMark((prev) => (prev === target ? prev : target));
      setHoveredRowIndex(rowIdx);
    },
    [
      activeChart,
      setHoveredRowIndex,
      setChartChromeFocus,
      setPanelOpen,
      setPanelTab,
      setChartPanelSection,
      stickyTooltip,
      tooltipPresentation,
      chromeHover,
      setChartTooltip,
      setHoverMark,
      setCubeHover,
      setChromeHover,
      canvas2DHitRef,
      containerRef,
      cubeFrameRef,
      sceneOrbitDragRef,
      sampleRowsRef,
    ],
  );

  useEffect(() => {
    setHoverMark(null);
    setKeyboardMarkIndex(-1);
    setScatterTooltip?.(null);
    setChartTooltip(null);
    setHoveredRowIndex(null);
  }, [activeChart, setHoveredRowIndex, setHoverMark, setKeyboardMarkIndex, setChartTooltip, setScatterTooltip]);

  useEffect(() => {
    const layer = focusLayerRef.current;
    if (!layer) return;
    const ctx = layer.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, layer.width, layer.height);
    if (!activeChart || !canvasSized || !layer.width) return;
    const dpr = stageDpr();
    const frame = { w: layer.width / dpr, h: layer.height / dpr };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const ink = { accent: themeUi.accent, bg: themeUi.bg, text: themeUi.text, muted: themeUi.label, border: themeUi.border };
    const resolved = resolvedPins;
    const sr = canvas2DHitRef.current;
    const rawSample = sampleRowsRef.current;
    const hoveredIdx = hoverMark?.rowIndex ?? chartTooltip?.rowIndex ?? null;
    const entityRows = sr?.rows ?? rawSample?.rows;
    const entityCols = sr?.columns ?? rawSample?.columns;
    const entityHover =
      entityRows && entityCols && hoveredIdx != null
        ? resolveDiscoverEntityHover(activeChart, entityCols, entityRows, hoveredIdx)
        : null;
    if (entityHover && entityRows) {
      const entityTargets =
        sr?.targets?.length
          ? sr.targets
          : usesScatterNavigation(activeChart) && scatterDataRef.current && scatterDataRef.current.rowIndices.length <= 800
            ? scatterDataRef.current.rowIndices
                .map((ri) => buildScatterHitForRow(scatterDataRef.current, ri, pointSize))
                .filter((h): h is HitTarget => h != null)
            : [];
      const { matching, dimmed } = partitionEntityHoverTargets(entityTargets, entityRows, entityHover);
      for (const hit of dimmed) dimHitGeometry(ctx, hit, ink.bg);
      for (const hit of matching) {
        if (hit === hoverMark || (hoverMark && hit.rowIndex != null && hit.rowIndex === hoverMark.rowIndex)) continue;
        if (resolved.some((r) => r.hit === hit)) continue;
        drawMarkFocus(ctx, hit, markFocusStyle(activeChart.kind, hit), ink, 0.55);
      }
    }
    for (const { hit } of resolved) if (hit) drawMarkFocus(ctx, hit, markFocusStyle(activeChart.kind, hit), ink, 1);
    if (
      hoverMark &&
      !resolved.some(
        (r) => r.hit === hoverMark || (r.hit && r.hit.rowIndex != null && r.hit.rowIndex === hoverMark.rowIndex && r.hit.shape === hoverMark.shape),
      )
    ) {
      drawMarkFocus(ctx, hoverMark, markFocusStyle(activeChart.kind, hoverMark), ink, keyboardMarkIndex >= 0 ? 1 : 0.7);
    }
    const taken: CalloutBox[] = [];
    resolved.forEach(({ p, hit }, i) => {
      if (!hit) return;
      const body = calloutLines(p.columns, p.row);
      const lines = p.caption?.trim() ? ([["Note", p.caption.trim()]] as [string, string][]).concat(body).slice(0, 6) : body;
      const box = drawPinnedCallout(ctx, hit, lines, frame, ink, {
        fontFamily: chartFontStack(chartFontFamily),
        fontSize: chartRenderOpts.axisFontSize ?? 12,
        badge: resolved.length > 1 ? String(i + 1) : undefined,
        taken,
      });
      if (box) taken.push(box);
    });
    pinnedBoxesRef.current = taken;
  }, [
    activeChart,
    canvasSized,
    pinnedTooltips,
    hoverMark,
    keyboardMarkIndex,
    hitsVersion,
    refreshKey,
    containerSize.w,
    containerSize.h,
    themeUi,
    chartFontFamily,
    chartRenderOpts.axisFontSize,
    chartTooltip?.rowIndex,
    pointSize,
    scatterDataRef,
    sampleRowsRef,
    canvas2DHitRef,
    resolvedPins,
    focusLayerRef,
    pinnedBoxesRef,
  ]);

  const scatterKeyboardHits = useCallback((): { hits: HitTarget[]; frameW: number; frameH: number } | null => {
    const data = scatterDataRef.current;
    if (!usesScatterNavigation(activeChart) || !data?.rowIndices.length) return null;
    const built: HitTarget[] = [];
    for (const ri of data.rowIndices) {
      const hit = buildScatterHitForRow(data, ri, pointSize);
      if (hit) built.push(hit);
    }
    const hits = keyboardNavigableHits(built);
    if (!hits.length) return null;
    return { hits, frameW: data.w, frameH: data.h };
  }, [activeChart, pointSize, scatterDataRef]);

  const handleMarkKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el) return;
    const canvasHits = keyboardNavigableHits(canvas2DHitRef.current?.targets);
    const frame = canvas2DHitRef.current;
    const scatterFrame = !canvasHits.length ? scatterKeyboardHits() : null;
    const hits = canvasHits.length ? canvasHits : (scatterFrame?.hits ?? []);
    const frameW = canvasHits.length && frame ? frame.w : (scatterFrame?.frameW ?? 0);
    const frameH =
      canvasHits.length && frame ? (frame.frameH ?? frame.h) : (scatterFrame?.frameH ?? 0);
    if (!hits.length || !frameW || !frameH) return;
    const focusAt = (i: number) => {
      announceKeyStepRef.current = true;
      setKeyboardMarkIndex(i);
      const t = hits[i]!;
      const rect = el.getBoundingClientRect();
      const a =
        t.shape === "rect"
          ? { x: t.x + t.w / 2, y: t.y + t.h / 2 }
          : t.shape === "circle"
            ? { x: t.cx, y: t.cy }
            : {
                x: t.cx + Math.cos((t.a0 + t.a1) / 2) * ((t.r0 + t.r1) / 2),
                y: t.cy + Math.sin((t.a0 + t.a1) / 2) * ((t.r0 + t.r1) / 2),
              };
      handleCanvas2DPointerMove(
        {
          clientX: rect.left + (a.x / frameW) * rect.width,
          clientY: rect.top + (a.y / frameH) * rect.height,
        } as React.PointerEvent<HTMLDivElement>,
        "move",
      );
    };
    const stepped = stepMarkIndex(keyboardMarkIndex, hits.length, e.key);
    if (stepped >= 0) {
      e.preventDefault();
      focusAt(stepped);
    } else if ((e.key === "Enter" || e.key === " ") && (keyboardMarkIndex >= 0 || hoverMark) && chartTooltip) {
      e.preventDefault();
      const wasPinned = !!hoverRef && pinnedTooltips.some((t) => t.chartId === activeChart?.id && sameMark(t.ref, hoverRef));
      pinMark(hoverMark, chartTooltip);
      setMarkAnnouncement(wasPinned ? "Mark unpinned" : "Mark pinned");
    } else if (e.key === "Escape" && (keyboardMarkIndex >= 0 || hoverMark || chartTooltip)) {
      e.preventDefault();
      e.stopPropagation();
      setMarkAnnouncement("Mark selection cleared");
      setKeyboardMarkIndex(-1);
      setHoverMark(null);
      setChartTooltip(null);
      setHoveredRowIndex(null);
    }
  };

  useEffect(() => {
    if (!announceKeyStepRef.current) return;
    announceKeyStepRef.current = false;
    if (keyboardMarkIndex < 0 || !chartTooltip) return;
    const canvasN = keyboardNavigableHits(canvas2DHitRef.current?.targets).length;
    const n = canvasN || (scatterKeyboardHits()?.hits.length ?? 0);
    const details = chartTooltip.columns.map((c, j) => `${c} ${chartTooltip.row[j] ?? ""}`).join(", ");
    setMarkAnnouncement(`Selected mark ${keyboardMarkIndex + 1} of ${n}. ${details}`);
  }, [keyboardMarkIndex, chartTooltip, announceKeyStepRef, canvas2DHitRef, scatterKeyboardHits, setMarkAnnouncement]);

  const handleCanvas2DPointerLeave = useCallback(() => {
    if (!stickyTooltip) {
      setChartTooltip(null);
      setHoverMark(null);
      setCubeHover(null);
      setHoveredRowIndex(null);
    }
    setChromeHover(null);
  }, [setHoveredRowIndex, stickyTooltip, setChartTooltip, setHoverMark, setCubeHover, setChromeHover]);

  return {
    pinMark,
    hoverRef,
    handleCanvas2DPointerMove,
    handleCanvas2DPointerLeave,
    handleMarkKeyDown,
  };
}
