import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ChartTooltipCard } from "../ChartTooltipCard";

afterEach(() => {
  cleanup();
});

describe("Wave 4B ChartTooltipCard cross-filtering", () => {
  it("renders Filter by mark button when interactive and invokes callback", () => {
    const onFilterMark = vi.fn();
    render(
      <ChartTooltipCard
        tip={{
          clientX: 100,
          clientY: 100,
          rowIndex: 0,
          columns: ["Region", "Sales"],
          row: ["West", 42],
        }}
        presentation="glass"
        onFilterMark={onFilterMark}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Filter by mark" }));
    expect(onFilterMark).toHaveBeenCalledTimes(1);
  });
});
