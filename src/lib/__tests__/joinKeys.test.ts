import { describe, expect, it } from "vitest";
import {
  canonicalStateFips,
  canonicalCountryIso3,
  canonicalYear,
  canonicalMonth,
  canonicalDate,
  joinMatchRate,
  canonicalize,
} from "../joinKeys";

describe("canonicalStateFips", () => {
  it("resolves abbreviation", () => {
    expect(canonicalStateFips("CA")).toBe("06");
    expect(canonicalStateFips("NY")).toBe("36");
    expect(canonicalStateFips("tx")).toBe("48");
  });
  it("resolves FIPS", () => {
    expect(canonicalStateFips("06")).toBe("06");
    expect(canonicalStateFips("6")).toBe("06");
  });
  it("resolves full name", () => {
    expect(canonicalStateFips("California")).toBe("06");
    expect(canonicalStateFips("new york")).toBe("36");
    expect(canonicalStateFips("Puerto Rico")).toBe("72");
  });
  it("returns null for unknown", () => {
    expect(canonicalStateFips("XX")).toBeNull();
    expect(canonicalStateFips("")).toBeNull();
    expect(canonicalStateFips(null)).toBeNull();
  });
});

describe("canonicalCountryIso3", () => {
  it("passes through valid ISO-3", () => {
    expect(canonicalCountryIso3("USA")).toBe("USA");
    expect(canonicalCountryIso3("GBR")).toBe("GBR");
  });
  it("resolves ISO-2", () => {
    expect(canonicalCountryIso3("US")).toBe("USA");
    expect(canonicalCountryIso3("GB")).toBe("GBR");
    expect(canonicalCountryIso3("DE")).toBe("DEU");
  });
  it("resolves common names", () => {
    expect(canonicalCountryIso3("United States")).toBe("USA");
    expect(canonicalCountryIso3("uk")).toBe("GBR");
    expect(canonicalCountryIso3("Russia")).toBe("RUS");
    expect(canonicalCountryIso3("South Korea")).toBe("KOR");
    expect(canonicalCountryIso3("Czech Republic")).toBe("CZE");
  });
  it("returns null for unknown", () => {
    expect(canonicalCountryIso3("ZZZ")).toBeNull();
    expect(canonicalCountryIso3("")).toBeNull();
    expect(canonicalCountryIso3(null)).toBeNull();
  });
});

describe("canonicalYear", () => {
  it("extracts years", () => {
    expect(canonicalYear(2024)).toBe(2024);
    expect(canonicalYear("2020")).toBe(2020);
    expect(canonicalYear("2024-01-15")).toBe(2024);
    expect(canonicalYear("2024-06-01T00:00:00Z")).toBe(2024);
  });
  it("rejects out of range", () => {
    expect(canonicalYear(500)).toBeNull();
    expect(canonicalYear(null)).toBeNull();
  });
});

describe("canonicalMonth", () => {
  it("extracts from ISO date", () => {
    expect(canonicalMonth("2024-03-15")).toBe("2024-03");
    expect(canonicalMonth("2024-03-15T12:00:00Z")).toBe("2024-03");
  });
  it("returns null for garbage", () => {
    expect(canonicalMonth("nope")).toBeNull();
    expect(canonicalMonth(null)).toBeNull();
  });
});

describe("canonicalDate", () => {
  it("extracts YYYY-MM-DD", () => {
    expect(canonicalDate("2024-03-15")).toBe("2024-03-15");
    expect(canonicalDate("2024-03-15T12:00:00Z")).toBe("2024-03-15");
  });
});

describe("canonicalize dispatch", () => {
  it("dispatches to the right converter", () => {
    expect(canonicalize("state", "CA")).toBe("06");
    expect(canonicalize("country", "US")).toBe("USA");
    expect(canonicalize("year", 2020)).toBe(2020);
    expect(canonicalize("month", "2024-06-01")).toBe("2024-06");
    expect(canonicalize("date", "2024-06-15")).toBe("2024-06-15");
  });
});

describe("joinMatchRate", () => {
  it("reports full match for identical states", () => {
    const states = ["CA", "NY", "TX"];
    const r = joinMatchRate("state", states, states);
    expect(r.matchRate).toBe(1);
    expect(r.matched).toBe(3);
    expect(r.unmatchedSamples).toEqual([]);
  });

  it("reports partial match", () => {
    const left = ["CA", "NY"];
    const right = ["CA", "NY", "TX", "FL"];
    const r = joinMatchRate("state", left, right);
    expect(r.matched).toBe(2);
    expect(r.total).toBe(4);
    expect(r.matchRate).toBe(0.5);
    expect(r.unmatchedSamples.length).toBe(2);
  });

  it("matches country names against ISO codes", () => {
    const left = ["USA", "GBR", "DEU"];
    const right = ["United States", "uk", "Germany"];
    const r = joinMatchRate("country", left, right);
    expect(r.matched).toBe(3);
  });
});
