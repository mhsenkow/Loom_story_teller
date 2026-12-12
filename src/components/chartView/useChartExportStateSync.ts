// Keeps exportStateRef in sync for PNG/SVG export handlers (LOOM-141).
import { useRef, type MutableRefObject } from "react";
import type { ChartExportState } from "./useChartExport";
import type { ChartVisualOverrides } from "@/lib/chartVisualTypes";
import type { ChartRecommendation } from "@/lib/recommendations";
import type { QueryResult } from "@/lib/store";

export type ChartExportStateSyncArgs = {
  activeChart: ChartRecommendation | null;
  gpuReady: boolean;
  vegaSpec: object | null;
  chartSampleRows: QueryResult | null | undefined;
  hasChartAnomalies: boolean;
  chartVisualOverrides: ChartVisualOverrides;
  chartFootnoteText: string | null;
  sceneOrbit: { yaw: number; pitch: number; zoom: number };
  continuousStops: string[];
  colors: string[];
  opacity: number;
  pointSize: number;
};

function snapshotExportState(args: ChartExportStateSyncArgs): ChartExportState {
  return {
    activeChart: args.activeChart,
    gpuReady: args.gpuReady,
    vegaSpec: args.vegaSpec,
    sampleRows: args.chartSampleRows,
    hasChartAnomalies: args.hasChartAnomalies,
    chartVisualOverrides: args.chartVisualOverrides,
    chartFootnoteText: args.chartFootnoteText,
    sceneOrbit: args.sceneOrbit,
    continuousStops: args.continuousStops,
    colors: args.colors,
    opacity: args.opacity,
    pointSize: args.pointSize,
  };
}

export function useChartExportStateSync(args: ChartExportStateSyncArgs): MutableRefObject<ChartExportState> {
  const exportStateRef = useRef<ChartExportState>(snapshotExportState(args));
  exportStateRef.current = snapshotExportState(args);
  return exportStateRef;
}