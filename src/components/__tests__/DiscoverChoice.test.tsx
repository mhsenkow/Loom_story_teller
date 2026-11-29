import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DiscoverChoice } from "../DiscoverChoice";
import { choiceForDiscoverKind } from "@/lib/discoverChoice";

afterEach(() => cleanup());

function options(count: number) {
  return Array.from({ length: count }, (_, i) =>
    i === 0
      ? choiceForDiscoverKind("usafacts_states", "US States (USAFacts)")
      : { value: `kind-${i}`, label: `Source ${i}`, description: `About source ${i}.`, group: "Space" },
  );
}

describe("DiscoverChoice", () => {
  it("keeps a native menu while the list is short", () => {
    render(
      <DiscoverChoice label="Source" allLabel="All sources" value="all" onChange={() => {}} options={options(3)} />,
    );
    expect(screen.getByRole("combobox", { name: "Source" })).toBeInTheDocument();
  });

  it("opens a full picker with descriptions and the USAFacts lead", () => {
    const onChange = vi.fn();
    render(
      <DiscoverChoice
        label="Source"
        title="Sources"
        allLabel="All sources"
        featuredHeading="Official US data"
        searchPlaceholder="Find a source"
        value="all"
        onChange={onChange}
        options={options(21)}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Source, All sources" }));
    expect(screen.getByRole("dialog", { name: "Sources" })).toBeInTheDocument();
    expect(screen.getByText("Official US data")).toBeInTheDocument();
    expect(screen.getByText(/Census survey data via USAFacts/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /US States \(USAFacts\)/ }));
    expect(onChange).toHaveBeenCalledWith("usafacts_states");
  });
});
