// Export burn-in (footer attribution) options. Kept tiny and separate from
// socialExport so the store can import the defaults without the share code.

export interface ExportBurnInOptions {
  /** Title is already drawn on-canvas; keep for caption / footer parity */
  includeTitle: boolean;
  includeSubtitle: boolean;
  includeSource: boolean;
  includeTimestamp: boolean;
  includeHandle: boolean;
  handleText: string;
  includeLoomMark: boolean;
}

export const DEFAULT_BURN_IN: ExportBurnInOptions = {
  includeTitle: true,
  includeSubtitle: true,
  includeSource: true,
  includeTimestamp: false,
  includeHandle: false,
  handleText: "",
  includeLoomMark: true,
};
