// =================================================================
// webMemoryBudget — resident browser dataset caps (LOOM-079)
// =================================================================

import type { ColumnInfo, QueryResult } from "./store";

/** Soft cap on in-memory sample rows across inactive web files. */
export const WEB_MEMORY_MAX_CELLS = 4_000_000;
export const WEB_MEMORY_MAX_BYTES = 64 * 1024 * 1024;

export function estimateSampleBytes(sample: QueryResult): number {
  let bytes = 0;
  for (const row of sample.rows) {
    for (const cell of row) {
      if (cell == null) bytes += 1;
      else if (typeof cell === "number") bytes += 8;
      else bytes += String(cell).length * 2;
    }
  }
  return bytes + sample.columns.length * 32;
}

export function estimateSampleCells(sample: QueryResult): number {
  return sample.rows.length * Math.max(1, sample.columns.length);
}

export function shouldEvictWebSample(stats: {
  cells: number;
  bytes: number;
  activePath: string | null;
  path: string;
}): boolean {
  if (stats.path === stats.activePath) return false;
  return stats.cells > WEB_MEMORY_MAX_CELLS || stats.bytes > WEB_MEMORY_MAX_BYTES;
}

export type WebFileCacheEntry = { stats: ColumnInfo[]; sample: QueryResult };

/** Drop largest inactive samples when the in-memory web cache exceeds budget. */
export function trimWebFileCacheToBudget(
  cache: Record<string, WebFileCacheEntry>,
  activePath: string | null,
): Record<string, WebFileCacheEntry> {
  let cells = 0;
  let bytes = 0;
  for (const v of Object.values(cache)) {
    cells += estimateSampleCells(v.sample);
    bytes += estimateSampleBytes(v.sample);
  }
  if (cells <= WEB_MEMORY_MAX_CELLS && bytes <= WEB_MEMORY_MAX_BYTES) return cache;

  const scored = Object.entries(cache)
    .filter(([path]) => path !== activePath)
    .map(([path, v]) => ({
      path,
      cells: estimateSampleCells(v.sample),
      bytes: estimateSampleBytes(v.sample),
    }))
    .sort((a, b) => b.bytes - a.bytes || b.cells - a.cells);

  const next = { ...cache };
  for (const item of scored) {
    if (cells <= WEB_MEMORY_MAX_CELLS && bytes <= WEB_MEMORY_MAX_BYTES) break;
    delete next[item.path];
    cells -= item.cells;
    bytes -= item.bytes;
  }
  return next;
}
