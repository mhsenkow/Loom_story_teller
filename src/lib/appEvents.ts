// =================================================================
// Loom — Lightweight window event helpers (split from changelog.ts
// so callers don't pull the 2,000+ line CHANGELOG into initial JS)
// =================================================================

export type HelpRequestDetail = {
  tab?: "shortcuts" | "feedback";
  feedbackTitle?: string;
  feedbackBody?: string;
};

/** Keep in sync with `CHANGELOG[0]` in `changelog.ts` (enforced by `changelog.test.ts`). */
export const LATEST_RELEASE_ID = "2026-12-22-sharing";
export const LATEST_RELEASE_DATE = "2026-12-22";
export const WHATS_NEW_SEEN_KEY = "loom-whats-new-seen";

/** Ask the What's new modal to open (from Settings, Help, the sidebar…). */
export function requestWhatsNew(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event("loom-whats-new"));
}

/** Ask the Help / shortcuts dialog to open (phones hide the TopBar ? button). */
export function requestHelp(detail?: HelpRequestDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<HelpRequestDetail>("loom-help", { detail }));
}
