import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useLoomStore } from "@/lib/store";
import { ChartLookLibrary } from "../ChartLookLibrary";
import { ChartEditToolbar } from "../ChartEditToolbar";
import { applyChartTimeWindow, formatCustomTimeRange, parseCustomTimeRange } from "@/lib/chartTime";
import { buildViewCohortSql } from "@/lib/viewCohortSql";

beforeEach(() => {
  useLoomStore.setState({
    customChartLooks: [],
    chartEditUndoStack: [],
    chartEditRedoStack: [],
    toastMessage: null,
  });
});

afterEach(() => {
  cleanup();
});

describe("Wave 3B chart editor, history & looks", () => {
  it("ChartLookLibrary renders swatches, font badge, and imports validated look JSON", () => {
    useLoomStore.setState({
      customChartLooks: [
        {
          id: "l1",
          name: "Newsroom",
          overrides: { customColors: "#111111,#222222,#333333,#444444", fontFamily: "Georgia" },
          updatedAt: 1,
        },
      ],
    });
    render(<ChartLookLibrary />);
    expect(screen.getByText("Newsroom")).toBeInTheDocument();
    expect(screen.getByText("Georgia")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy Newsroom JSON" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Import look JSON" }));
    fireEvent.change(screen.getByLabelText("Paste look JSON"), {
      target: { value: JSON.stringify({ name: "Imported Look", overrides: { colorPalette: "viridis" } }) },
    });
    fireEvent.click(screen.getByRole("button", { name: "Import look" }));
    expect(useLoomStore.getState().customChartLooks.some((l) => l.name === "Imported Look")).toBe(true);
  });

  it("ChartEditToolbar displays top undo/redo action labels", () => {
    useLoomStore.setState({
      chartEditUndoStack: [{ label: "Change chart" } as never],
      chartEditRedoStack: [{ label: "Edit spec" } as never],
    });
    render(<ChartEditToolbar />);
    expect(screen.getByRole("button", { name: "Undo: Change chart" })).toHaveAttribute(
      "title",
      "Undo: Change chart (⌘/Ctrl+Z)",
    );
    expect(screen.getByRole("button", { name: "Redo: Edit spec" })).toHaveAttribute(
      "title",
      "Redo: Edit spec (⌘/Ctrl+Shift+Z)",
    );
  });

  it("filters rows and generates SQL for custom date ranges", () => {
    const range = formatCustomTimeRange("2024-02-01", "2024-02-29")!;
    expect(range).toBe("custom:2024-02-01..2024-02-29");
    expect(formatCustomTimeRange("2024-03-01", "2024-02-01")).toBeNull();
    expect(parseCustomTimeRange(range)).toMatchObject({ start: "2024-02-01", end: "2024-02-29" });

    const rows = [
      ["2024-01-15", 1],
      ["2024-02-10", 2],
      ["2024-03-05", 3],
    ];
    const sliced = applyChartTimeWindow(rows, ["date", "val"], { timeWindowField: "date", timeWindow: range });
    expect(sliced.filtered).toBe(true);
    expect(sliced.rows).toEqual([["2024-02-10", 2]]);

    const sql = buildViewCohortSql({
      table: "sales",
      columnStats: [{ name: "date", data_type: "DATE", distinct_count: 3, null_count: 0, min_value: null, max_value: null }],
      viewTimeField: "date",
      viewTimeWindow: range,
    });
    expect(sql).toContain("TIMESTAMP '2024-02-01 00:00:00'");
    expect(sql).toContain("TIMESTAMP '2024-02-29 23:59:59'");
  });
});
