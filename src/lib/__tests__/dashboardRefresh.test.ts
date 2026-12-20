import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLoomStore } from "../store";
import { refreshDashboardQuerySlots } from "../dashboardRefresh";

vi.mock("../tauri", async (orig) => ({
  ...(await orig<typeof import("../tauri")>()),
  isDesktop: () => true,
  queryFile: vi.fn(async () => ({
    columns: ["x"],
    types: ["INTEGER"],
    rows: [[1]],
    total_rows: 1,
  })),
}));

beforeEach(() => {
  useLoomStore.getState().reset();
});

describe("refreshDashboardQuerySlots (2.15)", () => {
  it("updates refresh snapshots in place instead of creating duplicate orphans", async () => {
    useLoomStore.setState({
      selectedFile: { path: "/tmp/a.csv", name: "a.csv", extension: "csv", row_count: 1, size_bytes: 10 },
      queryViews: [{ id: "qv-1", name: "Top rows", sql: "SELECT 1 AS x" }],
    });
    const dash = {
      id: "db-1",
      name: "Board",
      slots: [{ id: "s1", viewType: "query" as const, viewId: "qv-1" }],
    };
    const r1 = await refreshDashboardQuerySlots(dash, useLoomStore.getState().queryViews);
    const r2 = await refreshDashboardQuerySlots(dash, useLoomStore.getState().queryViews);
    expect(r1).toBe(1);
    expect(r2).toBe(1);
    const snaps = useLoomStore.getState().querySnapshots.filter((s) => s.name === "Top rows · refresh");
    expect(snaps).toHaveLength(1);
  });
});
