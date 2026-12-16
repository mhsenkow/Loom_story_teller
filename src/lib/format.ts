// =================================================================
// Loom — Formatting Utilities
// =================================================================
// Human-readable formatting for file sizes, row counts, etc.
// =================================================================

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return "—";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const sign = bytes < 0 ? "-" : "";
  const abs = Math.abs(bytes);
  // Clamp: sub-byte values stay in B, anything past TB stays in TB (no "undefined" unit).
  let i = Math.max(0, Math.min(units.length - 1, Math.floor(Math.log(abs) / Math.log(1024))));
  // 1023.97 KB rounds to "1024.0 KB" — promote to the next unit instead.
  if (i < units.length - 1 && Number((abs / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)) >= 1024) i += 1;
  const val = abs / Math.pow(1024, i);
  return `${sign}${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

const compactNumber = new Intl.NumberFormat("en", {
  notation: "compact",
  compactDisplay: "short",
  maximumFractionDigits: 1,
});

export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (Math.abs(n) < 1000) return n.toLocaleString();
  const sign = n < 0 ? "-" : "";
  const compact = compactNumber.format(Math.abs(n));
  return sign + compact.replace(/\.0(?=[KMBT])/, "");
}

export function truncate(s: string, len: number): string {
  return s.length > len ? s.slice(0, len - 1) + "\u2026" : s;
}

export function extensionIcon(ext: string): string {
  switch (ext) {
    case "parquet": return "PQ";
    case "csv": return "CSV";
    case "tsv":
    case "tab": return "TSV";
    case "json": return "JSON";
    case "ndjson": return "NDJSON";
    case "jsonl": return "JSONL";
    case "xlsx": return "XLSX";
    case "sqlite": return "SQLite";
    default: return ext.toUpperCase().slice(0, 6) || "?";
  }
}
