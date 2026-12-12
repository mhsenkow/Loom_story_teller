// applyEncodingLocks and shuffle lock merge behavior.
import { describe, expect, it } from "vitest";
import { applyEncodingLocks, type RandomEncoding } from "../random";

const drawn: RandomEncoding = {
  xField: "drawn_x",
  yField: "drawn_y",
  colorField: "drawn_color",
  sizeField: "drawn_size",
  zField: "drawn_z",
  rowField: "facet_a",
  topN: 15,
};

const keep: RandomEncoding = {
  xField: "keep_x",
  yField: "keep_y",
  colorField: "keep_color",
  sizeField: "keep_size",
  zField: "keep_z",
  timeWindowField: "ts",
  timeWindow: "30d",
};

describe("applyEncodingLocks", () => {
  it("returns the draw when locks or keep are missing", () => {
    expect(applyEncodingLocks(drawn, undefined, keep)).toBe(drawn);
    expect(applyEncodingLocks(drawn, { x: true }, undefined)).toBe(drawn);
  });

  it("keeps pinned channels and still reshuffles extras", () => {
    const enc = applyEncodingLocks(drawn, { x: true, color: true, z: true }, keep);
    expect(enc.xField).toBe("keep_x");
    expect(enc.colorField).toBe("keep_color");
    expect(enc.zField).toBe("keep_z");
    expect(enc.yField).toBe("drawn_y");
    expect(enc.sizeField).toBe("drawn_size");
    expect(enc.rowField).toBe("facet_a");
    expect(enc.topN).toBe(15);
    expect(enc.timeWindowField).toBe("ts");
    expect(enc.timeWindow).toBe("30d");
  });

  it("honors explicit null on locked optional channels", () => {
    const enc = applyEncodingLocks(
      drawn,
      { y: true, size: true },
      { ...keep, yField: null, sizeField: null },
    );
    expect(enc.yField).toBeNull();
    expect(enc.sizeField).toBeNull();
    expect(enc.xField).toBe("drawn_x");
  });
});