import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SaveButton, SourcePrefMenu } from "../SourcePrefControls";
import { useLoomStore } from "@/lib/store";

beforeEach(() => {
  useLoomStore.getState().reset();
});
afterEach(cleanup);

describe("SourcePrefControls unified bookmarks (1.14)", () => {
  it("SourcePrefMenu Save adds to both collections and sourcePrefs.saved", () => {
    render(<SourcePrefMenu sourceRef="feed:usgs" label="USGS" actions={["save"]} />);
    fireEvent.click(screen.getByRole("button", { name: "More for USGS" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Save source" }));
    const st = useLoomStore.getState();
    expect(st.sourcePrefs.entries["feed:usgs"]?.saved).toBe(true);
    expect(st.dataLibrary.collections.some((c) => c.pieces.some((p) => p.kind === "data" && p.ref === "feed:usgs"))).toBe(true);
  });

  it("SaveButton opens a collection picker when collections exist and toggles membership per collection", () => {
    const st = useLoomStore.getState();
    const colA = st.createCollection({ intent: "Earth", span: 0, pieces: [{ kind: "data", ref: "feed:usgs", name: "USGS" }] });
    const colB = st.createCollection({ intent: "Travel", span: 0, pieces: [] });

    render(<SaveButton sourceRef="feed:usgs" label="USGS" />);
    fireEvent.click(screen.getByRole("button", { name: /In a collection — USGS/ }));
    expect(screen.getByRole("dialog", { name: "Collections for USGS" })).toBeInTheDocument();

    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(2);
    // Toggle Travel on without removing Earth
    const travelLabel = screen.getByLabelText("Travel");
    fireEvent.click(travelLabel);

    const updated = useLoomStore.getState().dataLibrary.collections;
    expect(updated.find((c) => c.id === colA)?.pieces.some((p) => p.kind === "data" && p.ref === "feed:usgs")).toBe(true);
    expect(updated.find((c) => c.id === colB)?.pieces.some((p) => p.kind === "data" && p.ref === "feed:usgs")).toBe(true);
  });
});
