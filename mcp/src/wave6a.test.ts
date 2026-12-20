import { describe, expect, it, vi } from "vitest";
import {
  listLiveFeedsResult,
  queryLiveFeedResult,
  searchOpenDataResult,
  whatsInterestingResult,
} from "./feeds";
import { buildChartResult } from "./tools";

describe("Wave 6A — MCP live feeds, catalog search, signals & SVG deep links (4.10–4.13)", () => {
  it("lists all live feeds and filters by semantic synonym query", () => {
    const all = listLiveFeedsResult({});
    expect(all.structuredContent.count).toBeGreaterThanOrEqual(60);

    const quakes = listLiveFeedsResult({ query: "quakes" });
    expect(quakes.structuredContent.feeds.some((f) => f.kind === "usgs")).toBe(true);
  });

  it("queries a live feed with filter, sort, and stateful #chart= URL", async () => {
    const fetcher = vi.fn(async () =>
      new Response(
        JSON.stringify({
          features: [
            { id: "q1", properties: { mag: 3.1, place: "Alaska", time: 1700000000000, url: "https://example.com/1", type: "earthquake" }, geometry: { coordinates: [-150, 62, 10] } },
            { id: "q2", properties: { mag: 6.4, place: "California", time: 1700000100000, url: "https://example.com/2", type: "earthquake" }, geometry: { coordinates: [-120, 36, 8] } },
            { id: "q3", properties: { mag: 4.8, place: "California", time: 1700000200000, url: "https://example.com/3", type: "earthquake" }, geometry: { coordinates: [-119, 35, 12] } },
          ],
        }),
        { status: 200 },
      ),
    );
    const res = await queryLiveFeedResult(
      { kind: "usgs", filterColumn: "place", filterValue: "california", sortColumn: "magnitude", sortDir: "desc", limit: 5 },
      fetcher,
    );
    expect("isError" in res).toBe(false);
    if ("structuredContent" in res && res.structuredContent) {
      const sc = res.structuredContent as { totalRows: number; rows: unknown[][]; loomUrl: string };
      expect(sc.totalRows).toBe(2);
      expect(sc.rows[0]?.[1]).toBe(6.4);
      expect(sc.loomUrl).toContain("#chart=");
    }
  });

  it("searches open data catalog including curated packs and feeds", () => {
    const res = searchOpenDataResult({ query: "quakes", limit: 10 });
    expect(res.structuredContent.count).toBeGreaterThan(0);
    expect(res.structuredContent.results.some((r) => r.ref === "feed:usgs")).toBe(true);
  });

  it("surfaces ranked live-feed signals in whats_interesting", async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes("/api/source/usgs")) {
        return new Response(
          JSON.stringify({
            features: [
              { id: "q1", properties: { mag: 6.9, place: "Japan", time: 1700000000000, url: "https://example.com/q1", type: "earthquake" }, geometry: { coordinates: [140, 36, 20] } },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    });
    const res = await whatsInterestingResult({ limit: 3 }, fetcher);
    expect(res.structuredContent.count).toBeGreaterThan(0);
    expect(res.structuredContent.findings[0]?.loomUrl).toContain("#chart=");
  });

  it("returns standalone SVG preview and stateful #chart= URL from build_chart", () => {
    const res = buildChartResult({
      csv: "region,sales\nNorth,420\nSouth,280\nWest,110\n",
      kind: "bar",
      xField: "region",
      yField: "sales",
      fileName: "sales.csv",
    });
    expect("isError" in res).toBe(false);
    if ("structuredContent" in res && res.structuredContent) {
      const sc = res.structuredContent as { loomUrl: string; chart: { svg: string; loomUrl: string } };
      expect(sc.loomUrl).toContain("#chart=");
      expect(sc.chart.loomUrl).toBe(sc.loomUrl);
      expect(sc.chart.svg.startsWith("<svg ")).toBe(true);
      expect(sc.chart.svg.endsWith("</svg>")).toBe(true);
      expect(sc.chart.svg).toContain("<rect ");
    }
  });
});
