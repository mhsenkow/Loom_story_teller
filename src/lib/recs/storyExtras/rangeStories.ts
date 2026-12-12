// =================================================================
// Curated range-bar and bullet chart recipes for poll sources.
// Parent wires these into recommendSourceStory via mk() — not imported yet.
// =================================================================

import type { ChartKind, YAggregateOption } from "../types";

/** Plain recipe slots passed to mk() in sourceStory.ts. */
export type StoryExtraRecipeDescriptor = {
  kind: ChartKind;
  title: string;
  subtitle: string;
  score: number;
  xField: string;
  yField: string | null;
  colorField: string | null;
  sizeField: string | null;
  yAggregate: YAggregateOption | null;
};

// faa_airport_status: airport, min_delay_min, max_delay_min, status_type, …

export const FAA_DELAYS_RANGE_BAR_RECIPES: StoryExtraRecipeDescriptor[] = [
  {
    kind: "rangeBar",
    title: "Delay spread by airport",
    subtitle: "Each bar spans min to max delay minutes right now",
    score: 95,
    xField: "airport",
    yField: "min_delay_min",
    colorField: "status_type",
    sizeField: "max_delay_min",
    yAggregate: null,
  },
  {
    kind: "rangeBar",
    title: "Ground stops & delays",
    subtitle: "How wide the delay window is, colored by NAS status",
    score: 90,
    xField: "airport",
    yField: "min_delay_min",
    colorField: "trend",
    sizeField: "max_delay_min",
    yAggregate: null,
  },
];

// visual_satellites: perigee_km, apogee_km, name, object_type, …

export const SATELLITES_RANGE_BAR_RECIPES: StoryExtraRecipeDescriptor[] = [
  {
    kind: "rangeBar",
    title: "Orbit height range",
    subtitle: "Perigee to apogee for each visible object",
    score: 94,
    xField: "name",
    yField: "perigee_km",
    colorField: "object_type",
    sizeField: "apogee_km",
    yAggregate: null,
  },
  {
    kind: "rangeBar",
    title: "Most eccentric orbits",
    subtitle: "Widest perigee–apogee spans among tracked satellites",
    score: 88,
    xField: "name",
    yField: "perigee_km",
    colorField: "launch_year",
    sizeField: "apogee_km",
    yAggregate: null,
  },
];

// federal_agencies: budget_authority, obligated, outlays, abbreviation, …
// Bullet: yField = actual measure, sizeField = comparison / cap (see oddChartsRec).

export const FED_SPENDING_BULLET_RECIPES: StoryExtraRecipeDescriptor[] = [
  {
    kind: "bullet",
    title: "Obligated vs authority",
    subtitle: "Committed dollars against each agency's budget authority",
    score: 96,
    xField: "abbreviation",
    yField: "obligated",
    colorField: null,
    sizeField: "budget_authority",
    yAggregate: null,
  },
  {
    kind: "bullet",
    title: "Obligated vs authority (by agency)",
    subtitle: "Full agency names — commitments against budget authority",
    score: 92,
    xField: "agency",
    yField: "obligated",
    colorField: null,
    sizeField: "budget_authority",
    yAggregate: null,
  },
  {
    kind: "bullet",
    title: "Paid vs obligated",
    subtitle: "Outlays against obligations — cash vs commitments",
    score: 88,
    xField: "abbreviation",
    yField: "outlays",
    colorField: null,
    sizeField: "obligated",
    yAggregate: null,
  },
];

// citibike_stations: capacity, bikes_available, name, …

export const CITIBIKE_BULLET_RECIPES: StoryExtraRecipeDescriptor[] = [
  {
    kind: "bullet",
    title: "Bikes vs dock capacity",
    subtitle: "How full each Citi Bike station is right now",
    score: 93,
    xField: "name",
    yField: "bikes_available",
    colorField: null,
    sizeField: "capacity",
    yAggregate: null,
  },
  {
    kind: "bullet",
    title: "Fleet at busy docks",
    subtitle: "Bikes available compared to total docks",
    score: 87,
    xField: "name",
    yField: "bikes_available",
    colorField: "is_renting",
    sizeField: "capacity",
    yAggregate: null,
  },
];

// bikeshare_stations: system, capacity, bikes_available, name, …

export const BIKESHARE_BULLET_RECIPES: StoryExtraRecipeDescriptor[] = [
  {
    kind: "bullet",
    title: "Bikes vs capacity by dock",
    subtitle: "Divvy, Capital Bikeshare, and Bay Wheels — fill level per station",
    score: 92,
    xField: "name",
    yField: "bikes_available",
    colorField: "system",
    sizeField: "capacity",
    yAggregate: null,
  },
  {
    kind: "bullet",
    title: "System fill levels",
    subtitle: "Available bikes against dock capacity, colored by city system",
    score: 86,
    xField: "station_id",
    yField: "bikes_available",
    colorField: "system",
    sizeField: "capacity",
    yAggregate: null,
  },
];