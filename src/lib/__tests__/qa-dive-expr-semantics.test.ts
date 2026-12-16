import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compileDiveExpr } from "../diveExpr";

const cols = ["x", "s", "n", "ts"];
const ev = (src: string, row: unknown[] = [null, "hello", null, null]) => compileDiveExpr(src, cols).evaluate(row);

describe("diveExpr — IN / NOT IN null semantics (SQL three-valued logic)", () => {
  it("NOT IN with a NULL in the list and no match is NULL, not true", () => {
    expect(ev("2 NOT IN (1, NULL)")).toBeNull();
    expect(ev("2 NOT IN (1, n)")).toBeNull();
  });
  it("IN with a NULL in the list and no match is NULL, not false", () => {
    expect(ev("2 IN (1, NULL)")).toBeNull();
  });
  it("a match still wins over NULL list entries", () => {
    expect(ev("1 IN (NULL, 1)")).toBe(true);
    expect(ev("1 NOT IN (NULL, 1)")).toBe(false);
  });
  it("plain lists are unchanged", () => {
    expect(ev("2 NOT IN (1, 3)")).toBe(true);
    expect(ev("2 IN (1, 3)")).toBe(false);
  });
});

describe("diveExpr — round matches DuckDB (half away from zero)", () => {
  it("rounds negative halves away from zero", () => {
    expect(ev("round(-2.5)")).toBe(-3);
    expect(ev("round(-0.125, 2)")).toBe(-0.13);
    expect(ev("round(2.5)")).toBe(3);
  });
  it("never returns negative zero", () => {
    expect(Object.is(ev("round(-0.4)"), 0)).toBe(true);
  });
});

describe("diveExpr — substr start positions match DuckDB", () => {
  it("start 0 sits before the first character", () => {
    expect(ev("substr(s, 0, 2)")).toBe("h");
  });
  it("negative start counts from the end", () => {
    expect(ev("substr(s, -3)")).toBe("llo");
    expect(ev("substr(s, -3, 2)")).toBe("ll");
  });
  it("positive starts are unchanged", () => {
    expect(ev("substr(s, 2, 3)")).toBe("ell");
    expect(ev("substring(s, 1)")).toBe("hello");
    expect(ev("substr(s, 9)")).toBe("");
  });
});

describe("diveExpr — strftime %j across a DST change", () => {
  let prev: string | undefined;
  beforeEach(() => {
    prev = process.env.TZ;
    process.env.TZ = "America/New_York";
  });
  afterEach(() => {
    process.env.TZ = prev;
  });
  it("day-of-year just after midnight on a post-spring-forward day", () => {
    // 2026-03-08 is spring forward in New York; Mar 9 is day 68.
    expect(ev("strftime(ts, '%j')", [null, null, null, "2026-03-09 00:30:00"])).toBe("068");
    expect(ev("strftime(ts, '%j')", [null, null, null, "2026-01-01 00:00:00"])).toBe("001");
  });
});
