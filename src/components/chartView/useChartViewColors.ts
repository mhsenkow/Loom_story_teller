// Resolved palettes and color-channel status for the active chart (LOOM-141).
import { useMemo } from "react";
import type { ColumnInfo } from "@/lib/store";
import { chartCapabilities, encodingChannelLabels } from "@/lib/chartSupport";
import { describeChartColorStatus, discreteSeriesColors, resolveChartColors } from "@/lib/chartPalettes";
import type { ChartVisualOverrides } from "@/lib/chartVisualTypes";
import type { ChartRecommendation } from "@/lib/recommendations";
import { isNumericType } from "@/lib/canvasCharts/shared";

export type ChartColorFieldMeta = {
  colorField: string | null;
  colorFieldType: "quantitative" | "nominal" | null;
};

function resolveColorFieldMeta(
  activeChart: ChartRecommendation | null,
  columnStats: ColumnInfo[],
): ChartColorFieldMeta {
  const colorField =
    activeChart && chartCapabilities(activeChart.kind).colorChannel ? (activeChart.colorField ?? null) : null;
  const col = colorField ? columnStats.find((c) => c.name === colorField) : undefined;
  const colorFieldType = col ? (isNumericType(col.data_type) ? "quantitative" : "nominal") : null;
  return { colorField, colorFieldType };
}

export type UseChartViewColorsArgs = {
  activeChart: ChartRecommendation | null;
  columnStats: ColumnInfo[];
  chartVisualOverrides: ChartVisualOverrides;
  effectiveTheme: string | null | undefined;
  colorblindCharts: boolean;
};

export function useChartViewColors({
  activeChart,
  columnStats,
  chartVisualOverrides,
  effectiveTheme,
  colorblindCharts,
}: UseChartViewColorsArgs) {
  const { colorField: effectiveColorField, colorFieldType } = useMemo(
    () => resolveColorFieldMeta(activeChart, columnStats),
    [activeChart, columnStats],
  );

  const paletteArgs = useMemo(
    () => ({
      paletteId: chartVisualOverrides.colorPalette ?? "auto",
      customColors: chartVisualOverrides.customColors,
      theme: effectiveTheme,
      colorblind: !!colorblindCharts,
      chartKind: activeChart?.kind ?? null,
      colorFieldType,
      reverse:
        !!chartVisualOverrides.colorPaletteReverse !==
        !!activeChart?.channelInvert?.color,
      scaleKind: chartVisualOverrides.colorScaleKind ?? "auto",
    }),
    [
      chartVisualOverrides.colorPalette,
      chartVisualOverrides.customColors,
      chartVisualOverrides.colorPaletteReverse,
      chartVisualOverrides.colorScaleKind,
      effectiveTheme,
      colorblindCharts,
      activeChart?.kind,
      activeChart?.channelInvert?.color,
      colorFieldType,
    ],
  );

  const resolvedPalette = useMemo(() => resolveChartColors(paletteArgs), [paletteArgs]);

  const colors = useMemo(() => {
    return resolvedPalette.continuous
      ? discreteSeriesColors(resolvedPalette, Math.max(8, resolvedPalette.colors.length))
      : resolvedPalette.colors;
  }, [resolvedPalette]);

  const continuousStops = resolvedPalette.colors;

  const chartColorInfo = useMemo(() => {
    if (!activeChart) return null;
    return describeChartColorStatus({ ...activeChart, colorField: effectiveColorField }, {
      ...paletteArgs,
      colorFieldType,
      channelLabel: encodingChannelLabels(activeChart.kind).color,
    });
  }, [activeChart, effectiveColorField, paletteArgs, colorFieldType]);

  const opacity = chartVisualOverrides.opacity ?? 0.7;
  const pointSize = chartVisualOverrides.pointSize ?? 12;

  return { effectiveColorField, colors, continuousStops, chartColorInfo, opacity, pointSize };
}