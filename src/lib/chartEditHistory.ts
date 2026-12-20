// Bounded chart-edit snapshots. Keep the portable spec and rendered options in sync.
import type { LoomState } from "./store/types";

export const CHART_EDIT_HISTORY_LIMIT = 50;
export type ChartEditSnapshot = Pick<
  LoomState,
  | "activeChart"
  | "chartVisualOverrides"
  | "barStackMode"
  | "connectScatterTrail"
  | "showMarginals"
  | "chartTitleOverrides"
  | "chartAnnotations"
  | "customRefLines"
  | "aiSuggestionReason"
  | "viewTimeField"
  | "viewTimeWindow"
  | "pinnedTooltips"
  | "focusedSeries"
  | "smartResults"
> & { label?: string };

export function chartEditSnapshot(s: LoomState, label?: string): ChartEditSnapshot {
  const snap = JSON.parse(
    JSON.stringify({
      activeChart: s.activeChart,
      chartVisualOverrides: s.chartVisualOverrides,
      barStackMode: s.barStackMode,
      connectScatterTrail: s.connectScatterTrail,
      showMarginals: s.showMarginals,
      chartTitleOverrides: s.chartTitleOverrides,
      chartAnnotations: s.chartAnnotations,
      customRefLines: s.customRefLines,
      aiSuggestionReason: s.aiSuggestionReason,
      viewTimeField: s.viewTimeField,
      viewTimeWindow: s.viewTimeWindow,
      pinnedTooltips: s.pinnedTooltips,
      focusedSeries: s.focusedSeries,
      smartResults: s.smartResults,
    }),
  ) as ChartEditSnapshot;
  if (label) snap.label = label;
  return snap;
}

export function restoreChartEdit(snap: ChartEditSnapshot): Partial<LoomState> {
  const { label: _label, ...state } = snap;
  void _label;
  return {
    ...state,
    vegaSpec: state.activeChart?.spec ?? null,
    chartEditGroup: null,
  };
}

export function chartHistoryCheckpoint(s: LoomState, label?: string): Partial<LoomState> {
  return {
    chartEditUndoStack: [chartEditSnapshot(s, label), ...s.chartEditUndoStack].slice(
      0,
      CHART_EDIT_HISTORY_LIMIT,
    ),
    chartEditRedoStack: [],
    chartEditGroup: null,
  };
}
