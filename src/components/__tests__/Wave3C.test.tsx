import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useLoomStore } from "@/lib/store";
import { drawCanvasAnnotations } from "@/lib/canvasAnnotationDraw";
import { DataCollections } from "../DataCollections";
import { parsePersistedQueryViews } from "@/lib/persistValidation";

beforeEach(() => {
  useLoomStore.setState({
    dataLibrary: { assets: [], collections: [], combinations: [], foldedBookmarks: true },
    chartViews: [],
    toastMessage: null,
    tableViews: [],
    queryViews: [],
    selectedFile: { path: "mock://sales.csv", name: "sales.csv", extension: "csv", row_count: 10, size_bytes: 100 },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Wave 3C annotations, collections & view provenance", () => {
  it("drawCanvasAnnotations renders leader arrows and tone borders", () => {
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      scale: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn(),
      measureText: (t: string) => ({ width: t.length * 6 }),
      font: "",
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      textAlign: "left",
      textBaseline: "top",
    } as unknown as CanvasRenderingContext2D;

    drawCanvasAnnotations(
      ctx,
      400,
      300,
      [
        {
          id: "n1",
          text: "Spike",
          x: 0.25,
          y: 0.25,
          arrowTo: { x: 0.6, y: 0.4 },
          tone: "accent",
        },
      ],
      { bg: "#fff", border: "#999", text: "#111", accent: "#0055ff" },
      { width: 400, height: 300 },
    );
    expect(ctx.moveTo).toHaveBeenCalledWith(100, 75);
    expect(ctx.lineTo).toHaveBeenCalledWith(240, 120);
    expect(ctx.strokeStyle).toBe("#0055ff");
  });

  it("blocks the 25th collection piece with an assertive toast", () => {
    const id = useLoomStore.getState().createCollection({ intent: "Full box", span: 3, pieces: [] });
    for (let i = 0; i < 24; i++) {
      useLoomStore.getState().addCollectionPiece(id, { kind: "data", ref: `feed:src_${i}`, name: `Source ${i}` });
    }
    useLoomStore.getState().addCollectionPiece(id, { kind: "data", ref: "feed:overflow", name: "Overflow" });
    const col = useLoomStore.getState().dataLibrary.collections.find((c) => c.id === id)!;
    expect(col.pieces).toHaveLength(24);
    expect(useLoomStore.getState().toastMessage).toMatch(/full \(24 items max\)/i);
  });

  it("DataCollections shows expiring grace banner with Renew and searchable chart picker", () => {
    const soon = Date.now() - (3 * 30.4375 - 5) * 86_400_000;
    const charts = Array.from({ length: 5 }, (_, i) => ({
      id: `cv-${i}`,
      name: `Saved chart ${i}`,
      filePath: "mock://sales.csv",
      fileName: "sales.csv",
      chart: { id: `r-${i}`, kind: "bar" as const, title: `Chart ${i}`, subtitle: "", score: 1, spec: {}, xField: "a", yField: "b", colorField: null },
      visualOverrides: {},
    }));
    useLoomStore.setState({
      chartViews: charts,
      dataLibrary: {
        assets: [],
        combinations: [],
        foldedBookmarks: true,
        collections: [
          {
            id: "col-exp",
            intent: "Expiring study",
            span: 3,
            createdAt: soon,
            touchedAt: soon,
            pieces: [],
          },
        ],
      },
    });
    render(<DataCollections />);
    expect(screen.getByText(/Expiring in/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Renew" }));
    expect(screen.queryByText(/Expiring in/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open Expiring study" }));
    const chartSearch = screen.getByLabelText("Search saved charts for Expiring study");
    fireEvent.change(chartSearch, { target: { value: "Saved chart 4" } });
    expect(screen.getByRole("button", { name: "+ chart Saved chart 4" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "+ chart Saved chart 0" })).toBeNull();
  });

  it("persists TableViewItem and QueryViewItem provenance", () => {
    useLoomStore.setState({ tableSortColumn: "value", tableSortDir: "desc" });
    useLoomStore.getState().addTableView("Sorted view", null, null, {});
    const tv = useLoomStore.getState().tableViews[0]!;
    expect(tv).toMatchObject({
      filePath: "mock://sales.csv",
      fileName: "sales.csv",
      sortColumn: "value",
      sortDir: "desc",
    });

    useLoomStore.getState().addQueryView("Top rows", "SELECT * FROM loom_active", "mock://sales.csv", "sales.csv");
    const qv = useLoomStore.getState().queryViews[0]!;
    expect(parsePersistedQueryViews([qv])[0]).toMatchObject({
      filePath: "mock://sales.csv",
      fileName: "sales.csv",
    });
  });
});
