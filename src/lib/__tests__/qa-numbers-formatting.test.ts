import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { formatChartNumber } from "../formatChartNumber";
import { formatBytes } from "../format";
import { formatTooltipNumber, pickCanvasTooltipRowIndex, type Canvas2DHitContext } from "../chartTooltip";
import { formatDateAxis, formatDateCell } from "../dateFormat";
import { eventPosition } from "../timeSeriesAnalysis";
import { firstCrossAbove, monthlySeries } from "../seriesSignals";

describe("formatChartNumber keeps integer zeros", () => {
  it("does not strip zeros from the integer part after rounding", () => {
    expect(formatChartNumber(1230.0001)).toBe("1,230");
    expect(formatChartNumber(10.0001)).toBe("10");
    expect(formatChartNumber(100.0004)).toBe("100");
    expect(formatChartNumber(-1230.0001)).toBe("-1,230");
    expect(formatChartNumber(9999.9999)).toBe("10,000");
    expect(formatChartNumber(1500.5)).toBe("1,500.5");
    expect(formatChartNumber(2.5)).toBe("2.5");
  });
});

describe("formatBytes edge inputs", () => {
  it("never prints an undefined unit", () => {
    expect(formatBytes(2 ** 60)).toMatch(/ TB$/);
    expect(formatBytes(0.5)).toMatch(/ B$/);
    expect(formatBytes(-1536)).toBe("-1.5 KB");
    expect(formatBytes(NaN)).toBe("—");
  });
  it("promotes values that round up to 1024 of a unit", () => {
    expect(formatBytes(1024 * 1024 - 1)).toBe("1.0 MB");
    expect(formatBytes(1536)).toBe("1.5 KB");
  });
});

describe("formatTooltipNumber tiny and negative-zero values", () => {
  it("keeps significant digits below 0.0001", () => {
    expect(formatTooltipNumber(0.0000123)).not.toBe("0");
    expect(formatTooltipNumber(0.0000123)).toMatch(/123/);
    expect(formatTooltipNumber(-0.00001)).not.toBe("-0");
    expect(formatTooltipNumber(-0.00001)).toMatch(/^-0\.00001$/);
    expect(formatTooltipNumber(0.25)).toBe("0.25");
  });
  it("never renders -0", () => {
    expect(formatTooltipNumber(-0.4, null, "integer")).toBe("0");
    expect(formatTooltipNumber(-0)).toBe("0");
  });
});

describe("box fallback hit-test ignores missing values", () => {
  it("does not treat a null measure as 0", () => {
    const hit: Canvas2DHitContext = {
      kind: "box",
      rows: [["A", null], ["A", 10], ["A", 20]],
      columns: ["g", "v"],
      pad: 10, w: 200, h: 200, xIdx: 0, yIdx: 1, cIdx: -1, sizeIdx: -1,
    };
    expect(pickCanvasTooltipRowIndex(hit, 100, 190)).toBe(1);
  });
});

describe("timezone-sensitive date formatting", () => {
  const prev = process.env.TZ;
  beforeAll(() => { process.env.TZ = "America/Los_Angeles"; });
  afterAll(() => { if (prev === undefined) delete process.env.TZ; else process.env.TZ = prev; });

  it("formatDateCell keeps year and year-month periods", () => {
    expect(formatDateCell("2024")).toBe("2024");
    expect(formatDateCell("2024-03")).toBe("2024-03");
    expect(formatDateCell("2024-03-15")).toBe("2024-03-15");
  });
  it("formatDateAxis does not slide a month back west of UTC", () => {
    expect(formatDateAxis("2024-03")).toMatch(/Mar/);
    expect(formatDateAxis("2024")).toMatch(/2024/);
  });
  it("eventPosition reads zoneless times as UTC like the time axis", () => {
    expect(eventPosition("2026-10-18 10:00", "time")).toBe(Date.UTC(2026, 9, 18, 10));
    expect(eventPosition("10/18/2026", "time")).toBe(Date.UTC(2026, 9, 18));
    expect(eventPosition("2026-10-18", "time")).toBe(Date.UTC(2026, 9, 18));
    expect(eventPosition("2026-10-18T10:00:00Z", "time")).toBe(Date.UTC(2026, 9, 18, 10));
  });
});

describe("firstCrossAbove returns the current run's start", () => {
  const series = (vals: number[]) =>
    monthlySeries(
      { columns: ["month", "v"], rows: vals.map((v, i) => [`2020-${String(i + 1).padStart(2, "0")}-01`, v]) } as never,
      "month",
      "v",
    );
  it("is null when a is no longer above b", () => {
    expect(firstCrossAbove(series([1, 5, 1]), series([2, 2, 2]))).toBeNull();
  });
  it("uses the latest crossing, not an earlier spell above", () => {
    expect(firstCrossAbove(series([3, 1, 3, 4]), series([2, 2, 2, 2]))).toBe("2020-03-01");
  });
  it("keeps the simple rising case", () => {
    expect(firstCrossAbove(series([1, 2, 3, 4]), series([2.5, 2.5, 2.5, 2.5]))).toBe("2020-03-01");
  });
});
