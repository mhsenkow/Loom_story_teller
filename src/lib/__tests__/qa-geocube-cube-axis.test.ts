/**
 * QA (geocube lane): data cube time-axis binning and labels.
 */
import { describe, it, expect } from "vitest";
import { buildCubeAxis } from "../dataCube";

describe("buildCubeAxis time labels", () => {
  it("labels date-only values by day, not as 00:00, when the span is short", () => {
    const ax = buildCubeAxis(["2024-01-01", "2024-01-02", "2024-01-01"], "day");
    expect(ax?.axis.kind).toBe("time");
    expect(ax!.axis.labels).toEqual(["Jan 1", "Jan 2"]);
  });

  it("labels a single date by its day", () => {
    const ax = buildCubeAxis(["2024-03-05", "2024-03-05"], "day");
    expect(ax!.axis.labels).toEqual(["Mar 5"]);
  });

  it("never repeats a label for distinct time slots", () => {
    // 5-year span → year labels would read "2020, 2020, 2024".
    const ax = buildCubeAxis(["2020-01-01", "2020-06-01", "2024-01-01"], "when");
    const labels = ax!.axis.labels;
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels[0]).toContain("2020");
    expect(labels[2]).toContain("2024");
  });

  it("keeps clock labels for intraday timestamps", () => {
    const ax = buildCubeAxis(["2024-01-01 09:00", "2024-01-01 10:30"], "ts");
    expect(ax!.axis.labels).toEqual(["09:00", "10:30"]);
  });

  it("bins a very large time column without overflowing the call stack", () => {
    const n = 200_000;
    const base = Date.parse("2024-01-01T00:00:00");
    const values = Array.from({ length: n }, (_, i) => new Date(base + i * 60_000).toISOString());
    let ax: ReturnType<typeof buildCubeAxis> = null;
    expect(() => {
      ax = buildCubeAxis(values, "ts");
    }).not.toThrow();
    expect(ax!.axis.kind).toBe("time");
    expect(ax!.indexOf(values[0])).toBe(0);
    expect(ax!.indexOf(values[n - 1])).toBe(ax!.axis.labels.length - 1);
  });
});
