import { describe, it, expect } from "vitest";
import { fitChartFrame, DEVICE_MAX_WIDTH } from "../chartViewport";

describe("fitChartFrame — fill fallback respects device cap", () => {
  it("mobile preview in a host slightly wider than 390px stays ≤ 390px", () => {
    // hostW after gutter = 420; maxW = 390 ≥ 0.9 × 420 → fill fallback branch.
    const f = fitChartFrame({ hostW: 444, hostH: 900, aspectId: "16:9", device: "mobile" });
    expect(f.aspectLocked).toBe(false);
    expect(f.width).toBeLessThanOrEqual(DEVICE_MAX_WIDTH.mobile);
  });

  it("auto device still fills the host in the fallback", () => {
    const f = fitChartFrame({ hostW: 444, hostH: 900, aspectId: "16:9", device: "auto" });
    expect(f.width).toBe(420);
  });
});
