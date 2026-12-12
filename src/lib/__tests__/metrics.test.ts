import { describe, expect, it } from "vitest";
import {
  evaluateExpression,
  runMetric,
  metricToSql,
  metricToSqlForSources,
  disastersPerCapita,
  countryPerMillion,
  climateVsEconomy,
  co2PerGdp,
  covidVsLifeExpectancy,
  incomeVsDisasters,
  moneyDashboard,
} from "../metrics";
import { discoverMetricStories, type DiscoverStory } from "../discoverStories";
import type { QueryResult } from "../queryTypes";

describe("evaluateExpression", () => {
  it("evaluates simple arithmetic", () => {
    expect(evaluateExpression("a + b", { a: 3, b: 5 })).toBe(8);
    expect(evaluateExpression("a / b * 1000000", { a: 10, b: 100 })).toBe(100000);
  });
  it("respects standard operator precedence and parentheses", () => {
    expect(evaluateExpression("a + b * 2", { a: 3, b: 5 })).toBe(13);
    expect(evaluateExpression("(a + b) * 2", { a: 3, b: 5 })).toBe(16);
    expect(evaluateExpression("-a + b", { a: 3, b: 5 })).toBe(2);
  });
  it("returns null for divide by zero", () => {
    expect(evaluateExpression("a / b", { a: 10, b: 0 })).toBeNull();
  });
  it("returns null for missing vars", () => {
    expect(evaluateExpression("a / b", { a: 10 })).toBeNull();
  });
});

describe("metricToSql", () => {
  it("emits DuckDB CTEs with real source table names", () => {
    const def = {
      name: "Test",
      inputs: [
        {
          alias: "fema",
          column: null,
          agg: "count" as const,
          columns: ["state"],
          rows: [["CA"]],
          grainColumns: { state: "state" },
        },
        {
          alias: "states",
          column: "population",
          agg: "sum" as const,
          columns: ["state_abbr", "population"],
          rows: [["CA", 1]],
          grainColumns: { state: "state_abbr" },
        },
      ],
      grain: ["state" as const],
      expression: "fema / states",
    };
    const sql = metricToSqlForSources(def, { fema: "fema", states: "usafacts_states" });
    expect(sql).toContain('"fema_disasters"');
    expect(sql).toContain('"usafacts_states"');
    expect(sql).not.toContain("_table");
    expect(sql).toMatch(/fema\.val \/ states\.val/);
  });

  it("quotes custom table names from alias fallback", () => {
    const sql = metricToSql(
      {
        name: "x",
        inputs: [
          {
            alias: "a",
            column: "v",
            agg: "sum",
            columns: ["k", "v"],
            rows: [[1, 2]],
            grainColumns: { year: "k" },
          },
        ],
        grain: ["year"],
        expression: "a",
      },
      () => "loom_active",
    );
    expect(sql).toContain('"loom_active"');
  });
});

describe("runMetric", () => {
  it("computes a simple per-capita metric", () => {
    const result = runMetric({
      name: "Test",
      inputs: [
        {
          alias: "a",
          column: null,
          agg: "count",
          columns: ["state", "year"],
          rows: [
            ["CA", 2020], ["CA", 2020], ["CA", 2020],
            ["NY", 2020], ["NY", 2020],
            ["TX", 2021],
          ],
          grainColumns: { state: "state", year: "year" },
        },
        {
          alias: "b",
          column: "pop",
          agg: "sum",
          columns: ["state_abbr", "yr", "pop"],
          rows: [
            ["CA", 2020, 39_000_000],
            ["NY", 2020, 19_000_000],
            ["TX", 2021, 29_000_000],
          ],
          grainColumns: { state: "state_abbr", year: "yr" },
        },
      ],
      grain: ["state", "year"],
      expression: "a / b * 1000000",
    });
    expect(result.diagnostics.matched).toBe(3);
    expect(result.values.length).toBe(3);
    for (const v of result.values) {
      expect(v).not.toBeNull();
      expect(v).toBeGreaterThan(0);
    }
  });
});

describe("disastersPerCapita", () => {
  it("computes per-million correctly", () => {
    const fema = {
      columns: ["id", "disaster_number", "state", "declaration_type", "declaration_title", "incident_type", "declaration_date", "incident_begin", "fy_declared"],
      rows: [
        ["1", 1000, "CA", "DR", "Fire", "Fire", "2020-01-01", "2020-01-01", 2020],
        ["2", 1001, "CA", "DR", "Flood", "Flood", "2020-02-01", "2020-02-01", 2020],
        ["3", 1002, "NY", "DR", "Storm", "Storm", "2020-03-01", "2020-03-01", 2020],
      ],
    };
    const states = {
      columns: ["state_fips", "state_abbr", "state_name", "yr", "population", "median_household_income", "poverty_rate", "median_age", "unemployment_rate", "bachelors_or_higher_pct", "region", "real_median_income", "price_level", "rent_price_level", "income_local_usd", "real_personal_income_pc"],
      rows: [
        ["06", "CA", "California", 2020, 39_500_000, 80000, 11.0, 37.0, 5.0, 33.0, "West", 85000, 115, 130, 90000, 55000],
        ["36", "NY", "New York", 2020, 19_300_000, 72000, 13.0, 39.0, 6.0, 36.0, "Northeast", 76000, 115, 130, 80000, 60000],
      ],
    };
    const r = disastersPerCapita(fema, states);
    expect(r.rows.length).toBe(2);
    const ca = r.rows.find((x) => x.stateFips === "06");
    expect(ca).toBeDefined();
    expect(ca!.declarations).toBe(2);
    expect(ca!.perMillion).toBeCloseTo(2 / 39_500_000 * 1_000_000, 2);
    expect(r.matchRate).toBeGreaterThan(0.5);
  });
});

describe("countryPerMillion", () => {
  it("joins country data with population", () => {
    const data = {
      columns: ["country", "cases"],
      rows: [
        ["USA", 100_000_000],
        ["GBR", 24_000_000],
      ],
    };
    const pop = {
      columns: ["cca3", "population"],
      rows: [
        ["USA", 330_000_000],
        ["GBR", 67_000_000],
      ],
    };
    const r = countryPerMillion(data, "country", "cases", "sum", pop, "cca3", "population");
    expect(r.rows.length).toBe(2);
    expect(r.matchRate).toBe(1);
    const usa = r.rows.find((x) => x.countryIso3 === "USA");
    expect(usa!.perMillion).toBeCloseTo(100_000_000 / 330_000_000 * 1_000_000, 0);
  });
});

describe("climateVsEconomy", () => {
  it("joins by year with correlation note", () => {
    const climate = {
      columns: ["ts", "year", "month", "anomaly_c"],
      rows: [
        ["2020-01-01", 2020, 1, 1.1],
        ["2020-06-01", 2020, 6, 1.2],
        ["2021-01-01", 2021, 1, 1.0],
      ],
    };
    const nation = {
      columns: ["month", "yr", "unemployment_rate"],
      rows: [
        ["2020-01-01", 2020, 6.7],
        ["2020-06-01", 2020, 11.1],
        ["2021-01-01", 2021, 6.3],
      ],
    };
    const r = climateVsEconomy(climate, nation);
    expect(r.rows.length).toBeGreaterThanOrEqual(2);
    expect(r.note).toContain("Correlation");
  });
});

describe("moneyDashboard", () => {
  it("joins three feeds by month", () => {
    const nation = {
      columns: ["month", "yr", "unemployment_rate"],
      rows: [["2024-01-01", 2024, 3.7], ["2024-02-01", 2024, 3.9]],
    };
    const budget = {
      columns: ["month", "fy", "net_interest_b"],
      rows: [["2024-01-01", 2024, 80], ["2024-02-01", 2024, 82]],
    };
    const household = {
      columns: ["quarter", "yr", "card_delinquency_pct"],
      rows: [["2024-01-01", 2024, 3.2]],
    };
    const r = moneyDashboard(nation, budget, household);
    expect(r.rows.length).toBeGreaterThanOrEqual(2);
    const jan = r.rows.find((x) => x.month === "2024-01");
    expect(jan).toBeDefined();
    expect(jan!.unemploymentRate).toBe(3.7);
    expect(jan!.netInterestB).toBe(80);
  });
});

describe("incomeVsDisasters", () => {
  it("joins income with declarations per million by state FIPS", () => {
    const fema = {
      columns: ["id", "disaster_number", "state", "declaration_type", "declaration_title", "incident_type", "declaration_date", "incident_begin", "fy_declared"],
      rows: [
        ["1", 1, "CA", "DR", "A", "Fire", "2020-01-01", "2020-01-01", 2020],
        ["2", 2, "CA", "DR", "B", "Fire", "2020-02-01", "2020-02-01", 2020],
        ["3", 3, "NY", "DR", "C", "Storm", "2020-03-01", "2020-03-01", 2020],
      ],
    };
    const states = {
      columns: ["state_fips", "state_abbr", "state_name", "yr", "population", "median_household_income", "poverty_rate", "median_age", "unemployment_rate", "bachelors_or_higher_pct", "region", "real_median_income", "price_level", "rent_price_level", "income_local_usd", "real_personal_income_pc"],
      rows: [
        ["06", "CA", "California", 2020, 39_000_000, 80_000, 11, 37, 5, 33, "West", 85_000, 115, 130, 90_000, 55_000],
        ["36", "NY", "New York", 2020, 19_000_000, 70_000, 13, 39, 6, 36, "Northeast", 76_000, 115, 130, 80_000, 60_000],
      ],
    };
    const r = incomeVsDisasters(fema, states);
    expect(r.rows.length).toBe(2);
    expect(r.rows.find((x) => x.stateFips === "06")?.incomeUsd).toBe(80_000);
  });
});

describe("covidVsLifeExpectancy", () => {
  it("pairs deaths per million with life expectancy", () => {
    const covid = {
      columns: ["country", "cases", "today_cases", "deaths", "today_deaths", "recovered", "active", "cases_per_million", "deaths_per_million", "population", "continent"],
      rows: [
        ["United States", 1, 0, 1, 0, 0, 0, 0, 3000, 330_000_000, "North America"],
        ["Norway", 1, 0, 1, 0, 0, 0, 0, 50, 5_000_000, "Europe"],
      ],
    };
    const wb = {
      columns: ["country_code", "country_name", "yr", "gdp_usd", "gdp_per_capita", "population", "life_expectancy", "co2_per_capita"],
      rows: [
        ["USA", "United States", 2020, 1, 60_000, 330_000_000, 78.5, 15],
        ["NOR", "Norway", 2020, 1, 70_000, 5_000_000, 82.5, 8],
      ],
    };
    const r = covidVsLifeExpectancy(covid, wb);
    expect(r.rows.length).toBe(2);
    expect(r.matchRate).toBe(1);
  });
});

describe("co2PerGdp", () => {
  it("computes CO₂ per million dollars of GDP", () => {
    const wb = {
      columns: ["country_code", "country_name", "yr", "gdp_usd", "gdp_per_capita", "population", "life_expectancy", "co2_per_capita"],
      rows: [
        ["USA", "United States", 2020, 1e13, 50_000, 330_000_000, 78, 15],
        ["NOR", "Norway", 2020, 4e11, 80_000, 5_000_000, 82, 8],
      ],
    };
    const r = co2PerGdp(wb);
    expect(r.rows.length).toBe(2);
    const usa = r.rows.find((x) => x.countryIso3 === "USA");
    expect(usa!.tonnesPerUsd).toBeCloseTo(15 / 50_000 * 1_000_000, 2);
  });
});

describe("discoverMetricStories", () => {
  it("turns a FEMA × population join into a bar story", () => {
    const states = ["CA", "NY", "TX", "FL", "WA"];
    const femaCols = ["id", "disaster_number", "state", "declaration_type", "declaration_title", "incident_type", "declaration_date", "incident_begin", "fy_declared"];
    const stateCols = ["state_fips", "state_abbr", "state_name", "yr", "population", "median_household_income", "poverty_rate", "median_age", "unemployment_rate", "bachelors_or_higher_pct", "region", "real_median_income", "price_level", "rent_price_level", "income_local_usd", "real_personal_income_pc"];
    const donor = (kind: DiscoverStory["kind"], columns: string[], rows: QueryResult["rows"]): DiscoverStory => ({
      id: kind,
      kind,
      streamPath: `stream://${kind}`,
      fileName: kind,
      hook: kind,
      blurb: "",
      category: "United States",
      chartKind: "bar",
      chart: { id: "c", kind: "bar", title: kind, subtitle: "", score: 70, spec: {}, xField: columns[0]!, yField: "population", colorField: null },
      score: 70,
      stats: [],
      sample: { columns, types: columns.map(() => "VARCHAR"), rows, total_rows: rows.length },
    });
    const stories = discoverMetricStories([
      donor("fema", femaCols, states.map((st, i) => [String(i), i, st, "DR", "A", "Fire", "2020-01-01", "2020-01-01", 2020])),
      donor("usafacts_states", stateCols, states.map((st, i) => [String(i + 1).padStart(2, "0"), st, st, 2020, 1_000_000 * (i + 1), 1, 1, 1, 1, 1, "R", 1, 1, 1, 1, 1])),
    ]);
    const joined = stories.find((story) => story.id === "discover-metric-fema-capita");
    expect(joined?.chartKind).toBe("bar");
    expect(joined?.sample.rows.length).toBe(5);
    expect(joined?.blurb).toMatch(/not a more dangerous state/);
    expect(joined?.metricSourceKinds).toEqual(["fema", "usafacts_states"]);
  });
});
