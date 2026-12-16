// QA (discover lane): every column a feed hook reads must exist in that feed's registry schema.
// A hook that names a missing column silently falls back to its generic copy forever.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DISCOVER_HOOKS } from "../discoverHooks";
import { SOURCE_BY_KIND, type SourceKind } from "../sourceRegistry";

const source = readFileSync(join(__dirname, "..", "discoverHooks.ts"), "utf8");

function hookBodies(): Map<string, string> {
  const out = new Map<string, string>();
  const re = /function (hook_[a-z0-9_]+)\s*\(/g;
  const starts: { name: string; at: number }[] = [];
  for (let m = re.exec(source); m; m = re.exec(source)) starts.push({ name: m[1]!, at: m.index });
  starts.forEach((s, i) => out.set(s.name, source.slice(s.at, starts[i + 1]?.at ?? source.length)));
  return out;
}

describe("discover hooks read real columns", () => {
  it("every literal column passed to a sample helper exists in the feed table", () => {
    const bodies = hookBodies();
    const table = source.slice(source.indexOf("export const DISCOVER_HOOKS"));
    const missing: string[] = [];
    let checked = 0;
    for (const kind of Object.keys(DISCOVER_HOOKS)) {
      if (kind === "wiki") continue;
      const fnName = new RegExp(`"?${kind}"?:\\s*(hook_[a-z0-9_]+)`).exec(table)?.[1];
      if (!fnName) continue;
      const body = bodies.get(fnName) ?? "";
      const cols = SOURCE_BY_KIND[kind as SourceKind].columns;
      const used = new Set<string>();
      const helper = /\b(?:numAt|strAt|maxFiniteAt|topValue|colIndex|detectEventCount|monthlySeries)\(\s*sample\s*,([^)]*)\)/g;
      for (let m = helper.exec(body); m; m = helper.exec(body))
        for (const lit of m[1]!.matchAll(/"([a-z_0-9]+)"/g)) used.add(lit[1]!);
      checked += used.size;
      for (const col of used) if (!cols.includes(col)) missing.push(`${kind}.${col} (${fnName})`);
    }
    expect(checked).toBeGreaterThan(60);
    expect(missing).toEqual([]);
  });
});

describe("discoverHookFor score band", () => {
  it("keeps a curated table's hook score finite when its chart score is missing", async () => {
    const { discoverHookFor } = await import("../discoverHooks");
    const sample = { columns: ["x", "y"], types: ["VARCHAR", "DOUBLE"], rows: [["a", 1]], total_rows: 1 };
    const chart = { id: "c", kind: "bar", xField: "x", yField: "y", title: "T", subtitle: "S" } as never;
    const result = discoverHookFor("pack:owid-co2-per-capita" as never, sample as never, chart);
    expect(Number.isFinite(result.score)).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(99);
  });
});
