// =================================================================
// Loom — Source column contracts — registry ↔ Worker ↔ Rust
// =================================================================
// Worker transforms that emit `{ columns, rows }` name columns here;
// other feeds use `parseSourceRows` in sourceParsers.ts on upstream JSON.
// Rust table DDL is `SOURCE_SPECS` in src-tauri/src/sources.rs.
// =================================================================

import type { SourceKind } from "./sourceRegistry";
import { SOURCE_KINDS } from "./sourceRegistry";
import {
  ASTEROID_COLUMNS,
  AURORA_COLUMNS,
  BITCOIN_COLUMNS,
  BUOY_COLUMNS,
  DEBT_COLUMNS,
  FIRMS_COLUMNS,
  GDACS_COLUMNS,
  MBTA_COLUMNS,
  NWIS_COLUMNS,
  STARLINK_COLUMNS,
  STEAM_COLUMNS,
} from "../../workers/sourceTransforms";
import {
  ARXIV_COLUMNS,
  BIKESHARE_COLUMNS,
  BLUESKY_COLUMNS,
  BGP_COLUMNS,
  BOOK_COLUMNS,
  CHICAGO_CRIME_COLUMNS,
  FAA_COLUMNS,
  FDA_COLUMNS,
  FED_SPENDING_COLUMNS,
  FIREBALL_COLUMNS,
  GITHUB_COLUMNS,
  IODA_COLUMNS,
  LOBBYING_COLUMNS,
  MET_COLUMNS,
  NOBEL_COLUMNS,
  NYC_INSPECTION_COLUMNS,
  NYC_PARKING_COLUMNS,
  OPENFOOD_COLUMNS,
  POKEMON_COLUMNS,
  POWERBALL_COLUMNS,
  RADIO_COLUMNS,
  SATELLITE_COLUMNS,
  TRIVIA_COLUMNS,
  VEHICLE_RECALL_COLUMNS,
} from "../../workers/extraSources";
import {
  USAFACTS_BUDGET_COLUMNS,
  USAFACTS_BUDGET_LINES_COLUMNS,
  USAFACTS_HOUSEHOLD_COLUMNS,
  USAFACTS_NATION_COLUMNS,
  USAFACTS_STATE_JOBS_COLUMNS,
  USAFACTS_STATES_COLUMNS,
} from "../../workers/usafacts";

/** Worker handlers that return columnar JSON before `parseColumnar` on the client. */
export const WORKER_TRANSFORM_COLUMNS: { readonly [K in SourceKind]?: readonly string[] } = {
  gdacs: GDACS_COLUMNS,
  buoys: BUOY_COLUMNS,
  mbta: MBTA_COLUMNS,
  aurora: AURORA_COLUMNS,
  asteroids: ASTEROID_COLUMNS,
  steam: STEAM_COLUMNS,
  bitcoin: BITCOIN_COLUMNS,
  debt: DEBT_COLUMNS,
  firms: FIRMS_COLUMNS,
  nwis: NWIS_COLUMNS,
  starlink: STARLINK_COLUMNS,
  usafacts_states: USAFACTS_STATES_COLUMNS,
  usafacts_nation: USAFACTS_NATION_COLUMNS,
  usafacts_state_jobs: USAFACTS_STATE_JOBS_COLUMNS,
  usafacts_budget: USAFACTS_BUDGET_COLUMNS,
  usafacts_budget_lines: USAFACTS_BUDGET_LINES_COLUMNS,
  usafacts_household: USAFACTS_HOUSEHOLD_COLUMNS,
  fireballs: FIREBALL_COLUMNS,
  satellites: SATELLITE_COLUMNS,
  internet_outages: IODA_COLUMNS,
  faa_delays: FAA_COLUMNS,
  lobbying: LOBBYING_COLUMNS,
  fda_recalls: FDA_COLUMNS,
  vehicle_recalls: VEHICLE_RECALL_COLUMNS,
  arxiv: ARXIV_COLUMNS,
  github_events: GITHUB_COLUMNS,
  books: BOOK_COLUMNS,
  nyc_inspections: NYC_INSPECTION_COLUMNS,
  chicago_crime: CHICAGO_CRIME_COLUMNS,
  nyc_parking: NYC_PARKING_COLUMNS,
  powerball: POWERBALL_COLUMNS,
  fed_spending: FED_SPENDING_COLUMNS,
  bikeshare: BIKESHARE_COLUMNS,
  bluesky: BLUESKY_COLUMNS,
  bgp: BGP_COLUMNS,
  nobel: NOBEL_COLUMNS,
  trivia: TRIVIA_COLUMNS,
  pokemon: POKEMON_COLUMNS,
  met: MET_COLUMNS,
  openfood: OPENFOOD_COLUMNS,
  radio: RADIO_COLUMNS,
};

/** Kinds whose Worker route returns upstream-shaped JSON parsed by `sourceParsers.ts`. */
export const WORKER_PARSER_EDGE_KINDS = SOURCE_KINDS.filter(
  (k) => WORKER_TRANSFORM_COLUMNS[k] === undefined,
) as readonly SourceKind[];

/**
 * Native row parsers in sources_extra.rs (see file header).
 * `RUST_COLUMNAR_FROM_WORKER_KINDS` use `columnar_rows` instead — not listed here.
 */
export const RUST_EXTRA_ROW_PARSER_FN: Partial<Record<SourceKind, string>> = {
  fireballs: "fireballs_rows",
  satellites: "satellites_rows",
  internet_outages: "ioda_rows",
  faa_delays: "faa_rows",
  lobbying: "lobbying_rows",
  fda_recalls: "fda_rows",
  vehicle_recalls: "vehicle_recalls_rows",
  arxiv: "arxiv_rows",
  github_events: "github_events_rows",
  books: "books_rows",
  nyc_inspections: "nyc_inspections_rows",
  chicago_crime: "chicago_crime_rows",
  nyc_parking: "nyc_parking_rows",
  powerball: "powerball_rows",
  fed_spending: "fed_spending_rows",
  bikeshare: "bikeshare_rows",
  nobel: "nobel_rows",
  trivia: "trivia_rows",
  openfood: "openfood_rows",
  radio: "radio_rows",
};

/** Desktop reads Worker columnar JSON for these kinds (columnar_rows in sources_extra.rs). */
export const RUST_COLUMNAR_FROM_WORKER_KINDS = ["bluesky", "bgp", "pokemon", "met"] as const satisfies readonly SourceKind[];

/** Parse `SOURCE_SPECS` column names from sources.rs (text scan; no Cargo). */
export function rustSpecColumnsByKind(sourcesRs: string): Map<SourceKind, string[]> {
  const map = new Map<SourceKind, string[]>();
  for (const chunk of sourcesRs.split("SourceSpec {").slice(1)) {
    const kind = chunk.match(/kind:\s*"([^"]+)"/)?.[1] as SourceKind | undefined;
    if (!kind) continue;
    const colBlock = chunk.match(/columns:\s*&\[([\s\S]*?)\],\s*\n\s*order_by/)?.[1] ?? "";
    const cols = [...colBlock.matchAll(/\(\s*"([^"]+)"/g)].map((m) => m[1]!);
    map.set(kind, cols);
  }
  return map;
}