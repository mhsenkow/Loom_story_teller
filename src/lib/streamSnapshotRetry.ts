// =================================================================
// streamSnapshotRetry — wait for live buffers to fill after streamStart
// =================================================================

import { streamSnapshot } from "./tauri";

type StreamSnap = Awaited<ReturnType<typeof streamSnapshot>>;

/** Fresh SSE buffers start empty — retry like WebSessionResume before giving up. */
export async function wikiStreamSnapshotWithRetry(
  rowCap = 500,
  opts?: { initialDelayMs?: number; retryDelayMs?: number; maxExtraRetries?: number },
): Promise<StreamSnap> {
  const initialDelayMs = opts?.initialDelayMs ?? 800;
  const retryDelayMs = opts?.retryDelayMs ?? 800;
  const maxExtraRetries = opts?.maxExtraRetries ?? 6;
  let snap = await new Promise<StreamSnap>((r) => setTimeout(() => r(streamSnapshot(rowCap)), initialDelayMs));
  for (let i = 0; i < maxExtraRetries && !snap.sample.rows.length; i++) {
    await new Promise((r) => setTimeout(r, retryDelayMs));
    snap = await streamSnapshot(rowCap);
  }
  return snap;
}