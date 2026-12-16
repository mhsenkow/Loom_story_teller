/**
 * QA (web ingest lane): edge inputs across browser ingest formats.
 */
import { afterEach, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { ingestWebBytes, parseJsonText, parseNdjsonText } from "../webIngest";
import { escapeCsvCell } from "../csvExport";

function xlsxBuffer(aoa: unknown[][]): ArrayBuffer {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
  return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

/** Excel stores dates as serial day numbers with a date number format. */
function dateCell(serial: number): XLSX.CellObject {
  return { t: "n", v: serial, z: "yyyy-mm-dd" };
}

describe("xlsx ingest", () => {
  const origTz = process.env.TZ;
  afterEach(() => {
    if (origTz === undefined) delete process.env.TZ;
    else process.env.TZ = origTz;
  });

  it("does not overflow the call stack on sheets with >150k rows", async () => {
    const aoa: unknown[][] = [["n"]];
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
    const pct = (v: number): XLSX.CellObject => ({ t: "n", v, z: "0.0%" });
    const usd = (v: number): XLSX.CellObject => ({ t: "n", v, z: '"$"#,##0.00' });
    const eur = (v: number): XLSX.CellObject => ({ t: "n", v, z: "[$€-407] #,##0.00" });
    const day = (v: number): XLSX.CellObject => ({ t: "n", v, z: "[$-409]mmmm d, yyyy" });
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
