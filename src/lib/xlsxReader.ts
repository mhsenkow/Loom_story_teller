// =================================================================
// xlsxReader — zero-dependency OOXML (.xlsx) reader
// =================================================================
// Replaces abandoned `xlsx@0.18.5` (Prototype Pollution / ReDoS CVEs).
// Uses native `DecompressionStream("deflate-raw")` (Node 20+, Chromium,
// Safari 16.4+, Firefox 113+) and a linear, non-recursive XML scanner
// so 160k+ row sheets parse without call-stack overflows.
// =================================================================

export interface XlsxSheetReadResult {
  sheetName: string;
  sheetNames: string[];
  date1904: boolean;
  header: string[];
  rows: (string | number | boolean | null)[][];
  columnUnits: (string | null)[];
  totalRows: number;
}

const MAX_ENTRY_BYTES = 128 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED = 256 * 1024 * 1024;

/** Built-in Excel date/time number format ids (ECMA-376 §18.8.30). */
const BUILTIN_DATE_NUM_FMT_IDS = new Set<number>([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58,
]);

const BUILTIN_NUM_FMTS: Record<number, string> = {
  0: "General",
  1: "0",
  2: "0.00",
  3: "#,##0",
  4: "#,##0.00",
  9: "0%",
  10: "0.00%",
  14: "m/d/yyyy",
  15: "d-mmm-yy",
  16: "d-mmm",
  17: "mmm-yy",
  18: "h:mm AM/PM",
  19: "h:mm:ss AM/PM",
  20: "h:mm",
  21: "h:mm:ss",
  22: "m/d/yyyy h:mm",
  45: "mm:ss",
  46: "[h]:mm:ss",
  47: "mmss.0",
};

interface ZipEntryMeta {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

const textDecoder = new TextDecoder("utf-8");

function readU16(v: DataView, off: number): number {
  return v.getUint16(off, true);
}

function readU32(v: DataView, off: number): number {
  return v.getUint32(off, true);
}

function parseZipDirectory(bytes: Uint8Array): Map<string, ZipEntryMeta> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const len = bytes.byteLength;
  const minEocd = 22;
  const maxComment = 65_535;
  const searchStart = Math.max(0, len - minEocd - maxComment);
  let eocdOff = -1;
  for (let i = len - minEocd; i >= searchStart; i--) {
    if (readU32(view, i) === 0x06054b50) {
      eocdOff = i;
      break;
    }
  }
  if (eocdOff < 0) throw new Error("Invalid XLSX archive: missing ZIP end-of-central-directory.");

  const cdCount = readU16(view, eocdOff + 10);
  const cdOffset = readU32(view, eocdOff + 16);
  const entries = new Map<string, ZipEntryMeta>();
  let off = cdOffset;
  let totalDeclared = 0;

  for (let i = 0; i < cdCount; i++) {
    if (off + 46 > len || readU32(view, off) !== 0x02014b50) {
      throw new Error("Invalid XLSX archive: corrupt central directory.");
    }
    const method = readU16(view, off + 10);
    const compressedSize = readU32(view, off + 20);
    const uncompressedSize = readU32(view, off + 24);
    const nameLen = readU16(view, off + 28);
    const extraLen = readU16(view, off + 30);
    const commentLen = readU16(view, off + 32);
    const localHeaderOffset = readU32(view, off + 42);
    const nameStart = off + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > len) throw new Error("Invalid XLSX archive: truncated entry name.");
    const name = textDecoder.decode(bytes.subarray(nameStart, nameEnd)).replace(/^\/+/, "");
    totalDeclared += uncompressedSize;
    if (uncompressedSize > MAX_ENTRY_BYTES || totalDeclared > MAX_TOTAL_UNCOMPRESSED) {
      throw new Error("XLSX archive exceeds safe decompression limits.");
    }
    entries.set(name, { name, method, compressedSize, uncompressedSize, localHeaderOffset });
    off = nameEnd + extraLen + commentLen;
  }
  return entries;
}

async function readZipEntryBytes(bytes: Uint8Array, entry: ZipEntryMeta): Promise<Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const lh = entry.localHeaderOffset;
  if (lh + 30 > bytes.byteLength || readU32(view, lh) !== 0x04034b50) {
    throw new Error(`Invalid XLSX entry header: ${entry.name}`);
  }
  const nameLen = readU16(view, lh + 26);
  const extraLen = readU16(view, lh + 28);
  const dataStart = lh + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > bytes.byteLength) {
    throw new Error(`Truncated XLSX entry: ${entry.name}`);
  }
  const raw = bytes.subarray(dataStart, dataEnd);
  if (entry.method === 0) return raw;
  if (entry.method !== 8) {
    throw new Error(`Unsupported ZIP compression method (${entry.method}) in ${entry.name}`);
  }

  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([raw.slice()]).stream().pipeThrough(ds);
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_ENTRY_BYTES) {
      await reader.cancel();
      throw new Error(`XLSX entry exceeds safe size limit: ${entry.name}`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const ch of chunks) {
    out.set(ch, pos);
    pos += ch.byteLength;
  }
  return out;
}

async function readZipEntryText(bytes: Uint8Array, entries: Map<string, ZipEntryMeta>, path: string): Promise<string | null> {
  const entry = entries.get(path);
  if (!entry) return null;
  return textDecoder.decode(await readZipEntryBytes(bytes, entry));
}

function unescapeXml(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_m, tok: string) => {
    if (tok === "amp") return "&";
    if (tok === "lt") return "<";
    if (tok === "gt") return ">";
    if (tok === "quot") return '"';
    if (tok === "apos") return "'";
    if (tok.startsWith("#x")) return String.fromCodePoint(parseInt(tok.slice(2), 16));
    if (tok.startsWith("#")) return String.fromCodePoint(parseInt(tok.slice(1), 10));
    return _m;
  });
}

function attrVal(attrs: string, name: string): string | undefined {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*"([^"]*)"`, "i");
  const m = re.exec(attrs);
  if (m) return unescapeXml(m[1]!);
  const re2 = new RegExp(`(?:^|\\s)${name}\\s*=\\s*'([^']*)'`, "i");
  const m2 = re2.exec(attrs);
  return m2 ? unescapeXml(m2[1]!) : undefined;
}

function parseWorkbookSheets(
  workbookXml: string,
  relsXml: string | null,
): { sheets: { name: string; target: string }[]; date1904: boolean } {
  const date1904 = /<(?:\w+:)?workbookPr[^>]*\bdate1904\s*=\s*"(?:1|true)"/i.test(workbookXml);
  const relMap = new Map<string, string>();
  if (relsXml) {
    const relRe = /<(?:\w+:)?Relationship\b([^>]*?)\/?>/g;
    let rm: RegExpExecArray | null;
    while ((rm = relRe.exec(relsXml))) {
      const id = attrVal(rm[1]!, "Id");
      const target = attrVal(rm[1]!, "Target");
      if (id && target) {
        const normalized = target.replace(/^\/+/, "");
        relMap.set(id, normalized.startsWith("xl/") ? normalized : `xl/${normalized}`);
      }
    }
  }

  const sheets: { name: string; target: string }[] = [];
  const sheetRe = /<(?:\w+:)?sheet\b([^>]*?)\/?>/g;
  let sm: RegExpExecArray | null;
  let idx = 1;
  while ((sm = sheetRe.exec(workbookXml))) {
    const name = attrVal(sm[1]!, "name") ?? `Sheet${idx}`;
    const rid = attrVal(sm[1]!, "r:id") ?? attrVal(sm[1]!, "id");
    const target = (rid && relMap.get(rid)) || `xl/worksheets/sheet${idx}.xml`;
    sheets.push({ name, target });
    idx++;
  }
  return { sheets, date1904 };
}

function parseSharedStrings(xml: string | null): string[] {
  if (!xml) return [];
  const out: string[] = [];
  const siRe = /<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g;
  const tRe = /<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g;
  let m: RegExpExecArray | null;
  while ((m = siRe.exec(xml))) {
    const inner = m[1]!;
    let s = "";
    tRe.lastIndex = 0;
    let tm: RegExpExecArray | null;
    while ((tm = tRe.exec(inner))) {
      s += unescapeXml(tm[1]!);
    }
    out.push(s);
  }
  return out;
}

function parseCellFormatCodes(stylesXml: string | null): string[] {
  if (!stylesXml) return [];
  const custom = new Map<number, string>();
  const nfRe = /<(?:\w+:)?numFmt\b([^>]*?)\/?>/g;
  let nm: RegExpExecArray | null;
  while ((nm = nfRe.exec(stylesXml))) {
    const idStr = attrVal(nm[1]!, "numFmtId");
    const code = attrVal(nm[1]!, "formatCode");
    if (idStr != null && code != null) custom.set(Number(idStr), code);
  }
  const cellXfsMatch = /<(?:\w+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:\w+:)?cellXfs>/i.exec(stylesXml);
  if (!cellXfsMatch) return [];
  const out: string[] = [];
  const xfRe = /<(?:\w+:)?xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/(?:\w+:)?xf>)/g;
  let xm: RegExpExecArray | null;
  while ((xm = xfRe.exec(cellXfsMatch[1]!))) {
    const id = Number(attrVal(xm[1]!, "numFmtId") ?? "0");
    out.push(custom.get(id) ?? BUILTIN_NUM_FMTS[id] ?? (BUILTIN_DATE_NUM_FMT_IDS.has(id) ? "m/d/yyyy" : ""));
  }
  return out;
}

/** True when an Excel number format code represents a date or time value. */
export function isExcelDateFormat(rawFmt: string): boolean {
  if (!rawFmt) return false;
  // Strip quoted literal text, escaped chars, and bracketed locale/color tokens (e.g. [$-409], [Red]).
  const stripped = rawFmt
    .replace(/"[^"]*"/g, "")
    .replace(/\\./g, "")
    .replace(/\[[^\]]*\]/g, "");
  if (!stripped) return false;
  // Reject General / pure numeric placeholders.
  if (/general/i.test(stripped)) return false;
  // Date/time tokens: y, m, d, h, s (avoiding standalone color/AMPM noise).
  return /(?:^|[^a-zA-Z])[ymdhsYMDHS]+(?:$|[^a-zA-Z])/.test(stripped);
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Timezone-free Excel serial number -> ISO-like calendar date/time string. */
export function formatExcelSerialDate(serial: number, date1904: boolean): string {
  const totalSeconds = Math.round(serial * 86_400);
  if (serial >= 0 && serial < 1) {
    const h = Math.floor(totalSeconds / 3600) % 24;
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
  }
  // Excel 1900 epoch starts at 1899-12-30 (accounting for Excel's fictional 1900-02-29);
  // 1904 epoch starts at 1904-01-01. All arithmetic in UTC so local TZ never shifts days.
  const epochMs = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const wholeDays = Math.floor(serial);
  const dayFractionSec = Math.round((serial - wholeDays) * 86_400);
  const d = new Date(epochMs + wholeDays * 86_400_000 + dayFractionSec * 1000);
  const dateStr = `${String(d.getUTCFullYear()).padStart(4, "0")}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const s = d.getUTCSeconds();
  return h === 0 && m === 0 && s === 0 ? dateStr : `${dateStr}T${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

function colRefToIndex(ref: string): number {
  let idx = 0;
  for (let i = 0; i < ref.length; i++) {
    const code = ref.charCodeAt(i);
    if (code >= 65 && code <= 90) idx = idx * 26 + (code - 64);
    else if (code >= 97 && code <= 122) idx = idx * 26 + (code - 96);
    else break;
  }
  return idx > 0 ? idx - 1 : 0;
}

function extractUnitFromFormat(rawFmt: string): string | null {
  if (!rawFmt || isExcelDateFormat(rawFmt)) return null;
  const fmt = rawFmt.replace(/\[\$-[0-9A-Fa-f]+\]/g, "");
  if (fmt.includes("%")) return "%";
  if (fmt.includes("€")) return "EUR";
  if (fmt.includes("£")) return "GBP";
  if (fmt.includes("$")) return "USD";
  return null;
}

export async function listXlsxSheetNames(buf: ArrayBuffer): Promise<string[]> {
  const bytes = new Uint8Array(buf);
  const entries = parseZipDirectory(bytes);
  const wbXml = await readZipEntryText(bytes, entries, "xl/workbook.xml");
  if (!wbXml) throw new Error("Invalid XLSX archive: missing xl/workbook.xml.");
  const relsXml = await readZipEntryText(bytes, entries, "xl/_rels/workbook.xml.rels");
  return parseWorkbookSheets(wbXml, relsXml).sheets.map((s) => s.name);
}

/**
 * Parse a single worksheet from an `.xlsx` buffer without external dependencies.
 * Uses linear index scanning (no `Math.max(...rows)` spread) so 160k+ row sheets stay fast and safe.
 */
export async function readXlsxSheet(
  buf: ArrayBuffer,
  sheetName?: string,
): Promise<XlsxSheetReadResult> {
  const bytes = new Uint8Array(buf);
  const entries = parseZipDirectory(bytes);
  const wbXml = await readZipEntryText(bytes, entries, "xl/workbook.xml");
  if (!wbXml) throw new Error("Invalid XLSX archive: missing xl/workbook.xml.");
  const relsXml = await readZipEntryText(bytes, entries, "xl/_rels/workbook.xml.rels");
  const { sheets, date1904 } = parseWorkbookSheets(wbXml, relsXml);
  const sheetNames = sheets.map((s) => s.name);
  if (!sheets.length) {
    return { sheetName: "", sheetNames: [], date1904, header: [], rows: [], columnUnits: [], totalRows: 0 };
  }
  const picked = (sheetName ? sheets.find((s) => s.name === sheetName) : undefined) ?? sheets[0]!;
  const [sharedXml, stylesXml, sheetXml] = await Promise.all([
    readZipEntryText(bytes, entries, "xl/sharedStrings.xml"),
    readZipEntryText(bytes, entries, "xl/styles.xml"),
    readZipEntryText(bytes, entries, picked.target),
  ]);
  if (!sheetXml) {
    return { sheetName: picked.name, sheetNames, date1904, header: [], rows: [], columnUnits: [], totalRows: 0 };
  }

  const sharedStrings = parseSharedStrings(sharedXml);
  const styleFmts = parseCellFormatCodes(stylesXml);

  const rawRows: (string | number | boolean | null)[][] = [];
  const unitVotes: { usd: number; eur: number; gbp: number; pct: number; checked: number }[] = [];
  let maxWidth = 0;

  const rowRe = /<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g;
  const cellRe = /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g;
  const vRe = /<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/;
  const tRe = /<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g;

  let rm: RegExpExecArray | null;
  let rowNum = 0;
  while ((rm = rowRe.exec(sheetXml))) {
    const rowBody = rm[1]!;
    const row: (string | number | boolean | null)[] = [];
    let autoCol = 0;
    cellRe.lastIndex = 0;
    let cm: RegExpExecArray | null;
    while ((cm = cellRe.exec(rowBody))) {
      const attrs = cm[1]!;
      const body = cm[2] ?? "";
      const ref = attrVal(attrs, "r");
      const col = ref ? colRefToIndex(ref) : autoCol;
      autoCol = col + 1;
      const type = attrVal(attrs, "t") ?? "";
      const styleIdx = Number(attrVal(attrs, "s") ?? "-1");
      const fmt = styleIdx >= 0 ? styleFmts[styleIdx] ?? "" : "";

      let val: string | number | boolean | null = null;
      if (type === "inlineStr") {
        let s = "";
        tRe.lastIndex = 0;
        let tm: RegExpExecArray | null;
        while ((tm = tRe.exec(body))) s += unescapeXml(tm[1]!);
        val = s;
      } else {
        const vm = vRe.exec(body);
        const rawV = vm ? unescapeXml(vm[1]!) : null;
        if (rawV != null) {
          if (type === "s") {
            const idx = Number(rawV);
            val = Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx]! : rawV;
          } else if (type === "b") {
            val = rawV === "1" || rawV.toLowerCase() === "true";
          } else if (type === "str" || type === "e") {
            val = rawV;
          } else {
            const n = Number(rawV);
            if (Number.isFinite(n)) {
              val = fmt && isExcelDateFormat(fmt) ? formatExcelSerialDate(n, date1904) : n;
            } else {
              val = rawV;
            }
          }
        }
      }

      if (rowNum > 0 && rowNum <= 40 && fmt) {
        while (unitVotes.length <= col) unitVotes.push({ usd: 0, eur: 0, gbp: 0, pct: 0, checked: 0 });
        const slot = unitVotes[col]!;
        slot.checked++;
        const u = extractUnitFromFormat(fmt);
        if (u === "%") slot.pct++;
        else if (u === "USD") slot.usd++;
        else if (u === "EUR") slot.eur++;
        else if (u === "GBP") slot.gbp++;
      }

      while (row.length < col) row.push(null);
      row[col] = val;
    }
    if (row.length > maxWidth) maxWidth = row.length;
    rawRows.push(row);
    rowNum++;
  }

  if (!rawRows.length) {
    return { sheetName: picked.name, sheetNames, date1904, header: [], rows: [], columnUnits: [], totalRows: 0 };
  }

  const headerRow = rawRows[0]!;
  const header = Array.from({ length: maxWidth }, (_, i) => (headerRow[i] == null ? "" : String(headerRow[i])));
  const columnUnits: (string | null)[] = header.map((_, c) => {
    const slot = unitVotes[c];
    if (!slot || slot.checked === 0) return null;
    const half = Math.max(1, Math.ceil(slot.checked * 0.5));
    if (slot.pct >= half) return "%";
    if (slot.usd >= half) return "USD";
    if (slot.eur >= half) return "EUR";
    if (slot.gbp >= half) return "GBP";
    return null;
  });
  const rows = rawRows.slice(1).map((r) => {
    if (r.length === maxWidth) return r;
    const padded = r.slice(0, maxWidth);
    while (padded.length < maxWidth) padded.push(null);
    return padded;
  });

  return {
    sheetName: picked.name,
    sheetNames,
    date1904,
    header,
    rows,
    columnUnits,
    totalRows: rows.length,
  };
}
