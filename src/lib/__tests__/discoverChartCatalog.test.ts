// Golden recipe identity for Discover story IDs.
import { describe, expect, it } from "vitest";
import { discoverRecipeId, discoverRecipeKey } from "../discoverChartCatalog";
import { enumerateDiscoverCharts } from "../discoverCandidates";
import { buildDiscoverStories } from "../discoverStories";
import type { ChartRecommendation } from "../recs/types";
import type { ColumnInfo, QueryResult } from "../queryTypes";

const meteoBar: ChartRecommendation = {
  id: "order-sensitive-ignore-me",
  kind: "bar",
  title: "Temperature by city",
  subtitle: "Avg",
  score: 88,
  spec: { mark: "bar" },
  xField: "city",
  yField: "temperature",
  colorField: null,
  yAggregate: "mean",
};

const meteoScatter: ChartRecommendation = {
  ...meteoBar,
  id: "also-ignored",
  kind: "scatter",
  xField: "wind_speed",
  yField: "pressure",
  yAggregate: undefined,
};

describe("discoverChartCatalog", () => {
  it("discoverRecipeId is stable golden base36 for fixed recipes", () => {
    expect(discoverRecipeKey(meteoBar)).toBe(
      '{"kind":"bar","xField":"city","yAggregate":"mean","yField":"temperature"}',
    );
    expect(discoverRecipeId(meteoBar)).toBe("39ofpr");
    expect(discoverRecipeId(meteoScatter)).toBe("1lbnp01");
    expect(discoverRecipeId({ ...meteoBar, title: "different title" })).toBe(
      discoverRecipeId(meteoBar),
    );
  });

  it("buildDiscoverStories sets story.id to discover-{kind}-{discoverRecipeId}", () => {
    const sample: QueryResult = {
      columns: ["city", "temperature", "wind_speed", "pressure"],
      types: ["VARCHAR", "DOUBLE", "DOUBLE", "DOUBLE"],
      rows: Array.from({ length: 48 }, (_, i) => [
        `City ${i % 6}`,
        10 + (i % 8),
        1 + (i % 12),
        990 + (i % 30),
      ]),
      total_rows: 48,
    };
    const stats: ColumnInfo[] = sample.columns.map((name, i) => ({
      name,
      data_type: sample.types[i]!,
      null_count: 0,
      distinct_count: new Set(sample.rows.map((r) => r[i])).size,
      min_value: sample.types[i] === "DOUBLE" ? "1" : null,
      max_value: sample.types[i] === "DOUBLE" ? "1000" : null,
    }));
    const base: ChartRecommendation = {
      id: "primary",
      kind: "bar",
      title: "Temperature",
      subtitle: "",
      score: 90,
      spec: {},
      xField: "city",
      yField: "temperature",
      colorField: null,
      yAggregate: "mean",
    };
    const candidates = enumerateDiscoverCharts(stats, [base], "meteo");
    const stories = buildDiscoverStories("meteo", stats, sample, candidates, 40);
    expect(stories.length).toBeGreaterThan(0);
    for (const story of stories) {
      expect(story.id).toBe(
        `discover-meteo-${discoverRecipeId(story.chart)}`,
      );
    }
    const barStory = stories.find(
      (s) =>
        s.chart.kind === "bar" &&
        s.chart.xField === "city" &&
        s.chart.yField === "temperature",
    );
    expect(barStory?.id).toBe(`discover-meteo-${discoverRecipeId(meteoBar)}`);
  });
});