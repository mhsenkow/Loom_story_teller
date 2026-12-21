// =================================================================
// Loom — Cross-feed metrics engine (pure TS)
// =================================================================
// Aggregate inputs to a shared grain, join on canonical keys,
// evaluate a formula over the joined row. Desktop SQL via metricToSql.
// =================================================================

import type { JoinRole } from "./sourceRegistry";
import { SOURCE_TABLES } from "./diveSource";
import { canonicalize } from "./joinKeys";
import type { QueryResult } from "./queryTypes";

export type AggFn = "count" | "sum" | "mean" | "min" | "max";

export interface MetricInput {
  alias: string;
  /** Column to aggregate (null ⇒ count rows). */
  column: string | null;
  agg: AggFn;
  /** Rows as columnar arrays: { columns, rows }. */
  columns: string[];
  rows: unknown[][];
  /** Which column holds values for each grain role. */
  grainColumns: Partial<Record<JoinRole, string>>;
}

export interface MetricDef {
  name: string;
  inputs: MetricInput[];
  grain: JoinRole[];
  /** Expression over input aliases: e.g. "a / b * 1000000". */
  expression: string;
}

export interface MetricResult {
  grainKeys: string[][];
  values: (number | null)[];
  inputAggregates: Map<string, Map<string, number>>;
  diagnostics: MetricDiagnostics;
}

export interface MetricDiagnostics {
  matched: number;
  unmatched: number;
  droppedInputRows: Record<string, number>;
}

function colIdx(columns: string[], name: string): number {
  return columns.indexOf(name);
}

function aggregate(agg: AggFn, values: number[]): number {
  if (values.length === 0) return 0;
  switch (agg) {
    case "count": return values.length;
    case "sum": return values.reduce((a, b) => a + b, 0);
    case "mean": return values.reduce((a, b) => a + b, 0) / values.length;
    case "min": return Math.min(...values);
    case "max": return Math.max(...values);
  }
}

function grainKey(grain: JoinRole[], row: unknown[], columns: string[], grainColumns: Partial<Record<JoinRole, string>>): string | null {
  const parts: string[] = [];
  for (const role of grain) {
    const col = grainColumns[role];
    if (!col) return null;
    const idx = colIdx(columns, col);
    if (idx < 0) return null;
    const canon = canonicalize(role, row[idx]);
    if (canon == null) return null;
    parts.push(String(canon));
  }
  return parts.join("|");
}

/**
 * Aggregate an input's rows at the given grain, returning a map of
 * grainKey → aggregated value.
 */
function aggregateInput(
  input: MetricInput,
  grain: JoinRole[],
): { byKey: Map<string, number>; dropped: number } {
  const groups = new Map<string, number[]>();
  let dropped = 0;
  for (const row of input.rows) {
    const key = grainKey(grain, row, input.columns, input.grainColumns);
    if (!key) { dropped++; continue; }
    const valIdx = input.column ? colIdx(input.columns, input.column) : -1;
    const val = input.column
      ? (valIdx >= 0 ? Number(row[valIdx]) : NaN)
      : 1;
    if (!Number.isFinite(val)) { dropped++; continue; }
    let arr = groups.get(key);
    if (!arr) { arr = []; groups.set(key, arr); }
    arr.push(val);
  }
  const byKey = new Map<string, number>();
  for (const [k, vals] of groups) {
    byKey.set(k, aggregate(input.agg, vals));
  }
  return { byKey, dropped };
}

/**
 * Evaluate an arithmetic expression like "a + b * 2" or "(a - b) / c * 100"
 * using standard operator precedence (* / before + -, parentheses, unary -).
 */
export function evaluateExpression(expr: string, vars: Record<string, number>): number | null {
  const tokens = expr.match(/[a-zA-Z_]\w*|[+\-*/()]|\d+(\.\d+)?([eE][+\-]?\d+)?/g);
  if (!tokens || tokens.length === 0) return null;
  // Reject unrecognized stray characters (other than whitespace).
  if (expr.replace(/[a-zA-Z_]\w*|[+\-*/()]|\d+(\.\d+)?([eE][+\-]?\d+)?|\s+/g, "").length > 0) {
    return null;
  }
  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpr(): number {
    let left = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = consume();
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseUnary();
    while (peek() === "*" || peek() === "/") {
      const op = consume();
      const right = parseUnary();
      if (op === "*") left *= right;
      else left = right !== 0 ? left / right : NaN;
    }
    return left;
  }

  function parseUnary(): number {
    if (peek() === "+") { consume(); return parseUnary(); }
    if (peek() === "-") { consume(); return -parseUnary(); }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const tok = peek();
    if (tok == null) return NaN;
    if (tok === "(") {
      consume();
      const inner = parseExpr();
      if (consume() !== ")") return NaN;
      return inner;
    }
    consume();
    if (/^[a-zA-Z_]/.test(tok)) {
      return Object.prototype.hasOwnProperty.call(vars, tok) ? vars[tok]! : NaN;
    }
    return Number(tok);
  }

  const out = parseExpr();
  if (pos !== tokens.length || !Number.isFinite(out)) return null;
  return out;
}

/** Run a metric definition and return the result with diagnostics. */
export function runMetric(def: MetricDef): MetricResult {
  const inputAggs = new Map<string, Map<string, number>>();
  const diagnostics: MetricDiagnostics = { matched: 0, unmatched: 0, droppedInputRows: {} };

  for (const input of def.inputs) {
    const { byKey, dropped } = aggregateInput(input, def.grain);
    inputAggs.set(input.alias, byKey);
    diagnostics.droppedInputRows[input.alias] = dropped;
  }

  const allKeys = new Set<string>();
  for (const m of inputAggs.values()) {
    for (const k of m.keys()) allKeys.add(k);
  }

  const grainKeys: string[][] = [];
  const values: (number | null)[] = [];

  for (const key of [...allKeys].sort()) {
    const vars: Record<string, number> = {};
    let allPresent = true;
    for (const input of def.inputs) {
      const v = inputAggs.get(input.alias)?.get(key);
      if (v == null) { allPresent = false; break; }
      vars[input.alias] = v;
    }
    if (!allPresent) {
      diagnostics.unmatched++;
      continue;
    }
    diagnostics.matched++;
    grainKeys.push(key.split("|"));
    values.push(evaluateExpression(def.expression, vars));
  }

  return { grainKeys, values, inputAggregates: inputAggs, diagnostics };
}

/**
 * Emit DuckDB SQL for a metric (CTE per input, then JOIN).
 * Pass `tableForAlias` to bind each input alias to a real relation name;
 * otherwise aliases are quoted as `"alias"` (caller wraps as views).
 */
export function metricToSql(
  def: MetricDef,
  tableForAlias?: (alias: string) => string,
): string {
  const tableName = (alias: string) => {
    const t = tableForAlias?.(alias)?.trim();
    if (t) return t.includes('"') || t.includes(".") ? t : `"${t.replace(/"/g, '""')}"`;
    return `"${alias.replace(/"/g, '""')}"`;
  };
  const ctes: string[] = [];
  for (const input of def.inputs) {
    const grainCols = def.grain
      .map((role) => input.grainColumns[role])
      .filter((c): c is string => c != null);
    const aggExpr = input.column
      ? `${input.agg.toUpperCase()}("${input.column}")`
      : "COUNT(*)";
    ctes.push(
      `${input.alias} AS (\n  SELECT ${grainCols.map((c) => `"${c}"`).join(", ")}, ${aggExpr} AS val\n  FROM ${tableName(input.alias)}\n  GROUP BY ${grainCols.map((c) => `"${c}"`).join(", ")}\n)`,
    );
  }
  const joinClauses: string[] = [];
  const first = def.inputs[0]!;
  for (let i = 1; i < def.inputs.length; i++) {
    const other = def.inputs[i]!;
    const ons = def.grain
      .map((role) => {
        const lc = first.grainColumns[role];
        const rc = other.grainColumns[role];
        return lc && rc ? `${first.alias}."${lc}" = ${other.alias}."${rc}"` : null;
      })
      .filter(Boolean)
      .join(" AND ");
    joinClauses.push(`JOIN ${other.alias} ON ${ons}`);
  }
  const exprSql = def.expression.replace(
    /\b([a-zA-Z_]\w*)\b/g,
    (m) => def.inputs.some((i) => i.alias === m) ? `${m}.val` : m,
  );
  return `WITH\n${ctes.join(",\n")}\nSELECT ${first.alias}.*, ${exprSql} AS metric\nFROM ${first.alias}\n${joinClauses.join("\n")}`;
}

/** DuckDB poll-source table for a feed kind (desktop Query / Dive). */
export function metricDuckDbTable(kind: string): string {
  return SOURCE_TABLES[kind] ?? kind;
}

/** metricToSql with aliases bound to real DuckDB source tables. */
export function metricToSqlForSources(
  def: MetricDef,
  kindByAlias: Record<string, string>,
): string {
  return metricToSql(def, (alias) => metricDuckDbTable(kindByAlias[alias] ?? alias));
}

/** Grain-level overlap diagnostics for a canonical combination preview. */
export function combinationGrainOverlap(
  left: { columns: string[]; rows: unknown[][] },
  right: { columns: string[]; rows: unknown[][] },
  leftKey: string,
  rightKey: string,
  role: JoinRole,
): MetricDiagnostics {
  const grain: JoinRole[] = [role];
  const grainCols: Partial<Record<JoinRole, string>> = { [role]: leftKey };
  const grainColsR: Partial<Record<JoinRole, string>> = { [role]: rightKey };
  return runMetric({
    name: "Join overlap",
    inputs: [
      {
        alias: "left",
        column: null,
        agg: "count",
        columns: left.columns,
        rows: left.rows,
        grainColumns: grainCols,
      },
      {
        alias: "right",
        column: null,
        agg: "count",
        columns: right.columns,
        rows: right.rows,
        grainColumns: grainColsR,
      },
    ],
    grain,
    expression: "left",
  }).diagnostics;
}

// ---- Item 97: Disasters per capita helper ----

export interface DisastersPerCapitaRow {
  stateFips: string;
  year: number;
  declarations: number;
  population: number;
  perMillion: number;
}

/**
 * Join FEMA declarations with USAFacts state population.
 * Returns declarations per 1 million residents by state and year.
 */
export function disastersPerCapita(
  femaRows: { columns: string[]; rows: unknown[][] },
  stateRows: { columns: string[]; rows: unknown[][] },
): { rows: DisastersPerCapitaRow[]; matchRate: number; unmatchedStates: string[] } {
  const result = runMetric({
    name: "Disasters per capita",
    inputs: [
      {
        alias: "a",
        column: null,
        agg: "count",
        columns: femaRows.columns,
        rows: femaRows.rows,
        grainColumns: { state: "state", year: "fy_declared" },
      },
      {
        alias: "b",
        column: "population",
        agg: "sum",
        columns: stateRows.columns,
        rows: stateRows.rows,
        grainColumns: { state: "state_abbr", year: "yr" },
      },
    ],
    grain: ["state", "year"],
    expression: "a / b * 1000000",
  });
  const rows: DisastersPerCapitaRow[] = [];
  for (let i = 0; i < result.grainKeys.length; i++) {
    const [fips, yr] = result.grainKeys[i]!;
    const v = result.values[i];
    if (v == null || !fips || !yr) continue;
    rows.push({
      stateFips: fips,
      year: Number(yr),
      declarations: result.inputAggregates.get("a")?.get(`${fips}|${yr}`) ?? 0,
      population: result.inputAggregates.get("b")?.get(`${fips}|${yr}`) ?? 0,
      perMillion: v,
    });
  }
  const unmatched: string[] = [];
  const leftKeys = result.inputAggregates.get("a");
  const rightKeys = result.inputAggregates.get("b");
  if (leftKeys && rightKeys) {
    for (const k of leftKeys.keys()) {
      if (!rightKeys.has(k) && unmatched.length < 5) unmatched.push(k);
    }
  }
  return {
    rows,
    matchRate: result.diagnostics.matched / Math.max(1, result.diagnostics.matched + result.diagnostics.unmatched),
    unmatchedStates: unmatched,
  };
}

// ---- Item 98: Country per-million helper ----

export interface CountryPerMillionRow {
  countryIso3: string;
  value: number;
  population: number;
  perMillion: number;
}

/**
 * Generic per-million: join any country-level count feed with a population feed.
 */
export function countryPerMillion(
  dataRows: { columns: string[]; rows: unknown[][] },
  dataCountryCol: string,
  dataMeasureCol: string | null,
  dataAgg: AggFn,
  popRows: { columns: string[]; rows: unknown[][] },
  popCountryCol: string,
  popCol: string,
): { rows: CountryPerMillionRow[]; matchRate: number } {
  const result = runMetric({
    name: "Per million",
    inputs: [
      {
        alias: "a",
        column: dataMeasureCol,
        agg: dataAgg,
        columns: dataRows.columns,
        rows: dataRows.rows,
        grainColumns: { country: dataCountryCol },
      },
      {
        alias: "b",
        column: popCol,
        agg: "sum",
        columns: popRows.columns,
        rows: popRows.rows,
        grainColumns: { country: popCountryCol },
      },
    ],
    grain: ["country"],
    expression: "a / b * 1000000",
  });
  const rows: CountryPerMillionRow[] = [];
  for (let i = 0; i < result.grainKeys.length; i++) {
    const [iso3] = result.grainKeys[i]!;
    const v = result.values[i];
    if (v == null || !iso3) continue;
    rows.push({
      countryIso3: iso3,
      value: result.inputAggregates.get("a")?.get(iso3) ?? 0,
      population: result.inputAggregates.get("b")?.get(iso3) ?? 0,
      perMillion: v,
    });
  }
  return {
    rows,
    matchRate: result.diagnostics.matched / Math.max(1, result.diagnostics.matched + result.diagnostics.unmatched),
  };
}

// ---- Item 99: Climate × economy by year ----

export interface ClimateEconomyRow {
  year: number;
  anomalyC: number;
  unemploymentRate: number;
}

/**
 * Join global temperature anomaly with US unemployment by year.
 * ⚠ Correlation ≠ causation — both series trend over time.
 */
export function climateVsEconomy(
  climateRows: { columns: string[]; rows: unknown[][] },
  nationRows: { columns: string[]; rows: unknown[][] },
): { rows: ClimateEconomyRow[]; matchRate: number; note: string } {
  const result = runMetric({
    name: "Climate vs economy",
    inputs: [
      {
        alias: "a",
        column: "anomaly_c",
        agg: "mean",
        columns: climateRows.columns,
        rows: climateRows.rows,
        grainColumns: { year: "year" },
      },
      {
        alias: "b",
        column: "unemployment_rate",
        agg: "mean",
        columns: nationRows.columns,
        rows: nationRows.rows,
        grainColumns: { year: "yr" },
      },
    ],
    grain: ["year"],
    expression: "a",
  });
  const bAgg = runMetric({
    name: "Economy only",
    inputs: [{
      alias: "b",
      column: "unemployment_rate",
      agg: "mean",
      columns: nationRows.columns,
      rows: nationRows.rows,
      grainColumns: { year: "yr" },
    }],
    grain: ["year"],
    expression: "b",
  });
  const bByYear = new Map<string, number>();
  for (let i = 0; i < bAgg.grainKeys.length; i++) {
    const v = bAgg.values[i];
    if (v != null) bByYear.set(bAgg.grainKeys[i]![0]!, v);
  }
  const rows: ClimateEconomyRow[] = [];
  for (let i = 0; i < result.grainKeys.length; i++) {
    const [yr] = result.grainKeys[i]!;
    const anomaly = result.values[i];
    const unemp = yr ? bByYear.get(yr) : undefined;
    if (anomaly == null || unemp == null || !yr) continue;
    rows.push({ year: Number(yr), anomalyC: anomaly, unemploymentRate: unemp });
  }
  return {
    rows,
    matchRate: result.diagnostics.matched / Math.max(1, result.diagnostics.matched + result.diagnostics.unmatched),
    note: "Correlation ≠ causation: both warming and unemployment trend over time for unrelated reasons.",
  };
}

// ---- Item 100: Money dashboard helper ----

export interface MoneyDashboardRow {
  month: string;
  unemploymentRate: number | null;
  netInterestB: number | null;
  cardDelinquencyPct: number | null;
}

/**
 * Join nation + budget + household by month for a "money dashboard".
 */
export function moneyDashboard(
  nationRows: { columns: string[]; rows: unknown[][] },
  budgetRows: { columns: string[]; rows: unknown[][] },
  householdRows: { columns: string[]; rows: unknown[][] },
): { rows: MoneyDashboardRow[]; matchRate: number } {
  const parseOptionalNum = (v: unknown): number | null => {
    if (v == null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const nationByMonth = new Map<string, number | null>();
  const nMonthIdx = nationRows.columns.indexOf("month");
  const nUrIdx = nationRows.columns.indexOf("unemployment_rate");
  for (const row of nationRows.rows) {
    const m = canonicalize("month", row[nMonthIdx]);
    if (!m) continue;
    nationByMonth.set(String(m), parseOptionalNum(row[nUrIdx]));
  }
  const budgetByMonth = new Map<string, number | null>();
  const bMonthIdx = budgetRows.columns.indexOf("month");
  const bNiIdx = budgetRows.columns.indexOf("net_interest_b");
  for (const row of budgetRows.rows) {
    const m = canonicalize("month", row[bMonthIdx]);
    if (!m) continue;
    budgetByMonth.set(String(m), parseOptionalNum(row[bNiIdx]));
  }
  const hhByMonth = new Map<string, number | null>();
  const hQIdx = householdRows.columns.indexOf("quarter");
  const hCdIdx = householdRows.columns.indexOf("card_delinquency_pct");
  for (const row of householdRows.rows) {
    const m = canonicalize("month", row[hQIdx]);
    if (!m) continue;
    hhByMonth.set(String(m), parseOptionalNum(row[hCdIdx]));
  }
  const allMonths = new Set([...nationByMonth.keys(), ...budgetByMonth.keys(), ...hhByMonth.keys()]);
  let matched = 0;
  const rows: MoneyDashboardRow[] = [];
  for (const m of [...allMonths].sort()) {
    const n = nationByMonth.get(m) ?? null;
    const b = budgetByMonth.get(m) ?? null;
    const h = hhByMonth.get(m) ?? null;
    if (n != null || b != null || h != null) matched++;
    rows.push({
      month: m,
      unemploymentRate: n,
      netInterestB: b,
      cardDelinquencyPct: h,
    });
  }
  return {
    rows,
    matchRate: matched / Math.max(1, allMonths.size),
  };
}

// ---- Cross-feed metric helpers (Discover Pass IV) ----

export interface IncomeVsDisastersRow {
  stateFips: string;
  incomeUsd: number;
  perMillion: number;
}

/** State income vs disaster declarations per million (latest shared fiscal year). */
export function incomeVsDisasters(
  femaRows: { columns: string[]; rows: unknown[][] },
  stateRows: { columns: string[]; rows: unknown[][] },
): { rows: IncomeVsDisastersRow[]; matchRate: number; year: number } {
  const joined = disastersPerCapita(femaRows, stateRows);
  if (!joined.rows.length) return { rows: [], matchRate: 0, year: 0 };
  const year = joined.rows.reduce((m, r) => Math.max(m, r.year), 0);
  const incomeByKey = new Map<string, number>();
  const stateIdx = stateRows.columns.indexOf("state_abbr");
  const yrIdx = stateRows.columns.indexOf("yr");
  const incIdx = stateRows.columns.indexOf("median_household_income");
  for (const row of stateRows.rows) {
    if (Number(row[yrIdx]) !== year) continue;
    const fips = canonicalize("state", row[stateIdx]);
    if (fips == null || incIdx < 0) continue;
    const inc = Number(row[incIdx]);
    if (!Number.isFinite(inc) || inc <= 0) continue;
    incomeByKey.set(String(fips), inc);
  }
  const rows: IncomeVsDisastersRow[] = [];
  for (const r of joined.rows) {
    if (r.year !== year || r.population <= 0) continue;
    const inc = incomeByKey.get(r.stateFips);
    if (inc == null || !Number.isFinite(r.perMillion)) continue;
    rows.push({ stateFips: r.stateFips, incomeUsd: inc, perMillion: r.perMillion });
  }
  return {
    rows,
    matchRate: joined.matchRate,
    year,
  };
}

export interface CovidLifeRow {
  countryIso3: string;
  deathsPerMillion: number;
  lifeExpectancy: number;
}

/** COVID deaths per million vs World Bank life expectancy (latest WB year per country). */
export function covidVsLifeExpectancy(
  covidRows: { columns: string[]; rows: unknown[][] },
  wbRows: { columns: string[]; rows: unknown[][] },
): { rows: CovidLifeRow[]; matchRate: number } {
  const ccIdx = wbRows.columns.indexOf("country_code");
  const yrIdx = wbRows.columns.indexOf("yr");
  const lifeIdx = wbRows.columns.indexOf("life_expectancy");
  const lifeByCountry = new Map<string, { yr: number; life: number }>();
  for (const row of wbRows.rows) {
    const iso = canonicalize("country", row[ccIdx]);
    const yr = Number(row[yrIdx]);
    const life = Number(row[lifeIdx]);
    if (iso == null || !Number.isFinite(yr) || !Number.isFinite(life)) continue;
    const key = String(iso);
    const prev = lifeByCountry.get(key);
    if (prev && prev.yr >= yr) continue;
    lifeByCountry.set(key, { yr, life });
  }
  const deathsIdx = covidRows.columns.indexOf("deaths_per_million");
  const countryIdx = covidRows.columns.indexOf("country");
  const rows: CovidLifeRow[] = [];
  let matched = 0;
  let unmatched = 0;
  for (const row of covidRows.rows) {
    const iso = canonicalize("country", row[countryIdx]);
    const deaths = Number(row[deathsIdx]);
    if (iso == null || !Number.isFinite(deaths)) {
      unmatched++;
      continue;
    }
    const life = lifeByCountry.get(String(iso))?.life;
    if (life == null || !Number.isFinite(life)) {
      unmatched++;
      continue;
    }
    matched++;
    rows.push({ countryIso3: String(iso), deathsPerMillion: deaths, lifeExpectancy: life });
  }
  return {
    rows,
    matchRate: matched / Math.max(1, matched + unmatched),
  };
}

export interface Co2PerGdpRow {
  countryIso3: string;
  year: number;
  tonnesPerUsd: number;
}

/** Tonnes CO₂ per USD of GDP (World Bank wide table: co2 per capita ÷ GDP per capita). */
export function co2PerGdp(
  wbRows: { columns: string[]; rows: unknown[][] },
): { rows: Co2PerGdpRow[]; matchRate: number } {
  const result = runMetric({
    name: "CO2 per GDP",
    inputs: [
      {
        alias: "co2",
        column: "co2_per_capita",
        agg: "mean",
        columns: wbRows.columns,
        rows: wbRows.rows,
        grainColumns: { country: "country_code", year: "yr" },
      },
      {
        alias: "gdp",
        column: "gdp_per_capita",
        agg: "mean",
        columns: wbRows.columns,
        rows: wbRows.rows,
        grainColumns: { country: "country_code", year: "yr" },
      },
    ],
    grain: ["country", "year"],
    expression: "co2 / gdp",
  });
  const rows: Co2PerGdpRow[] = [];
  for (let i = 0; i < result.grainKeys.length; i++) {
    const [iso3, yr] = result.grainKeys[i]!;
    const v = result.values[i];
    if (!iso3 || !yr || v == null || !Number.isFinite(v) || v <= 0) continue;
    rows.push({ countryIso3: iso3, year: Number(yr), tonnesPerUsd: v * 1_000_000 });
  }
  return {
    rows,
    matchRate: result.diagnostics.matched / Math.max(1, result.diagnostics.matched + result.diagnostics.unmatched),
  };
}

// ---- Cross-feed Metrics Builder output helper ----

export type MetricBuilderMode = "formula" | "compare";

export interface BuiltMetricOutput {
  result: QueryResult;
  metricResult: MetricResult;
  sql: string;
}

/**
 * Execute a cross-feed `MetricDef` in either `"formula"` mode (grain columns +
 * per-input aggregates + evaluated formula column) or `"compare"` mode (grain
 * columns + per-input aggregates + diff & ratio between the first two inputs).
 */
export function buildMetricQueryResult(
  def: MetricDef,
  mode: MetricBuilderMode,
  kindByAlias: Record<string, string> = {},
): BuiltMetricOutput {
  const safeExpr =
    mode === "formula"
      ? def.expression.trim() || def.inputs[0]?.alias || "0"
      : def.inputs.length >= 2
        ? `${def.inputs[0]!.alias} - ${def.inputs[1]!.alias}`
        : def.inputs[0]?.alias || "0";
  const effectiveDef: MetricDef = { ...def, expression: safeExpr };
  const metricResult = runMetric(effectiveDef);

  const columns: string[] = [...def.grain];
  const types: string[] = def.grain.map((r) => (r === "year" ? "INTEGER" : "VARCHAR"));

  for (const input of def.inputs) {
    columns.push(`${input.alias}_value`);
    types.push("DOUBLE");
  }

  if (mode === "formula") {
    columns.push("metric");
    types.push("DOUBLE");
  } else if (def.inputs.length >= 2) {
    columns.push("diff", "ratio");
    types.push("DOUBLE", "DOUBLE");
  }

  const rows: (string | number | boolean | null)[][] = [];
  for (let i = 0; i < metricResult.grainKeys.length; i++) {
    const keys = metricResult.grainKeys[i]!;
    const joinedKey = keys.join("|");
    const row: (string | number | boolean | null)[] = def.grain.map((role, gi) => {
      const raw = keys[gi] ?? null;
      return role === "year" && raw != null && Number.isFinite(Number(raw)) ? Number(raw) : raw;
    });
    const inputVals: (number | null)[] = [];
    for (const input of def.inputs) {
      const v = metricResult.inputAggregates.get(input.alias)?.get(joinedKey) ?? null;
      inputVals.push(v);
      row.push(v);
    }
    if (mode === "formula") {
      row.push(metricResult.values[i] ?? null);
    } else if (def.inputs.length >= 2) {
      const a = inputVals[0];
      const b = inputVals[1];
      row.push(a != null && b != null ? a - b : null);
      row.push(a != null && b != null && b !== 0 ? a / b : null);
    }
    rows.push(row);
  }

  return {
    result: { columns, types, rows, total_rows: rows.length },
    metricResult,
    sql: metricToSqlForSources(effectiveDef, kindByAlias),
  };
}
