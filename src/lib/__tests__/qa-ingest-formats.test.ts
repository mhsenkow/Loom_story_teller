/**
 * QA (web ingest lane): edge inputs across browser ingest formats.
 */
import { afterEach, describe, expect, it } from "vitest";
import { buildZip } from "../zipStore";
import { ingestWebBytes, parseJsonText, parseNdjsonText } from "../webIngest";
import { escapeCsvCell } from "../csvExport";

type CellSpec = string | number | { v: number; z: string };

function xmlEsc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function colLetter(c: number): string {
  let n = c + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Synthesize a minimal valid OOXML .xlsx archive using buildZip (zero SheetJS dependency). */
function xlsxBuffer(aoa: CellSpec[][]): ArrayBuffer {
  const numFmts: string[] = [];
  const xfFmtIdx = new Map<string, number>();
  const styleFor = (z: string): number => {
    let idx = xfFmtIdx.get(z);
    if (idx === undefined) {
      idx = numFmts.length + 1; // 0 = General
      numFmts.push(z);
      xfFmtIdx.set(z, idx);
    }
    return idx;
  };

  const rowsXml: string[] = [];
  for (let r = 0; r < aoa.length; r++) {
    const row = aoa[r]!;
    const cells: string[] = [];
    for (let c = 0; c < row.length; c++) {
      const cell = row[c]!;
      const ref = `${colLetter(c)}${r + 1}`;
      if (typeof cell === "string") {
        cells.push(`<c r="${ref}" t="inlineStr"><is><t>${xmlEsc(cell)}</t></is></c>`);
      } else if (typeof cell === "number") {
        cells.push(`<c r="${ref}"><v>${cell}</v></c>`);
      } else {
        const s = styleFor(cell.z);
        cells.push(`<c r="${ref}" s="${s}"><v>${cell.v}</v></c>`);
      }
    }
    rowsXml.push(`<row r="${r + 1}">${cells.join("")}</row>`);
  }

  const numFmtsXml = numFmts
    .map((code, i) => `<numFmt numFmtId="${164 + i}" formatCode="${xmlEsc(code)}"/>`)
    .join("");
  const cellXfsXml = [
    `<xf numFmtId="0"/>`,
    ...numFmts.map((_, i) => `<xf numFmtId="${164 + i}"/>`),
  ].join("");

  const enc = new TextEncoder();
  const zip = buildZip([
    {
      name: "xl/workbook.xml",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
    },
    {
      name: "xl/styles.xml",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="${numFmts.length}">${numFmtsXml}</numFmts><cellXfs count="${numFmts.length + 1}">${cellXfsXml}</cellXfs></styleSheet>`,
      ),
    },
    {
      name: "xl/worksheets/sheet1.xml",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml.join("")}</sheetData></worksheet>`,
      ),
    },
  ]);
  return zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
}

function dateCell(serial: number): CellSpec {
  return { v: serial, z: "yyyy-mm-dd" };
}

describe("xlsx ingest", () => {
  const origTz = process.env.TZ;
  afterEach(() => {
    if (origTz === undefined) delete process.env.TZ;
    else process.env.TZ = origTz;
  });

  it("does not overflow the call stack on sheets with >150k rows", async () => {
    const aoa: CellSpec[][] = [["n"]];
    for (let i = 0; i < 160_000; i++) aoa.push([i]);
    const buf = xlsxBuffer(aoa);
    const { inspect } = await ingestWebBytes("big.xlsx", { buffer: buf });
    expect(inspect.sample.columns).toEqual(["n"]);
    expect(inspect.sample.total_rows).toBe(160_000);
  }, 60_000);

  it("keeps Excel calendar dates on the same day east of UTC", async () => {
    process.env.TZ = "Asia/Tokyo";
    const buf = xlsxBuffer([
      ["day", "v"],
      [dateCell(45306), 1],
      [dateCell(45307), 2],
    ]);
    const { inspect } = await ingestWebBytes("dates.xlsx", { buffer: buf });
    const col = inspect.sample.columns.indexOf("day");
    const days = inspect.sample.rows.map((r) => String(r[col]).slice(0, 10));
    expect(days).toEqual(["2024-01-15", "2024-01-16"]);
  });

  it("keeps Excel calendar dates on the same day west of UTC", async () => {
    process.env.TZ = "America/Los_Angeles";
    const buf = xlsxBuffer([
      ["day", "v"],
      [dateCell(45477), 1],
      [dateCell(45477.5626736111), 2],
    ]);
    const { inspect } = await ingestWebBytes("dates.xlsx", { buffer: buf });
    const col = inspect.sample.columns.indexOf("day");
    expect(String(inspect.sample.rows[0]![col]).slice(0, 10)).toBe("2024-07-04");
    expect(String(inspect.sample.rows[1]![col])).toMatch(/^2024-07-04[T ]13:30:15/);
  });
});

describe("xlsx number-format units", () => {
  it("reads currency / percent units from Excel cell formats", async () => {
    const pct = (v: number): CellSpec => ({ v, z: "0.0%" });
    const usd = (v: number): CellSpec => ({ v, z: '"$"#,##0.00' });
    const eur = (v: number): CellSpec => ({ v, z: "[$€-407] #,##0.00" });
    const day = (v: number): CellSpec => ({ v, z: "[$-409]mmmm d, yyyy" });
    const buf = xlsxBuffer([
      ["rate", "price", "eu_price", "day"],
      [pct(0.12), usd(3.5), eur(4), day(45306)],
      [pct(0.2), usd(7.25), eur(5), day(45307)],
    ]);
    const { inspect } = await ingestWebBytes("units.xlsx", { buffer: buf });
    const unit = (name: string) => inspect.stats.find((s) => s.name === name)?.unit ?? null;
    expect(unit("rate")).toBe("%");
    expect(unit("price")).toBe("USD");
    expect(unit("eu_price")).toBe("EUR");
    expect(unit("day")).not.toBe("USD");
    const dayCol = inspect.sample.columns.indexOf("day");
    expect(inspect.sample.rows[0]![dayCol]).toBe("2024-01-15");
  });
});

describe("JSON ingest with stray null entries", () => {
  it("array-of-arrays with a null row does not crash", () => {
    const { sample } = parseJsonText(JSON.stringify([["a", "b"], [1, 2], null, [3, 4]]));
    expect(sample.columns).toEqual(["a", "b"]);
    expect(sample.rows).toContainEqual([1, 2]);
    expect(sample.rows).toContainEqual([3, 4]);
  });

  it("array-of-objects with a null element keeps object columns", () => {
    const { sample } = parseJsonText(JSON.stringify([{ a: 1, b: "x" }, null, { a: 2, b: "y" }]));
    expect(sample.columns).toEqual(["a", "b"]);
    expect(sample.rows).toEqual([
      [1, "x"],
      [2, "y"],
    ]);
  });
});

describe("NDJSON strict mode errors", () => {
  it("reports a non-object line once (no duplicated prefix)", () => {
    expect(() => parseNdjsonText('{"a":1}\n[1,2]\n', "strict")).toThrowError(
      /^NDJSON line 2: expected a JSON object$/,
    );
  });
});

describe("TSV ingest honors the declared delimiter", () => {
  it("splits on tabs even when the header has more commas than tabs", async () => {
    const text = "Name\tAddress, City, State\nAda\t1 Main St, Springfield, IL\n";
    const { inspect } = await ingestWebBytes("people.tsv", { text });
    expect(inspect.sample.columns).toEqual(["Name", "Address, City, State"]);
    expect(inspect.sample.rows[0]).toEqual(["Ada", "1 Main St, Springfield, IL"]);
  });

  it("single-column TSV with commas in values stays one column", async () => {
    const text = "label\na, b\nc, d\n";
    const { inspect } = await ingestWebBytes("labels.tab", { text });
    expect(inspect.sample.columns).toEqual(["label"]);
    expect(inspect.sample.rows.map((r) => r[0])).toEqual(["a, b", "c, d"]);
  });
});

describe("CSV export of non-finite numbers", () => {
  it("does not formula-prefix -Infinity / NaN numeric cells", () => {
    expect(escapeCsvCell(Number.NEGATIVE_INFINITY)).toBe("-Infinity");
    expect(escapeCsvCell(Number.POSITIVE_INFINITY)).toBe("Infinity");
    expect(escapeCsvCell(Number.NaN)).toBe("NaN");
  });
});
