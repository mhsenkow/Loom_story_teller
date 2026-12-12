// =================================================================
// Loom — Global State (Zustand)
// =================================================================
// Public re-export surface (LOOM-552). Implementation: store/index.ts;
// types in store/types.ts; actions in store/*Slice.ts; defaults in store/helpers.ts.
// =================================================================

export { useLoomStore } from "./store/index";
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
} from "./store/types";
