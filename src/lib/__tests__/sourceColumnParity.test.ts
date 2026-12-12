// =================================================================
// Wave B4 — registry ↔ Worker transform ↔ Rust SOURCE_SPECS columns
// =================================================================
// Text scans only (no network). One expect per column index on mismatch.
// =================================================================

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  RUST_COLUMNAR_FROM_WORKER_KINDS,
  RUST_EXTRA_ROW_PARSER_FN,
  WORKER_PARSER_EDGE_KINDS,
  WORKER_TRANSFORM_COLUMNS,
  rustSpecColumnsByKind,
} from "../sourceColumnContracts";
import { SOURCE_BY_KIND, SOURCE_DEFS, SOURCE_KINDS, type SourceKind } from "../sourceRegistry";

const ROOT = resolve(__dirname, "../../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");

const rustSources = read("src-tauri/src/sources.rs");
const rustExtra = read("src-tauri/src/sources_extra.rs");
const rustColsByKind = rustSpecColumnsByKind(rustSources);
const sourceParsers = read("src/lib/sourceParsers.ts");

function assertColumnList(
  kind: SourceKind,
  label: string,
  actual: readonly string[] | string[] | undefined,
  expected: readonly string[],
) {
  expect(actual, `${kind}: ${label} columns missing`).toBeDefined();
  const cols = actual!;
  expect(cols, `${kind}: ${label} column count`).toHaveLength(expected.length);
  expected.forEach((name, i) => {
    expect(cols[i], `${kind}: ${label}[${i}] ${name}`).toBe(name);
  });
}

describe("Wave B4 source column parity", () => {
  it("SOURCE_SPECS lists every registry kind (and no extras)", () => {
    expect([...rustColsByKind.keys()].sort()).toEqual([...SOURCE_KINDS].sort());
  });

  it("every kind is either a Worker columnar transform or a documented parseSourceRows edge", () => {
    const union = new Set<SourceKind>([
      ...Object.keys(WORKER_TRANSFORM_COLUMNS),
      ...WORKER_PARSER_EDGE_KINDS,
    ] as SourceKind[]);
    for (const k of SOURCE_KINDS) expect(union.has(k), `${k}: no Worker contract`).toBe(true);
    expect(union.size).toBe(SOURCE_KINDS.length);
  });

  describe.each(SOURCE_KINDS.map((k) => [k] as const))("%s", (kind) => {
    const registry = SOURCE_BY_KIND[kind].columns;
    const worker = WORKER_TRANSFORM_COLUMNS[kind];
    const rust = rustColsByKind.get(kind);

    it("registry matches Rust SOURCE_SPECS columns", () => {
      assertColumnList(kind, "Rust SOURCE_SPECS", rust, registry);
    });

    if (worker) {
      it("registry matches Worker transform column constant", () => {
        assertColumnList(kind, "Worker transform", worker, registry);
      });
    } else {
      it("Worker edge registers parseSourceRows parser", () => {
        expect(sourceParsers, `${kind}: parser map entry`).toMatch(new RegExp(`\\b${kind}:\\s*parse`));
      });
    }

    it("Rust sources mention kind in fetch dispatch", () => {
      // Some arms group kinds: `"bluesky" | "bgp" | "pokemon" | "met" =>`
      expect(rustSources, `${kind}: missing from sources.rs fetch_rows`).toMatch(
        new RegExp(`"${kind}"[^\\n]*=>`),
      );
    });
  });

  describe("sources_extra.rs row parsers", () => {
    it("exposes columnar_rows for Worker-fed desktop kinds", () => {
      expect(rustExtra).toContain("fn columnar_rows");
      for (const k of RUST_COLUMNAR_FROM_WORKER_KINDS) {
        expect(rustSources, `${k}: columnar desktop path`).toMatch(new RegExp(`"${k}"`));
        expect(WORKER_TRANSFORM_COLUMNS[k], `${k}: Worker columns`).toBeDefined();
      }
    });

    it.each(
      Object.entries(RUST_EXTRA_ROW_PARSER_FN).map(([k, fn]) => [k, fn] as const),
    )("%s has %s", (kind, fnName) => {
      expect(rustExtra, `${kind}: parser fn`).toContain(`fn ${fnName}`);
      const registry = SOURCE_BY_KIND[kind as SourceKind].columns;
      assertColumnList(kind as SourceKind, "Rust SOURCE_SPECS", rustColsByKind.get(kind as SourceKind), registry);
    });
  });
});

describe("Wave B4 inventory sanity", () => {
  it("SOURCE_DEFS columns align with SOURCE_BY_KIND", () => {
    for (const d of SOURCE_DEFS) {
      expect(SOURCE_BY_KIND[d.kind].columns, d.kind).toEqual(d.columns);
    }
  });
});