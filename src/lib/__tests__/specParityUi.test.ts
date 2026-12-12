import { describe, expect, it } from "vitest";
import { CHART_DEFINITION_LIST } from "../chartDefinitions";
import { chartSpecParity } from "../chartSpecParity";
import { SPEC_PARITY_SHARE_COPY, specParityShareLine, svgExportFootnote } from "../specParityUi";

describe("specParityUi", () => {
  it("every ChartKind has exports.svg.portable", () => {
    for (const def of CHART_DEFINITION_LIST) {
      const tier = def.exports.svg.portable;
      expect(["native", "stand-in", "none"], def.kind).toContain(tier);
      expect(chartSpecParity(def.kind).portable).toBe(tier);
    }
  });

  it("share lines cover all portability tiers", () => {
    const tiers = new Set(CHART_DEFINITION_LIST.map((d) => d.exports.svg.portable));
    for (const tier of tiers) {
      expect(SPEC_PARITY_SHARE_COPY[tier].length).toBeGreaterThan(20);
    }
    expect(specParityShareLine("bar")).toBe(SPEC_PARITY_SHARE_COPY.native);
    expect(SPEC_PARITY_SHARE_COPY.native).toMatch(/approximate/i);
    expect(specParityShareLine("hexbin")).toBe(SPEC_PARITY_SHARE_COPY["stand-in"]);
    expect(specParityShareLine("corrMatrix")).toBe(SPEC_PARITY_SHARE_COPY.none);
  });

  it("svg footnote surfaces stand-in limitation and arrangement override", () => {
    expect(svgExportFootnote("bar", false)).toBeNull();
    expect(svgExportFootnote("bar", true)).toMatch(/arrangement/i);
    expect(svgExportFootnote("hexbin", false)).toMatch(/hex binning/i);
    expect(svgExportFootnote("corrMatrix", false)).toMatch(/correlation matrix/i);
  });
});