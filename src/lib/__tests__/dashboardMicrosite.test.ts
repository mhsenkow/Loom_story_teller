import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildChartSharePageHtml,
  buildDashboardMicrositeHtml,
  buildMicrositeSlotsForDashboard,
  buildDashboardPublishPayload,
  dashboardAltText,
  dashboardCaption,
  formatMicrositeTimestamp,
  hasPublishableOgImage,
  LOOM_OG_IMG_TOKEN,
  shareCardBlurb,
} from "../dashboardMicrosite";
import { decodeChartLink } from "../chartLink";

describe("dashboardMicrosite HTML escaping", () => {
  it("escapes source labels in the footer data-sources line", () => {
    const html = buildDashboardMicrositeHtml({
      dashboardName: "Test",
      lastUpdatedMs: null,
      slots: [
        {
          label: "Chart",
          viewType: "chart",
          snapshotDataUrl: null,
          sourceLabel: `<script>alert(1)</script>.csv`,
        },
      ],
    });
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toMatch(/Data sources:<\/strong>\s*&lt;script&gt;/);
  });

  it("hasPublishableOgImage requires a data URL preview", () => {
    expect(hasPublishableOgImage(null)).toBe(false);
    expect(hasPublishableOgImage("https://example.com/x.png")).toBe(false);
    expect(hasPublishableOgImage("data:image/png;base64,abc")).toBe(true);
  });

  it("uses hosted og:image token for data URLs", () => {
    const html = buildDashboardMicrositeHtml({
      dashboardName: "Dash",
      lastUpdatedMs: Date.UTC(2026, 9, 7, 14, 5),
      ogImageDataUrl: "data:image/png;base64,abc",
      slots: [{ label: "A", viewType: "chart", snapshotDataUrl: null }],
    });
    expect(html).toContain(`og:image" content="${LOOM_OG_IMG_TOKEN}"`);
    expect(html).not.toContain("data:image/png");
  });

  it("formats timestamps with a time zone name", () => {
    const text = formatMicrositeTimestamp(Date.UTC(2026, 9, 7, 18, 5));
    expect(text.length).toBeGreaterThan(8);
    expect(text).toMatch(/2026/);
  });

  it("escapes dashboard name, slot labels, and caption (LOOM-487)", () => {
    const html = buildDashboardMicrositeHtml({
      dashboardName: `Evil "><img src=x onerror=alert(1)>`,
      caption: `<b>not bold</b>`,
      lastUpdatedMs: null,
      slots: [
        {
          label: `Label '"><svg/onload=alert(1)>`,
          viewType: "chart",
          snapshotDataUrl: null,
          sourceLabel: "safe.csv",
        },
      ],
    });
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain("&lt;b&gt;");
    expect(html).toContain("&quot;&gt;&lt;img");
    expect(html).toContain("&lt;svg");
  });

  it("writes a card blurb that does not repeat the title", () => {
    expect(shareCardBlurb("Correlation matrix", "Correlation matrix\nSeries that move together")).toBe(
      "Series that move together",
    );
    expect(shareCardBlurb("Bare", "")).toBe("Open the plot. The chart is the picture.");
  });

  it("escapes share page title and openUrl", () => {
    const html = buildChartSharePageHtml({
      title: `T "><script>`,
      caption: "c",
      imageDataUrl: "",
      openUrl: `https://loom.ibm.io/?q='"><script>`,
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("buildMicrositeSlotsForDashboard emits distinct per-slot URLs and snapshot tables", () => {
    const slots = buildMicrositeSlotsForDashboard(
      {
        chartViews: [
          {
            id: "cv-1",
            name: "First chart",
            filePath: "stream://usgs",
            fileName: "usgs",
            chart: { id: "c1", kind: "bar", title: "Mag", subtitle: "", score: 1, spec: {}, xField: "place", yField: "mag", colorField: null },
            visualOverrides: {},
            snapshotImageDataUrl: "data:image/png;base64,1",
          },
          {
            id: "cv-2",
            name: "Second chart",
            filePath: "stream://meteo",
            fileName: "meteo",
            chart: { id: "c2", kind: "line", title: "Temp", subtitle: "", score: 1, spec: {}, xField: "ts", yField: "temp_c", colorField: null },
            visualOverrides: {},
            snapshotImageDataUrl: "data:image/png;base64,2",
          },
        ],
        tableViews: [
          {
            id: "tv-1",
            name: "Saved table",
            visibleColumns: null,
            columnOrder: null,
            columnFilters: {},
            snapshotData: { columns: ["city", "val"], types: ["VARCHAR", "DOUBLE"], rows: [["NYC", 42]], total_rows: 1 },
          },
        ],
        queryViews: [],
        querySnapshots: [],
      },
      {
        slots: [
          { id: "s1", viewType: "chart", viewId: "cv-1", takeaway: "Quake note", colSpan: 2 },
          { id: "s2", viewType: "chart", viewId: "cv-2" },
          { id: "s3", viewType: "table", viewId: "tv-1" },
          { id: "s4", viewType: "kpi", viewId: "k1", kpiLabel: "Count", kpiValue: "99" },
        ],
      },
    );

    const url1 = slots[0]?.chartOpenUrl ?? "";
    const url2 = slots[1]?.chartOpenUrl ?? "";
    expect(url1).not.toBe(url2);
    expect(decodeChartLink(new URL(url1).hash)?.src).toBe("stream://usgs");
    expect(decodeChartLink(new URL(url2).hash)?.src).toBe("stream://meteo");
    expect(slots[0]?.takeaway).toBe("Quake note");
    expect(slots[0]?.colSpan).toBe(2);
    expect(slots[2]?.tableHtml).toContain("<td>NYC</td><td>42</td>");
    expect(slots[3]?.noteBody).toBe("Count: 99");
  });
});

vi.mock("../linkCard", () => ({
  renderDashboardCard: vi.fn(async (input: { tiles: unknown[] }) => ({
    dataUrl: `data:image/jpeg;base64,card${input.tiles.length}`,
    width: 1200,
    height: 627,
  })),
}));

describe("dashboard publish", () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";
  const state = {
    chartViews: [
      ...["Crimes by type", "Arrests by month", "Beats map"].map((name, i) => ({
        id: `c${i + 1}`,
        name,
        filePath: "stream://chicago_crime",
        fileName: "chicago.csv",
        chart: { id: `k${i}`, kind: "bar", title: name, subtitle: "", score: 1, spec: {}, xField: "primary_type", yField: null, colorField: null },
        visualOverrides: {},
        snapshotImageDataUrl: png,
      })),
    ],
    tableViews: [],
    queryViews: [],
    querySnapshots: [],
  } as never;
  const dashboard = {
    name: "Chicago crime story",
    lastRefreshedAt: Date.UTC(2026, 11, 1),
    slots: [
      { viewType: "chart", viewId: "c1", takeaway: "Theft leads every year" },
      { viewType: "chart", viewId: "c2" },
      { viewType: "note", viewId: "n1", noteBody: "Arrests trail reports." },
      { viewType: "chart", viewId: "c3" },
    ],
  } as never;

  afterEach(() => vi.unstubAllGlobals());

  it("captions from the dashboard's own words and lists its views in the alt", () => {
    const slots = buildMicrositeSlotsForDashboard(state, dashboard);
    expect(dashboardCaption("Chicago crime story", slots)).toBe("Arrests trail reports. Theft leads every year.");
    const alt = dashboardAltText("Chicago crime story", slots);
    expect(alt).toContain("3 views");
    expect(alt).toContain("Crimes by type");
  });

  it("omits og:image size meta unless the real size is known", () => {
    const base = { dashboardName: "D", lastUpdatedMs: null, ogImageDataUrl: png, slots: [{ label: "A", viewType: "chart", snapshotDataUrl: null }] };
    expect(buildDashboardMicrositeHtml(base)).not.toContain("og:image:width");
    const sized = buildDashboardMicrositeHtml({ ...base, ogImageSize: { width: 1200, height: 627 } });
    expect(sized).toContain(`og:image:width" content="1200"`);
    expect(sized).toContain("og:image:alt");
  });

  it("sends a structured story, a dashboard card, the first chart as figure and the rest as slides", async () => {
    class FakeImage {
      src = "";
      naturalWidth = 800;
      naturalHeight = 500;
      decode() {
        return Promise.resolve();
      }
    }
    vi.stubGlobal("Image", FakeImage);
    const payload = await buildDashboardPublishPayload({ state, dashboard, caption: "  My caption " });
    expect(payload).not.toBeNull();
    expect(payload!.story.title).toBe("Chicago crime story");
    expect(payload!.story.description).toBe("My caption");
    expect(payload!.story.openUrl).toContain("#chart=");
    expect(payload!.story.alt).toContain("dashboard of");
    expect(payload!.ogImageDataUrl).toBe("data:image/jpeg;base64,card3");
    expect(payload!.figImageDataUrl).toBe(png);
    expect(payload!.images.map((i) => i.alt)).toEqual(["Arrests by month", "Beats map"]);
    expect(payload!.images.every((i) => i.openUrl?.includes("#chart="))).toBe(true);
  });
});
