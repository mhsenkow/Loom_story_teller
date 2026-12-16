/**
 * QA (geocube lane): canonical join-key edge cases.
 */
import { describe, it, expect, afterEach } from "vitest";
import { canonicalYear, canonicalDate, canonicalCountryIso3, joinMatchRate } from "../joinKeys";

describe("canonicalYear", () => {
  it("does not slice a 4-digit prefix out of longer numbers", () => {
    // Number(12345) is out of range; the ISO-prefix regex used to return 1234.
    expect(canonicalYear("12345")).toBeNull();
    expect(canonicalYear("199999")).toBeNull();
    expect(canonicalYear("2024abc")).toBeNull();
  });

  it("still reads ISO dates, timestamps, and compact YYYYMM / YYYYMMDD", () => {
    expect(canonicalYear("2024")).toBe(2024);
    expect(canonicalYear("2024-01-15")).toBe(2024);
    expect(canonicalYear("2024-01-15T10:00:00Z")).toBe(2024);
    expect(canonicalYear("2024-03")).toBe(2024);
    expect(canonicalYear("202403")).toBe(2024);
    expect(canonicalYear("20240315")).toBe(2024);
    expect(canonicalYear(" 1999 ")).toBe(1999);
    expect(canonicalYear("1999.0")).toBe(1999);
    expect(canonicalYear(2024)).toBe(2024);
  });
});

describe("canonicalDate", () => {
  const savedTz = process.env.TZ;
  afterEach(() => {
    if (savedTz === undefined) delete process.env.TZ;
    else process.env.TZ = savedTz;
  });

  it("keeps the written calendar day for zone-less dates east of UTC", () => {
    process.env.TZ = "Asia/Tokyo";
    // Local-midnight parse → toISOString() used to roll back to Jan 1.
    expect(canonicalDate("Jan 2, 2024")).toBe("2024-01-02");
    expect(canonicalDate("01/02/2024")).toBe("2024-01-02");
  });

  it("keeps the written calendar day for zone-less dates west of UTC", () => {
    process.env.TZ = "America/Los_Angeles";
    expect(canonicalDate("Jan 2, 2024 23:30")).toBe("2024-01-02");
  });

  it("keeps UTC-parsed and explicitly zoned forms on their UTC day", () => {
    process.env.TZ = "America/Los_Angeles";
    expect(canonicalDate("2024-01")).toBe("2024-01-01");
    expect(canonicalDate("Tue, 02 Jan 2024 10:00:00 GMT")).toBe("2024-01-02");
    process.env.TZ = "Asia/Tokyo";
    expect(canonicalDate("01-02-2024")).toBe("2024-01-02");
  });

  it("does not invent dates from small bare numbers", () => {
    // V8 parses "5" as 2001-05-01 and "32" as 2032-01-01.
    expect(canonicalDate("5")).toBeNull();
    expect(canonicalDate(12)).toBeNull();
    expect(canonicalDate("32")).toBeNull();
  });

  it("still passes ISO prefixes through unchanged", () => {
    expect(canonicalDate("2024-01-15")).toBe("2024-01-15");
    expect(canonicalDate("2024-01-15T23:59:00-05:00")).toBe("2024-01-15");
  });
});

describe("canonicalCountryIso3", () => {
  it("accepts every ISO-3 that a name alias produces, so both sides of a join meet", () => {
    expect(canonicalCountryIso3("Hong Kong")).toBe("HKG");
    expect(canonicalCountryIso3("HKG")).toBe("HKG");
    expect(joinMatchRate("country", ["Hong Kong"], ["HKG"]).matched).toBe(1);
  });
});
