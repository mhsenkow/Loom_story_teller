import { beforeEach, describe, expect, it } from "vitest";
import {
  getSharedLink,
  pruneShareHistory,
  putSharedLink,
  removeSharedLink,
  shareHistoryKey,
  SHARE_HISTORY_KEY,
  SHARE_LINK_TTL_MS,
} from "../shareHistory";

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

beforeEach(() => {
  (globalThis as { localStorage?: Storage }).localStorage = memoryStorage();
});

const base = { chartLink: "chart=abc", title: "Theft leads", includeData: false, burnIn: { includeSource: true, includeLoomMark: true } };

describe("shareHistory", () => {
  it("keys are stable across burn-in key order and differ by option", () => {
    const a = shareHistoryKey(base);
    expect(shareHistoryKey({ ...base, burnIn: { includeLoomMark: true, includeSource: true } })).toBe(a);
    expect(shareHistoryKey({ ...base, includeData: true })).not.toBe(a);
    expect(shareHistoryKey({ ...base, title: "Other" })).not.toBe(a);
    expect(shareHistoryKey({ ...base, preset: "ig-portrait" })).not.toBe(a);
  });

  it("dedupes: a put is found again, and toggling back finds the first link", () => {
    const k1 = shareHistoryKey(base);
    const k2 = shareHistoryKey({ ...base, includeData: true });
    putSharedLink(k1, { id: "a1", url: "https://loom.ibm.io/s/a1", deleteToken: "t1" });
    putSharedLink(k2, { id: "b2", url: "https://loom.ibm.io/s/b2" });
    expect(getSharedLink(k1)?.url).toBe("https://loom.ibm.io/s/a1");
    expect(getSharedLink(k1)?.deleteToken).toBe("t1");
    expect(getSharedLink(k2)?.id).toBe("b2");
  });

  it("prunes after 90 days", () => {
    const now = Date.now();
    const k = shareHistoryKey(base);
    putSharedLink(k, { id: "old", url: "https://loom.ibm.io/s/old", createdAt: now - SHARE_LINK_TTL_MS - 1 }, now);
    expect(getSharedLink(k, now)).toBeNull();
    expect(localStorage.getItem(SHARE_HISTORY_KEY)).toBeNull();
    putSharedLink(k, { id: "new", url: "https://loom.ibm.io/s/new", createdAt: now - 1000 }, now);
    expect(pruneShareHistory(now + SHARE_LINK_TTL_MS)).toBe(1);
    expect(getSharedLink(k, now)).toBeNull();
  });

  it("removes by key or story id", () => {
    const k = shareHistoryKey(base);
    putSharedLink(k, { id: "z9", url: "https://loom.ibm.io/s/z9" });
    removeSharedLink("z9");
    expect(getSharedLink(k)).toBeNull();
  });

  it("survives corrupt storage", () => {
    localStorage.setItem(SHARE_HISTORY_KEY, "{not json");
    expect(getSharedLink("x")).toBeNull();
    putSharedLink("x", { id: "1", url: "u" });
    expect(getSharedLink("x")?.id).toBe("1");
  });
});
