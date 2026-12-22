// Link card (og:image) layout, rules, empty-state fallback and JPEG budget.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LINK_CARD_BUDGET_BYTES,
  LINK_CARD_H,
  LINK_CARD_W,
  X_SAFE_CORNER,
  cardCoverage,
  cardRuleFor,
  computeLinkCardLayout,
  dashboardTileRects,
  encodeCardJpeg,
  formatCardDate,
  rectsOverlap,
  renderLinkCard,
  wrapLines,
  type CardFamily,
  type TextMeasure,
} from "../linkCard";
import type { ChartRecommendation } from "../recommendations";

/** Deterministic stand-in for canvas measureText. */
const measure: TextMeasure = (text, px) => text.length * px * 0.55;
const LONG = "Primary type ↔ arrest slime network · Chicago Crime, every incident reported across all community areas since 2001";
const xSafe = { x: 0, y: LINK_CARD_H - X_SAFE_CORNER.h, w: X_SAFE_CORNER.w, h: X_SAFE_CORNER.h };

describe("link card layout", () => {
  it("wraps a long headline to at most two lines and ends with an ellipsis", () => {
    const lines = wrapLines(measure, LONG, 900, 44, 700, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1]!.endsWith("…")).toBe(true);
    for (const l of lines) expect(measure(l, 44, 700)).toBeLessThanOrEqual(900);
    expect(wrapLines(measure, "Short title", 900, 44, 700, 2)).toEqual(["Short title"]);
  });

  it.each<[CardFamily, string, string | null]>([
    ["chart", "Total value by region", "North America leads by a wide margin"],
    ["chart", LONG, "An insight that is dropped when the headline wraps"],
    ["slab", "Primary type ↔ arrest slime network · Chicago Crime", null],
    ["slab", "Short", "With an insight line"],
    ["split", "Share of value by region", "Two regions make up more than half"],
  ])("%s card: big type, chart ≥ 65%%, centred on x=600, X corner clear (%s)", (family, headline, insight) => {
    const L = computeLinkCardLayout({ family, headline, insight, measure });
    expect(L.W).toBe(LINK_CARD_W);
    expect(L.H).toBe(LINK_CARD_H);
    expect(L.headline.lines.length).toBeGreaterThanOrEqual(1);
    expect(L.headline.lines.length).toBeLessThanOrEqual(2);
    expect(L.headline.fontPx).toBeGreaterThanOrEqual(44);
    expect(L.headline.fontPx).toBeLessThanOrEqual(52);
    expect(L.headline.top).toBeGreaterThanOrEqual(24);
    if (L.insight && family !== "split") {
      expect(L.insight.fontPx).toBeGreaterThanOrEqual(26);
      expect(L.insight.fontPx).toBeLessThanOrEqual(28);
      expect(L.headline.lines).toHaveLength(1);
    }
    expect(cardCoverage(L.chart)).toBeGreaterThanOrEqual(0.65);
    expect(rectsOverlap(L.chart, xSafe)).toBe(false);
    const focus = L.square ?? L.chart;
    expect(Math.abs(focus.x + focus.w / 2 - 600)).toBeLessThanOrEqual(1);
    expect(L.brand.fontPx).toBeGreaterThanOrEqual(18);
    expect(L.brand.right).toBe(LINK_CARD_W - 40);
    expect(L.meta.fontPx).toBeGreaterThanOrEqual(18);
    expect(L.meta.fontPx).toBeLessThanOrEqual(20);
    expect(L.meta.right - L.meta.maxW).toBeGreaterThanOrEqual(X_SAFE_CORNER.w);
  });

  it("puts pie-like shapes in the centre square with the key beside it", () => {
    const L = computeLinkCardLayout({ family: "split", headline: "Share by region", insight: "North America leads", measure });
    expect(L.square).not.toBeNull();
    expect(L.square!.w).toBe(L.square!.h);
    expect(L.legend!.x).toBeGreaterThan(L.square!.x + L.square!.w);
    expect(L.insight!.x + L.insight!.maxW).toBeLessThan(L.square!.x);
  });

  it("keeps the 627×627 centre square inside the chart on wide cards", () => {
    const L = computeLinkCardLayout({ family: "chart", headline: "Total value", measure });
    expect(L.chart.x).toBeLessThanOrEqual(600 - 627 / 2);
    expect(L.chart.x + L.chart.w).toBeGreaterThanOrEqual(600 + 627 / 2);
  });
});

describe("card rules", () => {
  it.each([
    ["slimeMold", "slab"],
    ["gooClusters", "slab"],
    ["lavaLamp", "slab"],
    ["meadow", "slab"],
    ["bakedPie", "split"],
    ["pie", "split"],
    ["sunburst", "split"],
    ["bar", "chart"],
    ["scatter", "chart"],
    ["line", "chart"],
  ])("%s → %s, label budget 6–8 at ≥ 20px, scale 1.6–2", (kind, family) => {
    const r = cardRuleFor(kind);
    expect(r.family).toBe(family);
    expect(r.labelBudget).toBeGreaterThanOrEqual(6);
    expect(r.labelBudget).toBeLessThanOrEqual(8);
    expect(r.labelDevicePx).toBeGreaterThanOrEqual(20);
    expect(r.scale).toBeGreaterThanOrEqual(1.6);
    expect(r.scale).toBeLessThanOrEqual(2);
  });

  it("lets the baked pie draw its own recipe-card legend", () => {
    expect(cardRuleFor("bakedPie").ownLegend).toBe(true);
    expect(cardRuleFor("pie").ownLegend).toBeFalsy();
  });
});

describe("JPEG byte budget", () => {
  const fakeCanvas = (sizes: Record<string, number>) => {
    const calls: number[] = [];
    return {
      calls,
      toBlob(cb: (b: Blob | null) => void, _type?: string, q?: number) {
        calls.push(q!);
        const size = sizes[String(q)] ?? 0;
        cb(size ? ({ size, type: "image/jpeg" } as Blob) : null);
      },
    };
  };

  it("stops at the first quality under budget", async () => {
    const c = fakeCanvas({ "0.86": 120_000, "0.78": 90_000, "0.7": 70_000 });
    const out = await encodeCardJpeg(c);
    expect(out!.quality).toBe(0.86);
    expect(c.calls).toEqual([0.86]);
  });

  it("steps 0.86 → 0.78 → 0.7 until the card is ≤ 250 KB", async () => {
    const c = fakeCanvas({ "0.86": 400_000, "0.78": 300_000, "0.7": 240_000 });
    const out = await encodeCardJpeg(c);
    expect(c.calls).toEqual([0.86, 0.78, 0.7]);
    expect(out!.quality).toBe(0.7);
    expect(out!.blob.size).toBeLessThanOrEqual(LINK_CARD_BUDGET_BYTES);
  });

  it("returns the smallest attempt when nothing fits", async () => {
    const c = fakeCanvas({ "0.86": 600_000, "0.78": 500_000, "0.7": 420_000 });
    const out = await encodeCardJpeg(c);
    expect(out!.quality).toBe(0.7);
    expect(out!.blob.size).toBe(420_000);
  });
});

describe("helpers", () => {
  it("formats ISO dates for the meta line", () => {
    expect(formatCardDate("2026-12-21")).toBe("Dec 21, 2026");
    expect(formatCardDate("")).toBe("");
    expect(formatCardDate("last week")).toBe("last week");
  });

  it("tiles 2–4 dashboard charts inside the chart rect", () => {
    const area = { x: 40, y: 120, w: 1120, h: 447 };
    for (const n of [2, 3, 4]) {
      const cells = dashboardTileRects(n, area);
      expect(cells).toHaveLength(n);
      for (const c of cells) {
        expect(c.x).toBeGreaterThanOrEqual(area.x);
        expect(c.x + c.w).toBeLessThanOrEqual(area.x + area.w + 0.01);
        expect(c.y + c.h).toBeLessThanOrEqual(area.y + area.h + 0.01);
      }
    }
  });
});

// ---- renderLinkCard on a recording fake canvas ---------------------------------

type Rec = { texts: string[] };

function fakeCtx(rec: Rec): CanvasRenderingContext2D {
  const state: Record<string, unknown> = {
    measureText: (s: string) => ({ width: String(s).length * 9 }),
    fillText: (s: string) => rec.texts.push(String(s)),
    strokeText: (s: string) => rec.texts.push(String(s)),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: () => null,
    getLineDash: () => [],
    getImageData: () => ({ data: new Uint8ClampedArray([12, 12, 12, 255]) }),
    isPointInPath: () => false,
  };
  return new Proxy(state, {
    get: (t, k: string) => t[k] ?? (() => {}),
    set: (t, k: string, v) => {
      t[k] = v;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

describe("renderLinkCard", () => {
  let rec: Rec;
  beforeEach(() => {
    rec = { texts: [] };
    vi.stubGlobal("document", {
      createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx(rec) }),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const theme = { bg: "#0d1117", text: "#e6edf3", label: "#9198a1", border: "#30363d" };
  const rows = Array.from({ length: 24 }, (_, i) => [["North", "South", "East", "West"][i % 4], 10 + i, i % 2 ? "a" : "b"]);
  const cols = ["region", "value", "group"];
  const chart = (patch: Partial<ChartRecommendation>): ChartRecommendation => ({
    id: "c", kind: "bar", title: "T", subtitle: "", score: 90, xField: "region", yField: "value", colorField: null, spec: {}, ...patch,
  }) as ChartRecommendation;

  it("draws a chart card with headline, brand and meta for a drawable chart", () => {
    const ctx = fakeCtx(rec);
    const res = renderLinkCard(ctx, { chart: chart({}), rows, cols, theme, headline: "Total value by region", insight: "North leads", source: "sample.csv", date: "2026-12-21" });
    expect(res.usedFallback).toBe(false);
    expect(res.family).toBe("chart");
    expect(res.coverage).toBeGreaterThanOrEqual(0.65);
    expect(rec.texts).toContain("Total value by region");
    expect(rec.texts).toContain("Loom");
    expect(rec.texts.some((t) => t.includes("sample.csv") && t.includes("Dec 21, 2026"))).toBe(true);
  });

  it("turns a placeholder state into a text-only card without the placeholder sentence", () => {
    const ctx = fakeCtx(rec);
    const res = renderLinkCard(ctx, {
      chart: chart({ kind: "lavaLamp", yField: null }),
      rows,
      cols,
      theme,
      headline: "Lava lamp of value",
      insight: "Wax rises with value",
    });
    expect(res.usedFallback).toBe(true);
    expect(res.family).toBe("text");
    expect(res.emptyMessage).toMatch(/needs an order or time column/);
    expect(rec.texts.join(" ")).not.toMatch(/needs an order or time column/);
    expect(rec.texts).toContain("Lava lamp of value");
    expect(rec.texts).toContain("Loom");
  });

  it("falls back to a text card when there is no chart or no rows", () => {
    const ctx = fakeCtx(rec);
    expect(renderLinkCard(ctx, { chart: null, rows: [], cols: [], theme, headline: "Nothing yet" }).usedFallback).toBe(true);
    expect(renderLinkCard(ctx, { chart: chart({}), rows: [], cols, theme, headline: "Nothing yet" }).usedFallback).toBe(true);
  });
});
