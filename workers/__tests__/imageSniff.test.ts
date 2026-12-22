import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { sniffImage, sniffImageType } from "../imageSniff";

const fx = (name: string) => new Uint8Array(readFileSync(resolve(__dirname, "fixtures", name)));

describe("sniffImage", () => {
  it.each([
    ["card-1200x627.jpg", "image/jpeg", 1200, 627],
    ["prog-64x40.jpg", "image/jpeg", 64, 40],
    ["figure-1600x1000.png", "image/png", 1600, 1000],
    ["lossy-64x40.webp", "image/webp", 64, 40],
    ["lossless-64x40.webp", "image/webp", 64, 40],
    ["alpha-70x30.webp", "image/webp", 70, 30],
  ])("%s → %s %dx%d", (name, type, width, height) => {
    expect(sniffImage(fx(name))).toEqual({ type, width, height });
  });

  it("knows the type of a truncated header but not its size", () => {
    const head = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(sniffImageType(head)).toBe("image/png");
    expect(sniffImage(head)).toBeNull();
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
  });

  it("rejects non-images", () => {
    expect(sniffImage(new TextEncoder().encode("<html>not an image</html>"))).toBeNull();
    expect(sniffImageType(new Uint8Array([]))).toBeNull();
  });
});
