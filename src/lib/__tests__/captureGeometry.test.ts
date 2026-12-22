import { afterEach, describe, expect, it } from "vitest";
import {
  burnInBandPx,
  captureFramePlan,
  captureGeometry,
  CURRENT_FRAME_MIN_LONG_EDGE,
  presetLayoutScale,
  resolveBurnInParts,
} from "../capturePlatformPng";
import { automaticPlotBounds, isPictureKind, pictureKindPlotBounds } from "../chartSpace";
import { getSocialPreset, STORY_SAFE, type ExportBurnInOptions } from "../socialExport";
import { computeStageLayout, stageCompactChrome } from "@/components/chartView/stageLayout";
import {
  FOOTNOTE_BAND_COMPACT_PX,
  FOOTNOTE_BAND_PX,
  isCompactCaptureChrome,
  setCaptureFrameHint,
} from "../chartLayout";
import { chartTypeRamp } from "../chartType";
import { layoutFootnoteLegend } from "../chartLooks";

const BURN: ExportBurnInOptions = {
  includeTitle: true,
  includeSubtitle: true,
  includeSource: true,
  includeTimestamp: false,
  includeHandle: false,
  handleText: "",
  includeLoomMark: true,
};

afterEach(() => setCaptureFrameHint(null));

describe("captureGeometry", () => {
  it("lays a 1200×627 link card out at ≈800×418 CSS (1.5×) instead of squashing it", () => {
    const g = captureGeometry("linkedin-og", 1)!;
    expect(g.width).toBe(800);
    expect(g.height).toBe(418);
    expect(g.pixelRatio).toBeCloseTo(1.5, 5);
    expect(Math.round(g.width * g.pixelRatio)).toBe(1200);
  });

  it("uses the same wide scale for X, YouTube and slides (≤ 1.5×, ≥ 418 CSS tall)", () => {
    for (const id of ["x-landscape", "youtube-thumb", "slide-16x9"] as const) {
      const p = getSocialPreset(id);
      const g = captureGeometry(id, 1)!;
      expect(presetLayoutScale(p)).toBeLessThanOrEqual(1.5);
      expect(g.height).toBeGreaterThanOrEqual(418);
      expect(Math.round(g.width * g.pixelRatio)).toBe(p.width);
    }
  });

  it("keeps square / portrait presets unchanged (450 CSS wide @ 2.4×)", () => {
    expect(captureGeometry("ig-square", 1)).toEqual({ width: 450, height: 450, pixelRatio: 2.4 });
    const portrait = captureGeometry("ig-portrait", 1)!;
    expect(portrait.width).toBe(450);
    // Rounding to whole CSS px can overshoot by a pixel; composeCaptureFrame draws into the exact 1080×1350.
    expect(Math.abs(portrait.height * portrait.pixelRatio - 1350)).toBeLessThanOrEqual(2);
  });

  it("multiplies the pixel ratio by supersample", () => {
    expect(captureGeometry("linkedin-og", 2)!.pixelRatio).toBeCloseTo(3, 5);
  });

  it("gives the current frame a long edge of at least 1600 px and honors supersample", () => {
    const g = captureGeometry("current", 1, { current: { width: 900, height: 560 } })!;
    expect(g.width).toBe(900);
    expect(g.height).toBe(560);
    expect(g.width * g.pixelRatio).toBeGreaterThanOrEqual(CURRENT_FRAME_MIN_LONG_EDGE - 0.5);
    const big = captureGeometry("current", 2, { current: { width: 1400, height: 800 }, devicePixelRatio: 2 })!;
    expect(big.pixelRatio).toBe(4);
    expect(captureGeometry("current", 1)).toBeNull();
  });
});

describe("captureFramePlan", () => {
  it("reserves the burn-in band under the chart and keeps the exact preset size", () => {
    const plan = captureFramePlan("linkedin-og", 1, { burnIn: { text: [], mark: true } })!;
    expect(plan.outWidth).toBe(1200);
    expect(plan.outHeight).toBe(627);
    expect(plan.bandPx).toBe(burnInBandPx(1200, 627));
    expect(plan.chartHeight + plan.bandPx).toBe(627);
    // The stage lays out at the chart area only — the band never overlays chart ink.
    expect(Math.round(plan.target.height * plan.target.pixelRatio)).toBeCloseTo(plan.chartHeight, -1);
    expect(plan.target.width).toBe(800);
  });

  it("keeps Stories title and source out of the top 250 / bottom 340 px", () => {
    const plan = captureFramePlan("stories", 1, { burnIn: { text: ["Chicago Data Portal"], mark: true } })!;
    expect(plan.topInset).toBe(STORY_SAFE.top);
    expect(plan.bottomInset).toBe(STORY_SAFE.bottom);
    const chartTop = plan.topInset;
    const bandBottom = plan.topInset + plan.chartHeight + plan.bandPx;
    expect(chartTop).toBeGreaterThanOrEqual(250);
    expect(bandBottom).toBeLessThanOrEqual(1920 - 340);
    expect(plan.outHeight).toBe(1920);
  });

  it("grows the current frame by the band instead of overlaying it", () => {
    const plan = captureFramePlan("current", 1, {
      current: { width: 1000, height: 600 },
      burnIn: { text: [], mark: true },
    })!;
    expect(plan.outHeight).toBe(plan.chartHeight + plan.bandPx);
    expect(Math.max(plan.chartWidth, plan.chartHeight)).toBeGreaterThanOrEqual(1600);
  });

  it("omits the band when nothing is burned in", () => {
    const plan = captureFramePlan("ig-square", 1, { burnIn: { text: [], mark: false } })!;
    expect(plan.bandPx).toBe(0);
    expect(plan.chartHeight).toBe(1080);
  });
});

describe("resolveBurnInParts", () => {
  it("skips the source only when the on-chart footnote already prints the credit", () => {
    const withCredit = resolveBurnInParts(BURN, { sourceLabel: "Chicago Data Portal", footnoteMode: "credit", footnoteText: "Chicago Data Portal · City of Chicago" });
    expect(withCredit.text).toEqual([]);
    expect(withCredit.mark).toBe(true);
    const nameOnly = resolveBurnInParts(BURN, { sourceLabel: "Chicago Data Portal", footnoteMode: "name", footnoteText: "Crimes" });
    expect(nameOnly.text).toEqual(["Chicago Data Portal"]);
    const off = resolveBurnInParts(BURN, { sourceLabel: "Chicago Data Portal", footnoteMode: "off", footnoteText: null });
    expect(off.text).toEqual(["Chicago Data Portal"]);
  });

  it("always keeps timestamp, handle and the Loom mark", () => {
    const parts = resolveBurnInParts(
      { ...BURN, includeTimestamp: true, includeHandle: true, handleText: "@loom" },
      { sourceLabel: "X", footnoteMode: "credit", footnoteText: "X", now: new Date(Date.UTC(2026, 0, 2)) },
    );
    expect(parts.text).toHaveLength(2);
    expect(parts.text[1]).toBe("@loom");
    expect(parts.mark).toBe(true);
  });
});

describe("picture-kind plot bounds", () => {
  it("are asymmetric: title band on top, small bottom and side gutters", () => {
    const args = { kind: "slimeMold" as const, width: 800, height: 418 - FOOTNOTE_BAND_PX, basePad: 56 };
    const b = pictureKindPlotBounds(args)!;
    expect(isPictureKind("slimeMold")).toBe(true);
    expect(b.top).toBeGreaterThanOrEqual(40);
    const bottomGap = args.height - b.bottom;
    expect(bottomGap).toBeLessThan(b.top / 2);
    expect(b.left).toBeLessThan(40);
    expect(args.width - b.right).toBe(b.left);
    expect(pictureKindPlotBounds({ ...args, kind: "bar" })).toBeUndefined();
    expect(pictureKindPlotBounds({ ...args, kind: "mosaic" })).toBeUndefined();
  });

  it("flow from computeStageLayout for picture kinds", () => {
    const layout = computeStageLayout({
      kind: "slimeMold",
      width: 800,
      heightFull: 560,
      hasInfoBand: true,
      opts: {},
      visualOverrides: {},
      isCompact: false,
    });
    expect(layout.plotBounds).toBeDefined();
    expect(layout.height - layout.plotBounds!.bottom).toBeLessThan(layout.plotBounds!.top);
  });
});

describe("compact capture chrome", () => {
  it("turns on below 700 px preset height only", () => {
    expect(stageCompactChrome(627)).toBe(true);
    expect(stageCompactChrome(675)).toBe(true);
    expect(stageCompactChrome(1080)).toBe(false);
    expect(stageCompactChrome(null)).toBe(false);
    expect(stageCompactChrome()).toBe(false);
    setCaptureFrameHint({ presetWidth: 1200, presetHeight: 627 });
    expect(isCompactCaptureChrome()).toBe(true);
    expect(stageCompactChrome()).toBe(true);
  });

  it("hides subtitle / category axis title and keeps a one-line footnote band", () => {
    const base = { kind: "bar" as const, width: 800, heightFull: 418, hasInfoBand: true, opts: {}, visualOverrides: {}, isCompact: false };
    const compact = computeStageLayout({ ...base, exportPresetHeight: 627 });
    expect(compact.compactChrome).toBe(true);
    expect(compact.showSubtitle).toBe(false);
    expect(compact.showCategoryAxisTitle).toBe(false);
    expect(compact.footnoteMaxLines).toBe(1);
    expect(compact.footBand).toBe(FOOTNOTE_BAND_COMPACT_PX);
    const tall = computeStageLayout({ ...base, heightFull: 1080 / 2.4, exportPresetHeight: 1080 });
    expect(tall.compactChrome).toBe(false);
    expect(tall.showSubtitle).toBe(true);
    expect(tall.footBand).toBe(FOOTNOTE_BAND_PX);
  });

  it("labels all 8 bars of a horizontal bar chart at 1200×627", () => {
    setCaptureFrameHint({ presetWidth: 1200, presetHeight: 627 });
    const plan = captureFramePlan("linkedin-og", 1, { burnIn: { text: [], mark: true } })!;
    const layout = computeStageLayout({
      kind: "bar",
      width: plan.target.width,
      heightFull: plan.target.height,
      hasInfoBand: true,
      opts: { axisFontSize: 12 },
      visualOverrides: {},
      isCompact: false,
    });
    const bounds = layout.plotBounds ?? automaticPlotBounds({ ...layout.padArgs })!;
    const band = (bounds.bottom - bounds.top) / 8;
    const tick = chartTypeRamp(12).tick;
    // drawBandAxisY thins to every Nth label when (tick + 4) > band.
    expect(Math.ceil((tick + 4) / band)).toBe(1);
  });
});

describe("labeled footnote legend", () => {
  const measure = (t: string) => t.length * 6;
  const entries = ["Widget A", "Widget B", "Gadget Pro", "Sensor V1", "Board Rev3", "Module X", "Cable", "Hub", "Dock", "Fan"].map(
    (label, i) => ({ label, color: `#00000${i}` }),
  );

  it("shows ≤ 8 names in ≤ 2 rows with a +k overflow", () => {
    const lay = layoutFootnoteLegend(measure, entries, 300, 2, "linked to: product");
    expect(lay.rows.length).toBeLessThanOrEqual(2);
    const names = lay.rows.flatMap((r) => r.items.filter((i) => i.color).map((i) => i.text));
    expect(names.length).toBeLessThanOrEqual(8);
    expect(lay.hidden).toBe(entries.length - names.length);
    const last = lay.rows[lay.rows.length - 1]!.items.at(-1)!;
    expect(last.text).toBe(`+${lay.hidden}`);
    expect(lay.rows[0]!.items[0]!.text).toBe("product:");
    for (const r of lay.rows) expect(r.width).toBeLessThanOrEqual(300);
  });

  it("fits a short legend on one row without overflow", () => {
    const lay = layoutFootnoteLegend(measure, entries.slice(0, 3), 600, 1);
    expect(lay.rows).toHaveLength(1);
    expect(lay.hidden).toBe(0);
  });
});
