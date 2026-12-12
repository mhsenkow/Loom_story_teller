import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DiveChipInput } from "../DiveChipInput";

afterEach(cleanup);

describe("DiveChipInput", () => {
  it("does not commit draft text on Tab or blur; Escape clears draft", () => {
    const onChange = vi.fn();
    render(
      <DiveChipInput
        values={[]}
        onChange={onChange}
        suggest={() => []}
        ariaLabel="Filter values"
      />,
    );
    const input = screen.getByRole("combobox", { name: "Filter values" });
    fireEvent.change(input, { target: { value: "draft" } });
    fireEvent.keyDown(input, { key: "Tab" });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "draft" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveValue("");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "keep-me" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith(["keep-me"]);
  });
});