import { readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import { parseNaturalLanguageMonitor } from "../monitoring/monitorNl";
import { buildLocalDiveExpr, suggestJoinKeys } from "../diveExprNl";
import { compileDiveExpr } from "../diveExpr";

const ROOT = resolve(__dirname, "../../..");

describe("Wave 6B — AI Monitor Rule Assistant (4.08)", () => {
  it("parses threshold, location filter, and decision text for USGS", () => {
    const draft = parseNaturalLanguageMonitor(
      "Notify me when magnitude > 6 in California so I check USGS",
      "usgs",
    );
    expect(draft).not.toBeNull();
    expect(draft?.metric.source).toBe("usgs");
    expect(draft?.rule).toEqual({ kind: "threshold", above: 6 });
    expect(draft?.metric.filters).toEqual([{ column: "place", op: "contains", value: "California" }]);
    expect(draft?.decision).toBe("Check USGS");
  });

  it("parses percent change and anomaly descriptions", () => {
    const chg = parseNaturalLanguageMonitor("Alert when debt jumps 5%", "debt");
    expect(chg?.rule).toMatchObject({ kind: "change", pct: 5, direction: "up" });

    const anom = parseNaturalLanguageMonitor("Watch for unusual spikes in carbon", "ukcarbon");
    expect(anom?.rule.kind).toBe("anomaly");
  });
});

describe("Wave 6B — Dive expression & join-key suggesters (4.09)", () => {
  it("builds valid compileDiveExpr-checked formulas from natural language", () => {
    const cols = ["debt", "income", "state_name"];
    const pct = buildLocalDiveExpr("ratio of debt to income in percent", cols);
    expect(pct).not.toBeNull();
    expect(() => compileDiveExpr(pct!.expr, cols)).not.toThrow();
    expect(pct!.expr).toContain("100");

    const diff = buildLocalDiveExpr("difference between debt and income", cols);
    expect(diff).not.toBeNull();
    expect(() => compileDiveExpr(diff!.expr, cols)).not.toThrow();

    const logged = buildLocalDiveExpr("log of debt", cols);
    expect(logged).not.toBeNull();
    expect(() => compileDiveExpr(logged!.expr, cols)).not.toThrow();
  });

  it("ranks exact matches before alias and overlap matches in suggestJoinKeys", () => {
    const sugs = suggestJoinKeys(
      ["state_code", "record_date", "income"],
      ["state_name", "record_date", "debt"],
    );
    expect(sugs[0]).toMatchObject({ left: "record_date", right: "record_date", score: 100 });
    expect(sugs.some((s) => s.left === "state_code" && s.right === "state_name")).toBe(true);
  });
});

describe("Wave 6B — PWA manifest, deep links & gitignore hygiene (5.17, 5.18)", () => {
  it("includes all 6 supported formats, shortcuts, and file handlers in manifest", () => {
    const manifest = JSON.parse(readFileSync(resolve(ROOT, "public/manifest.webmanifest"), "utf8"));
    const accept: string[] = manifest.share_target.params.files[0].accept;
    for (const ext of [".csv", ".tsv", ".json", ".ndjson", ".parquet", ".xlsx"]) {
      expect(accept).toContain(ext);
    }
    expect(manifest.shortcuts.length).toBeGreaterThanOrEqual(3);
    expect(manifest.file_handlers.length).toBeGreaterThanOrEqual(1);
  });

  it("ships valid apple-app-site-association and assetlinks.json", () => {
    const aasa = JSON.parse(readFileSync(resolve(ROOT, "public/.well-known/apple-app-site-association"), "utf8"));
    expect(aasa.applinks.details[0].appIDs).toContain("WC44W2QVE4.com.loom.storyteller");

    const assetlinks = JSON.parse(readFileSync(resolve(ROOT, "public/.well-known/assetlinks.json"), "utf8"));
    expect(assetlinks[0].target.package_name).toBe("com.loom.storyteller");
  });

  it("keeps signing secrets gitignored", () => {
    const gi = readFileSync(resolve(ROOT, ".gitignore"), "utf8");
    expect(gi).toContain("keystore.properties");
    expect(gi).toContain("*.mobileprovision");
  });
});
