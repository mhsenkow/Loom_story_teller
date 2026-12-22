// A shared link must land on the chart, not under the changelog modal —
// and the release stays unseen for the recipient's next ordinary visit.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { LATEST_RELEASE_ID, WHATS_NEW_SEEN_KEY } from "@/lib/appEvents";

vi.mock("@/lib/persist", async (original) => ({
  ...(await original<typeof import("@/lib/persist")>()),
  getLastSession: () => null,
}));

const OLD_RELEASE = "2020-01-01-old";

async function mountWithHash(hash: string, search = "") {
  window.history.replaceState(null, "", `/${search}${hash}`);
  // HAD_HISTORY_AT_LOAD is read at module load — import after storage is set.
  vi.resetModules();
  const { WhatsNew } = await import("../WhatsNew");
  const { useLoomStore } = await import("@/lib/store");
  useLoomStore.setState({ whatsNewOpen: false });
  await act(async () => {
    render(<WhatsNew />);
  });
  return useLoomStore;
}

describe("WhatsNew on a shared-link landing", () => {
  beforeEach(() => {
    localStorage.clear();
    // A returning visitor who last saw an older release.
    localStorage.setItem(WHATS_NEW_SEEN_KEY, OLD_RELEASE);
    localStorage.setItem("loom-recent-files", "[]");
  });
  afterEach(() => {
    cleanup();
    window.history.replaceState(null, "", "/");
  });

  it.each([
    ["#chart=eyJ2IjoxfQ"],
    ["#story=abcdef0123456789"],
    ["#dive=eyJ2IjoxfQ"],
  ])("%s → no dialog, release still unseen", async (hash) => {
    const store = await mountWithHash(hash);
    expect(store.getState().whatsNewOpen).toBe(false);
    expect(document.querySelector('[aria-labelledby="whats-new-title"]')).toBeNull();
    expect(localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBe(OLD_RELEASE);
  });

  it("NeoSpace handoff → no dialog", async () => {
    const store = await mountWithHash("", "?neospace=1");
    expect(store.getState().whatsNewOpen).toBe(false);
    expect(localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBe(OLD_RELEASE);
  });

  it("a plain visit still shows the changelog", async () => {
    const store = await mountWithHash("");
    expect(store.getState().whatsNewOpen).toBe(true);
    expect(LATEST_RELEASE_ID).not.toBe(OLD_RELEASE);
    // Let the lazy changelog import settle before teardown.
    await screen.findByRole("dialog", {}, { timeout: 4000 });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
  });
});
