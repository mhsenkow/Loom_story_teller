/**
 * View tab names: copy must use the name the tab strip shows at the current width.
 */
import { describe, it, expect, vi } from "vitest";
import { VIEW_MODES, tabsShowShortNames, viewModeName } from "../viewModes";

describe("viewModeName", () => {
  it("uses the full label on wide screens and the short tab name on phones", () => {
    expect(viewModeName("explorer", false)).toBe("Explorer");
    expect(viewModeName("explorer", true)).toBe("Table");
    expect(viewModeName("monitor", true)).toBe("Watch");
  });

  it("falls back to the full label when there is no window (static export)", () => {
    expect(viewModeName("query")).toBe("Query");
  });

  it("matches TopBar xl breakpoint (1279.98px) for short tab names", () => {
    const matchMedia = vi.fn().mockReturnValue({ matches: true });
    vi.stubGlobal("window", { matchMedia });
    expect(tabsShowShortNames()).toBe(true);
    expect(matchMedia).toHaveBeenCalledWith("(max-width: 1279.98px)");
    vi.unstubAllGlobals();
  });

  it("never reuses the sidebar's \"Data\" name for a tab", () => {
    for (const m of VIEW_MODES) expect([m.label, m.short]).not.toContain("Data");
  });
});
