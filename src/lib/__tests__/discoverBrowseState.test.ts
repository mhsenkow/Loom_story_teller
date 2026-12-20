import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_DISCOVER_BROWSE,
  readDiscoverBrowseState,
  saveDiscoverBrowseState,
} from "../discoverBrowseState";

describe("discoverBrowseState", () => {
  afterEach(() => {
    try {
      sessionStorage.clear();
    } catch {
      /* ignore */
    }
  });

  it("round-trips subjectFilter", () => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        clear: () => { store.clear(); },
      },
    });
    saveDiscoverBrowseState({ ...DEFAULT_DISCOVER_BROWSE, subjectFilter: "climate" });
    expect(readDiscoverBrowseState().subjectFilter).toBe("climate");
  });
});
