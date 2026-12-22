import { describe, it, expect } from "vitest";
import { renderOddChart } from "../../../oddCharts";
import type { HitTarget } from "../../../chartTooltip";

type Log = { calls: Record<string, number>; fonts: string[]; nums: number[]; texts: string[] };

function mockCtx(log: Log): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => {} };
  const state: Record<string, unknown> = { font: "10px sans-serif" };
  return new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "measureText") return (s: string) => ({ width: String(s).length * 6 });
        if (prop === "createLinearGradient" || prop === "createRadialGradient")
          return (...a: number[]) => {
            log.nums.push(...a);
            return gradient;
          };
        if (prop in state) return state[prop];
        return (...a: unknown[]) => {
          log.calls[prop] = (log.calls[prop] ?? 0) + 1;
          for (const v of a) if (typeof v === "number") log.nums.push(v);
          if (prop === "fillText") log.texts.push(String(a[0]));
          if (prop === "arc") expect(a[2] as number).toBeGreaterThanOrEqual(0);
        };
      },
      set(_t, prop: string, value) {
        if (prop === "font") log.fonts.push(String(value));
        state[prop] = value;
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
}

const columns = ["region", "group", "value", "other", "third", "longitude", "latitude", "when"];
const groups = ["Orion", "Lyra", "Cygnus"];
const rows: unknown[][] = Array.from({ length: 60 }, (_, i) => [
  `R${i % 5}`,
  groups[i % 3],
  10 + ((i * 37) % 90),
  5 + ((i * 13) % 40),
  1 + ((i * 7) % 9),
  0,
  0,
  "2024-01-01",
]);

function render(data: unknown[][], enc = [2, 3, 1, 4], opts: { mini?: boolean; dark?: boolean; alpha?: number } = {}) {
  const log: Log = { calls: {}, fonts: [], nums: [], texts: [] };
  const hits: HitTarget[] = [];
  const mini = !!opts.mini;
  const w = mini ? 180 : 640;
  const h = mini ? 120 : 420;
  renderOddChart(
    "constellation",
    mockCtx(log),
    data,
    columns,
    enc[0]!,
    enc[1]!,
    enc[2]!,
    enc[3]!,
    w,
    h,
    mini ? 6 : 56,
    {
      colors: ["#3366cc", "#dc3912", "#ff9900"],
      hits,
      axisFontSize: 16,
      themeBg: opts.dark ? "#0d1117" : "#ffffff",
      ...(opts.alpha != null ? { opacity: opts.alpha } : {}),
    },
    mini,
  );
  const msg = log.texts.find((t) => /^No numeric|need two numeric/i.test(t));
  return { log, hits, msg, w, h };
}

describe("constellation art chart", () => {
  for (const dark of [false, true]) {
    for (const mini of [false, true]) {
      it(`draws stars + hits (${dark ? "dark" : "light"}${mini ? ", mini" : ""})`, () => {
        const { log, hits, w, h } = render(rows, [2, 3, 1, 4], { mini, dark });
        expect((log.calls.fill ?? 0) + (log.calls.stroke ?? 0)).toBeGreaterThan(3);
        expect(hits.length).toBe(60);
        for (const t of hits) {
          expect(t.shape).toBe("circle");
          if (t.shape !== "circle") continue;
          expect(t.cx - t.r).toBeGreaterThanOrEqual(-2);
          expect(t.cy + t.r).toBeLessThanOrEqual(h + 2);
          expect(t.cx + t.r).toBeLessThanOrEqual(w + 2);
          expect(t.match[0]![0]).toBe(2);
          expect(t.match.some(([c]) => c === 1)).toBe(true);
        }
        for (const n of log.nums) expect(Number.isFinite(n)).toBe(true);
        if (!mini) {
          expect(log.calls.fillText ?? 0).toBeGreaterThan(3);
          for (const f of log.fonts) {
            const px = Number(/(\d+(?:\.\d+)?)px/.exec(f)?.[1] ?? 99);
            expect(px).toBeGreaterThanOrEqual(15);
          }
        }
      });
    }
  }

  it("works without a group or brightness field", () => {
    const { hits, log } = render(rows, [2, 3, -1, -1]);
    expect(hits.length).toBe(60);
    for (const t of hits) expect(t.match.length).toBe(1);
    for (const n of log.nums) expect(Number.isFinite(n)).toBe(true);
  });

  it("returns a message for missing fields and empty data", () => {
    for (const mini of [false, true]) {
      const missing = render(rows, [2, -1, 1, 4], { mini });
      expect(missing.hits.length).toBe(0);
      if (!mini) expect(missing.msg).toMatch(/numeric/i);
      expect(render([], [2, 3, 1, 4], { mini }).hits.length).toBe(0);
      expect(render([[null, null, null, null, null]], [2, 3, 1, 4], { mini }).hits.length).toBe(0);
    }
    expect(render([], [2, 3, 1, 4]).msg).toBeTruthy();
  });

  it("handles single, constant, zero, negative and partly-null data", () => {
    const cases: unknown[][][] = [
      [["a", "G", 5, 7, 1]],
      Array.from({ length: 6 }, () => ["a", "G", 3, 3, 3]),
      Array.from({ length: 6 }, () => ["a", "G", 0, 0, 0]),
      Array.from({ length: 6 }, (_, i) => ["a", "G", -i - 1, -2 * i, -i]),
      [["a", "G", 1, 2, null], ["b", "G", null, 2, 1], ["c", "H", 4, 5, 2]],
    ];
    for (const data of cases) {
      for (const mini of [false, true]) {
        const { hits, log, msg } = render(data, [2, 3, 1, 4], { mini });
        if (!mini) expect(msg).toBeUndefined();
        expect(hits.length).toBeGreaterThan(0);
        for (const n of log.nums) expect(Number.isFinite(n)).toBe(true);
      }
    }
  });

  it("is deterministic across repaints", () => {
    const a = render(rows).log.nums;
    const b = render(rows).log.nums;
    expect(a).toEqual(b);
  });

  it("caps very large inputs and stays fast", () => {
    const big = Array.from({ length: 5000 }, (_, i) => ["r", `G${i % 7}`, (i * 31) % 997, (i * 17) % 389, i % 50]);
    const t0 = performance.now();
    const { hits } = render(big);
    expect(performance.now() - t0).toBeLessThan(1500);
    expect(hits.length).toBeLessThanOrEqual(2000);
    expect(hits.length).toBeGreaterThan(0);
  });
});
