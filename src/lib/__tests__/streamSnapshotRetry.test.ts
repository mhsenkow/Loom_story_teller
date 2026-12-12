import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../tauri", () => ({
  streamSnapshot: vi.fn(),
}));

import { streamSnapshot } from "../tauri";
import { wikiStreamSnapshotWithRetry } from "../streamSnapshotRetry";

const emptySnap = {
  stats: [],
  sample: { columns: [], types: [], rows: [], total_rows: 0 },
};

const filledSnap = {
  stats: [],
  sample: { columns: ["t"], types: ["VARCHAR"], rows: [["x"]], total_rows: 1 },
};

describe("wikiStreamSnapshotWithRetry", () => {
  beforeEach(() => {
    vi.mocked(streamSnapshot).mockReset();
    vi.useFakeTimers();
  });

  it("retries until rows appear", async () => {
    vi.mocked(streamSnapshot)
      .mockResolvedValueOnce(emptySnap)
      .mockResolvedValueOnce(emptySnap)
      .mockResolvedValueOnce(filledSnap);
    const p = wikiStreamSnapshotWithRetry(500, { initialDelayMs: 10, retryDelayMs: 10, maxExtraRetries: 3 });
    await vi.runAllTimersAsync();
    const snap = await p;
    expect(snap.sample.rows).toHaveLength(1);
    expect(streamSnapshot).toHaveBeenCalledTimes(3);
  });
});