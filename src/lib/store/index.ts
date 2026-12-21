// =================================================================
// Loom — Global State (Zustand) — slice composition (LOOM-552)
// =================================================================

import { create } from "zustand";
import type { LoomState } from "./types";
import { initialState } from "./helpers";
import { createCoreSlice } from "./coreSlice";
import { createDataLibrarySlice } from "./dataLibrarySlice";
import { createChartSlice, resetTransientChartState } from "./chartSlice";
import { createQuerySlice } from "./querySlice";
import { createTableSlice } from "./tableSlice";
import { createDashboardSlice } from "./dashboardSlice";
import { createUiSlice } from "./uiSlice";
import { createPointerViewsSlice } from "./pointerViewsSlice";
import { createMonitorSlice } from "./monitorSlice";
import { createSocialSlice, resetTransientSocialState } from "./socialSlice";

export { resetTransientChartState, resetTransientSocialState };

export const useLoomStore = create<LoomState>()((set, get, store) => ({
  ...initialState,
  ...createCoreSlice(set, get, initialState),
  ...createDataLibrarySlice(set),
  ...createChartSlice(set, get, store),
  ...createQuerySlice(set),
  ...createTableSlice(set),
  ...createDashboardSlice(set),
  ...createPointerViewsSlice(set),
  ...createUiSlice(set, get, initialState),
  ...createMonitorSlice(set, get, store),
  ...createSocialSlice(set, get, store),
}));

export type {
  SmartResults,
  FileEntry,
  ViewMode,
  PanelTab,
  ChartViewItem,
  TableViewItem,
  QueryViewItem,
  DashboardSlot,
  DashboardRefreshInterval,
  DashboardLayoutTemplate,
  DashboardItem,
  PromptDialogConfig,
  AppTheme,
  FontScale,
  UiChrome,
  AppFontId,
  FacesSource,
  AppSettings,
  LoomState,
  ChartAspectId,
  ChartDeviceId,
  ChartVisualOverrides,
  ColumnInfo,
  QueryResult,
} from "./types";
