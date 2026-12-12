// =================================================================
// Alluvial, wind-rose, and vector-map story recipes for flow-style feeds.
// Parent: wire into recommendSourceStory via mk().
// =================================================================

import type { StoryExtraRecipeDescriptor } from "./rangeStories";

/** Lobbying: registrant → client (weight amount_usd). */
export const LOBBYING_ALLUVIAL_RECIPES: StoryExtraRecipeDescriptor[] = [
  {
    kind: "alluvial",
    title: "Who lobbies for whom",
    subtitle: "Registrant → client, sized by reported dollars",
    score: 94,
    xField: "registrant",
    yField: "amount_usd",
    colorField: "client",
    sizeField: null,
    yAggregate: "sum",
  },
];

/** NYC 311: borough → complaint_type or agency. */
export const NYC311_ALLUVIAL_RECIPES: StoryExtraRecipeDescriptor[] = [
  {
    kind: "alluvial",
    title: "Complaints by borough",
    subtitle: "Borough → complaint type",
    score: 92,
    xField: "borough",
    yField: null,
    colorField: "complaint_type",
    sizeField: null,
    yAggregate: "count",
  },
  {
    kind: "alluvial",
    title: "Which agency gets what",
    subtitle: "Borough → agency",
    score: 88,
    xField: "borough",
    yField: null,
    colorField: "agency",
    sizeField: null,
    yAggregate: "count",
  },
];

/** Buoys: wind_dir × wind_speed_ms. */
export const BUOYS_WIND_ROSE_RECIPES: StoryExtraRecipeDescriptor[] = [
  {
    kind: "windRose",
    title: "Wind rose at sea",
    subtitle: "Direction bins sized by wind speed",
    score: 93,
    xField: "wind_dir",
    yField: "wind_speed_ms",
    colorField: null,
    sizeField: null,
    yAggregate: "mean",
  },
];

/** OpenSky: lon/lat + true_track + velocity. */
export const OPENSKY_VECTOR_RECIPES: StoryExtraRecipeDescriptor[] = [
  {
    kind: "vectorMap",
    title: "Aircraft headings",
    subtitle: "Each plane as a short arrow — length by speed",
    score: 95,
    xField: "longitude",
    yField: "latitude",
    colorField: "true_track",
    sizeField: "velocity",
    yAggregate: null,
  },
];

/** MBTA: lon/lat + bearing + speed_mph. */
export const MBTA_VECTOR_RECIPES: StoryExtraRecipeDescriptor[] = [
  {
    kind: "vectorMap",
    title: "Transit headings",
    subtitle: "Vehicles as arrows — length by speed",
    score: 94,
    xField: "longitude",
    yField: "latitude",
    colorField: "bearing",
    sizeField: "speed_mph",
    yAggregate: null,
  },
];

export const FLOW_WIND_EXTRAS_BY_KIND: Record<string, readonly StoryExtraRecipeDescriptor[]> = {
  lobbying: LOBBYING_ALLUVIAL_RECIPES,
  nyc311: NYC311_ALLUVIAL_RECIPES,
  buoys: BUOYS_WIND_ROSE_RECIPES,
  opensky: OPENSKY_VECTOR_RECIPES,
  mbta: MBTA_VECTOR_RECIPES,
};
