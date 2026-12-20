// =================================================================
// Loom — Discover feed hooks (LOOM-184)
// =================================================================
// One function per live source; DISCOVER_HOOKS covers live feeds and Wikipedia.
// Curated public tables use hookDefault and a topic category from the pack.
// Magnitude / severity tiers + seasonal score boosts for discover ranking.
// =================================================================

import type { ChartRecommendation } from "./recommendations";
import type { QueryResult } from "./store";
import type { DiscoverKind } from "./discoverStories";
import type { SourceKind } from "./sourceRegistry";
import { isDiscoverPackKind } from "./discoverPacks";
import { stormLevel } from "./webStreams";
import { extremeSince, firstCrossAbove, monthName, monthlySeries, recentAnomaly, trendCrossing, trendForecast } from "./seriesSignals";
import { formatDiscoverValue } from "./discoverEditorial";

export type DiscoverHookResult = {
  hook: string;
  blurb: string;
  score: number;
  preferKind?: string;
  /** Prefer several chart kinds so Discover keeps one of each when possible. */
  preferKinds?: string[];
  /** The measure the hook is about — the headline opens on a chart whose Y is this field. */
  preferField?: string;
  category: string;
};

function colIndex(sample: QueryResult, name: string): number {
  return sample.columns.indexOf(name);
}

function numAt(sample: QueryResult, row: number, col: string): number {
  const i = colIndex(sample, col);
  if (i < 0) return NaN;
  const v = sample.rows[row]?.[i];
  if (v == null || typeof v === "boolean" || (typeof v === "string" && !v.trim())) return NaN;
  return typeof v === "number" ? v : Number(v);
}

function strAt(sample: QueryResult, row: number, col: string): string {
  const i = colIndex(sample, col);
  if (i < 0) return "";
  return String(sample.rows[row]?.[i] ?? "");
}

function maxFiniteAt(sample: QueryResult, col: string): { value: number; row: number } | null {
  let best = -Infinity;
  let row = -1;
  for (let r = 0; r < sample.rows.length; r++) {
    const v = numAt(sample, r, col);
    if (Number.isFinite(v) && v > best) {
      best = v;
      row = r;
    }
  }
  return row < 0 ? null : { value: best, row };
}

/** Count rows where a numeric column meets a threshold. */
function detectEventCount(sample: QueryResult, col: string, threshold: number): number {
  let count = 0;
  for (let r = 0; r < sample.rows.length; r++) {
    if (numAt(sample, r, col) >= threshold) count += 1;
  }
  return count;
}

/** Keep discover scores in a comparable 0–99 band after boosts. */
function clampScore(score: number): number {
  // NaN survives Math.max/min and would poison story.score (and the ranking) downstream.
  if (Number.isNaN(score)) return 0;
  return Math.max(0, Math.min(99, Math.round(score)));
}

type DiscoverHookFn = (n: number, sample: QueryResult, chart: ChartRecommendation) => DiscoverHookResult;

function hook_usgs(
  n: number,
  sample: QueryResult,
  _chart: ChartRecommendation,
): DiscoverHookResult {
  let maxMag = 0;
  let place = "";
  let tsunamiCount = 0;
  let deepCount = 0;
  let feltWidely = 0;
  let alert: "" | "red" | "orange" = "";
  for (let r = 0; r < sample.rows.length; r++) {
    const m = numAt(sample, r, "magnitude");
    if (m > maxMag) {
      maxMag = m;
      place = strAt(sample, r, "place");
    }
    const tsFlag = sample.rows[r]?.[colIndex(sample, "tsunami")];
    if (tsFlag === true || tsFlag === "true" || tsFlag === 1) tsunamiCount++;
    if (numAt(sample, r, "depth") > 300) deepCount++;
    if (numAt(sample, r, "felt") >= 100) feltWidely++;
    const pager = strAt(sample, r, "alert");
    if (pager === "red" || (pager === "orange" && alert !== "red")) alert = pager;
  }
  const feltNote = feltWidely > 0 ? `${feltWidely} quake${feltWidely > 1 ? "s" : ""} felt by 100+ people` : "";
  
  const significant = detectEventCount(sample, "magnitude", 5);
  const fmtMag = (v: number) => formatDiscoverValue(v, "magnitude", "usgs");
  
  if (alert === "red" || alert === "orange") {
    return {
      hook: `${alert === "red" ? "Red" : "Orange"} alert — M${fmtMag(maxMag)} quake${place ? ` near ${place}` : ""}`,
      blurb: [feltNote, tsunamiCount ? `${tsunamiCount} tsunami flag${tsunamiCount > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ") || "USGS PAGER impact alert",
      score: alert === "red" ? 99 : 96,
      preferKind: "geoPoints",
      preferKinds: ["geoPoints", "scatter", "bar"],
      preferField: "felt",
      category: "Earth",
    };
  }

  if (tsunamiCount > 0 && maxMag >= 5) {
    return {
      hook: `Tsunami alert — M${fmtMag(maxMag)} quake${place ? ` near ${place}` : ""}`,
      blurb: `${tsunamiCount} event${tsunamiCount > 1 ? "s" : ""} flagged for possible tsunami`,
      score: 99,
      preferKind: "geoPoints",
      preferKinds: ["geoPoints", "line", "scatter"],
      category: "Earth",
    };
  }
  
  if (maxMag >= 7) {
    return {
      hook: `M${fmtMag(maxMag)} major earthquake${place ? ` — ${place}` : ""}`,
      blurb: "Monitor for aftershocks and tsunami alerts",
      score: 98,
      preferKind: "geoPoints",
      preferKinds: ["geoPoints", "line", "globe"],
      category: "Earth",
    };
  }
  
  if (maxMag >= 5 && significant > 1) {
    return {
      hook: `${significant} significant quakes (M5+)${place ? ` — strongest near ${place}` : ""}`,
      blurb: [deepCount > 0 ? `${deepCount} deep quake${deepCount > 1 ? "s" : ""} (> 300 km)` : "Several strong events in the past day", feltNote].filter(Boolean).join(" · "),
      score: 95,
      preferKind: "geoPoints",
      preferKinds: ["geoPoints", "line", "geoHex"],
      category: "Earth",
    };
  }
  
  if (maxMag >= 5) {
    return {
      hook: `M${fmtMag(maxMag)} quake${place ? ` — ${place}` : ""}`,
      blurb: "Map it and see the distribution",
      score: 92,
      preferKind: "geoPoints",
      category: "Earth",
    };
  }
  
  return {
    hook: `${n} quakes today · max M${fmtMag(maxMag)}`,
    blurb: deepCount > 0 ? `${deepCount} deep event${deepCount > 1 ? "s" : ""} (> 300 km) · view global distribution` : "View global distribution on the globe",
    score: 80 + Math.min(15, n),
    preferKind: "globe",
    category: "Earth",
  };
}

function hook_hn(
  n: number,
  sample: QueryResult,
  _chart: ChartRecommendation,
): DiscoverHookResult {
  let best = 0;
  let title = "";
  let comments = 0;
  let bestVelocity = 0;
  let velTitle = "";
  let bestRatio = 0;
  let ratioTitle = "";
  const now = Date.now();
  for (let r = 0; r < sample.rows.length; r++) {
    const p = numAt(sample, r, "points");
    const c = numAt(sample, r, "num_comments");
    const t = strAt(sample, r, "title");
    if (p > best) {
      best = p;
      title = t;
      comments = c;
    }
    const created = Date.parse(strAt(sample, r, "created_at"));
    if (Number.isFinite(created) && p > 0) {
      const hours = Math.max(0.1, (now - created) / 3_600_000);
      const vel = p / hours;
      if (vel > bestVelocity) { bestVelocity = vel; velTitle = t; }
    }
    if (p > 10 && c > 0) {
      const ratio = c / p;
      if (ratio > bestRatio) { bestRatio = ratio; ratioTitle = t; }
    }
  }
  const short = title.length > 48 ? `${title.slice(0, 46)}…` : title;
  const velShort = velTitle.length > 40 ? `${velTitle.slice(0, 38)}…` : velTitle;
  
  let hook = "";
  let blurb = "";
  let score = 70 + Math.min(25, best / 20);
  
  if (best >= 300 && comments >= 100) {
    hook = `${formatDiscoverValue(best, "points", "hn")} pts · ${formatDiscoverValue(comments, "num_comments", "hn")} comments: ${short}`;
    blurb = bestVelocity >= 50 ? `Climbing at ${Math.round(bestVelocity)} pts/hr` : "Viral story — hot discussion";
    score = 95;
  } else if (best >= 150) {
    hook = `${formatDiscoverValue(best, "points", "hn")} pts · ${short}`;
    blurb = bestRatio >= 2 && ratioTitle ? `Most debated: "${ratioTitle.slice(0, 30)}…" (${bestRatio.toFixed(1)}× comments to points)` : `${comments} comments · discussion awaiting`;
    score = 85;
  } else if (short) {
    hook = bestVelocity >= 30 ? `Rising fast: ${velShort} (${Math.round(bestVelocity)} pts/hr)` : `${formatDiscoverValue(best, "points", "hn")} pts · ${short}`;
    blurb = "Scores vs engagement";
  } else {
    hook = `${n} stories on the front page`;
    blurb = "Hacker News activity feed";
    score = 70;
  }
  
  return {
    hook,
    blurb,
    score,
    preferKind: "scatter",
    category: "News",
  };
}

function hook_lobsters(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  let best = 0;
      let title = "";
      for (let r = 0; r < sample.rows.length; r++) {
        const p = numAt(sample, r, "score");
        if (p > best) {
          best = p;
          title = strAt(sample, r, "title");
        }
      }
      const short = title.length > 52 ? `${title.slice(0, 50)}…` : title;
      return {
        hook: short ? `${best} · ${short}` : `${n} stories on Lobsters`,
        blurb: chart.subtitle || "Scores vs discussion.",
        score: 68 + Math.min(25, best / 5),
        preferKind: "scatter",
        category: "News",
      };
}

function hook_firms(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  const peak = maxFiniteAt(sample, "frp");
  let night = 0;
  let high = 0;
  for (let r = 0; r < sample.rows.length; r++) {
    const when = strAt(sample, r, "daynight").toUpperCase();
    if (when === "N" || when === "NIGHT") night++;
    const confidence = strAt(sample, r, "confidence").toLowerCase();
    if (confidence === "h" || confidence === "high" || confidence === "nominal") high++;
  }
  const bits = [
    night ? `${night.toLocaleString()} at night` : "",
    high ? `${high.toLocaleString()} high-confidence` : "",
  ].filter(Boolean);
      return {
        hook: peak
          ? `${n.toLocaleString()} US fire hotspots · peak FRP ${peak.value.toFixed(0)}`
          : `${n.toLocaleString()} US fire hotspots`,
        blurb: bits.length ? bits.join(" · ") : chart.subtitle || "VIIRS active fires on the map.",
        score: 75 + Math.min(20, n / 50),
        preferKind: "geoPoints",
        preferKinds: ["geoPoints", "geoHex", "scatter"],
        category: "Earth",
      };
}

function hook_nwis(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  let peak = 0;
      let site = "";
      for (let r = 0; r < sample.rows.length; r++) {
        const q = numAt(sample, r, "discharge_cfs");
        if (q > peak) {
          peak = q;
          site = strAt(sample, r, "site_name");
        }
      }
      const short = site.length > 40 ? `${site.slice(0, 38)}…` : site;
      return {
        // The chart compares every gauge — headline the leader, not a single-site story
        hook: short ? `Highest flow: ${short} · ${Math.round(peak).toLocaleString()} cfs` : `${n} river gauge readings`,
        blurb: chart.subtitle || "Discharge over the past two days.",
        score: 72 + Math.min(20, Math.log10(peak + 1) * 4),
        preferKind: "line",
        category: "Earth",
      };
}

function hook_starlink(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  return {
        hook: `${n.toLocaleString()} Starlink sats · orbital elements`,
        blurb: chart.subtitle || "Inclination vs mean motion.",
        score: 70 + Math.min(20, n / 200),
        preferKind: "scatter",
        category: "Space",
      };
}

function hook_crypto(
  n: number,
  sample: QueryResult,
  _chart: ChartRecommendation,
): DiscoverHookResult {
  let bestAbs = 0;
  let sym = "";
  let chg = 0;
  for (let r = 0; r < sample.rows.length; r++) {
    const c = numAt(sample, r, "change_24h_pct");
    if (Math.abs(c) > bestAbs) {
      bestAbs = Math.abs(c);
      chg = c;
      sym = strAt(sample, r, "symbol");
    }
  }
  
  let topCap = 0;
  let topName = "";
  for (let r = 0; r < sample.rows.length; r++) {
    const cap = numAt(sample, r, "market_cap");
    if (cap > topCap) {
      topCap = cap;
      topName = strAt(sample, r, "name") || strAt(sample, r, "symbol");
    }
  }
  const capBlurb = topName && topCap > 0
    ? `${topName} leads at $${topCap >= 1e12 ? `${(topCap / 1e12).toFixed(2)}T` : topCap >= 1e9 ? `${(topCap / 1e9).toFixed(1)}B` : Math.round(topCap).toLocaleString("en-US")}`
    : "Compare crypto performance side by side";
  const sign = chg >= 0 ? "+" : "";
  const verb = chg >= 0 ? "surges" : "drops";
  if (!sym) {
    return {
      hook: `${n} crypto markets`,
      blurb: capBlurb,
      score: 72,
      preferKind: "isoScatter",
      preferKinds: ["isoScatter", "bar", "bubble"],
      category: "Markets",
    };
  }

  if (bestAbs >= 20) {
    return {
      hook: `${sym} ${verb} ${sign}${bestAbs.toFixed(1)}% today`,
      blurb: capBlurb,
      score: clampScore(90 + Math.min(8, bestAbs / 5)),
      preferKind: "isoScatter",
      preferKinds: ["isoScatter", "bar", "bubble"],
      category: "Markets",
    };
  }

  if (bestAbs >= 10) {
    return {
      hook: `${sym} ${sign}${chg.toFixed(1)}% today`,
      blurb: capBlurb,
      score: clampScore(82 + Math.min(8, bestAbs / 3)),
      preferKind: "isoScatter",
      preferKinds: ["isoScatter", "bar", "bubble"],
      category: "Markets",
    };
  }

  return {
    hook: `${sym} ${sign}${chg.toFixed(1)}% today`,
    blurb: capBlurb,
    score: clampScore(75 + Math.min(15, bestAbs)),
    preferKind: "isoScatter",
    preferKinds: ["isoScatter", "bar", "bubble"],
    category: "Markets",
  };
}

function hook_iss(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  const lat = numAt(sample, 0, "latitude");
      const lon = numAt(sample, 0, "longitude");
      if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
        return {
          hook: `ISS over ${lat.toFixed(1)}°, ${lon.toFixed(1)}°`,
          blurb: "Great-circle path on the globe.",
          score: 88,
          preferKind: "globeTrail",
          category: "Space",
        };
      }
      return {
        hook: "Track the ISS live",
        blurb: chart.title,
        score: 85,
        preferKind: "geoPoints",
        category: "Space",
      };
}

function hook_nws(
  n: number,
  sample: QueryResult,
  _chart: ChartRecommendation,
): DiscoverHookResult {
  let severe = 0;
  let extremeCount = 0;

  for (let r = 0; r < sample.rows.length; r++) {
    const sev = strAt(sample, r, "severity").toLowerCase();
    if (sev.includes("extreme")) {
      extremeCount += 1;
      severe += 1;
    } else if (sev.includes("severe") || sev.includes("dangerous")) {
      severe += 1;
    }
  }

  if (extremeCount > 0) {
    return {
      hook: `${extremeCount} extreme weather alert${extremeCount > 1 ? "s" : ""} active`,
      blurb: "Life-threatening conditions possible",
      score: 98,
      preferKind: "bar",
      category: "Weather",
    };
  }
  if (severe > 3) {
    return {
      hook: `${severe} severe US weather alerts`,
      blurb: `${n} total alerts — monitor conditions`,
      score: 92,
      preferKind: "bar",
      category: "Weather",
    };
  }
  if (severe > 0) {
    return {
      hook: `${severe} severe weather alert${severe > 1 ? "s" : ""}`,
      blurb: `${n} total alerts — review conditions`,
      score: 85,
      preferKind: "bar",
      category: "Weather",
    };
  }
  return {
    hook: n > 0 ? `${n} NWS alerts active` : "No active NWS alerts",
    blurb: n > 0 ? "Weather watches, warnings, advisories" : "Quiet period across the US",
    score: n > 0 ? 70 + Math.min(15, n / 5) : 60,
    preferKind: "bar",
    category: "Weather",
  };
}

function hook_meteo(
  n: number,
  sample: QueryResult,
  _chart: ChartRecommendation,
): DiscoverHookResult {
  // Latest observation per city (buffer holds ~2 days of hourly rows)
  const latest = new Map<string, { ts: string; temp: number; precip: number }>();
  const nowMs = Date.now();
  for (let r = 0; r < sample.rows.length; r++) {
    const city = strAt(sample, r, "city");
    if (!city) continue;
    const ts = strAt(sample, r, "ts");
    const tsMs = Date.parse(ts);
    if (Number.isNaN(tsMs) || tsMs > nowMs) continue;
    const temp = numAt(sample, r, "temperature");
    const precip = numAt(sample, r, "precipitation");
    const prev = latest.get(city);
    if (!prev || ts > prev.ts) {
      latest.set(city, {
        ts,
        temp: Number.isFinite(temp) ? temp : NaN,
        precip: Number.isFinite(precip) ? precip : 0,
      });
    }
  }
  let hottest = -Infinity;
  let city = "";
  let coldest = Infinity;
  let coldCity = "";
  let wettest = -Infinity;
  let wetCity = "";
  for (const [c, v] of latest) {
    if (Number.isFinite(v.temp) && v.temp > hottest) {
      hottest = v.temp;
      city = c;
    }
    if (Number.isFinite(v.temp) && v.temp < coldest) {
      coldest = v.temp;
      coldCity = c;
    }
    if (v.precip > wettest) {
      wettest = v.precip;
      wetCity = c;
    }
  }
  const coldNote = Number.isFinite(coldest) && coldCity && coldCity !== city
    ? `${coldCity} is coldest at ${coldest.toFixed(1)}°C`
    : "";

  if (hottest > 35 && city) {
    return {
      hook: `${city} blazing at ${hottest.toFixed(1)}°C`,
      blurb: [coldNote, "Extreme heat across the city snapshot"].filter(Boolean).join(" · "),
      score: 92,
      preferKind: "geoBubbles",
      preferKinds: ["geoBubbles", "line", "bar"],
      category: "Weather",
    };
  }
  if (hottest > 30 && city) {
    return {
      hook: `${city} hottest now at ${hottest.toFixed(1)}°C`,
      blurb: [
        wettest > 0.2 ? `${wetCity} seeing rain while ${city} bakes` : "Temperature extremes across major cities",
        coldNote,
      ].filter(Boolean).join(" · "),
      score: 85,
      preferKind: "geoBubbles",
      preferKinds: ["geoBubbles", "line", "bar"],
      category: "Weather",
    };
  }
  if (city) {
    return {
      hook: `${city} hottest now at ${hottest.toFixed(1)}°C`,
      blurb: [
        wettest > 0.2 && wetCity ? `${wetCity} sees rain · compare global temps` : "World temperature snapshot",
        coldNote,
      ].filter(Boolean).join(" · "),
      score: 78,
      preferKind: "geoBubbles",
      preferKinds: ["geoBubbles", "line", "bar"],
      category: "Weather",
    };
  }
  return {
    hook: "World weather snapshot",
    blurb: "Temperature and precipitation across 12 cities",
    score: 72,
    preferKind: "geoBubbles",
    preferKinds: ["geoBubbles", "line", "bar"],
    category: "Weather",
  };
}

function hook_world_bank(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  // Longest-lived country in the most recent year with data
      let bestYr = -Infinity;
      for (let r = 0; r < sample.rows.length; r++) {
        const y = numAt(sample, r, "yr");
        if (Number.isFinite(numAt(sample, r, "life_expectancy")) && y > bestYr) bestYr = y;
      }
      let topLe = -Infinity;
      let topCountry = "";
      let topGdp = -Infinity;
      let gdpCountry = "";
      for (let r = 0; r < sample.rows.length; r++) {
        if (numAt(sample, r, "yr") !== bestYr) continue;
        const le = numAt(sample, r, "life_expectancy");
        if (le > topLe) {
          topLe = le;
          topCountry = strAt(sample, r, "country_name");
        }
        const gdp = numAt(sample, r, "gdp_per_capita");
        if (gdp > topGdp) {
          topGdp = gdp;
          gdpCountry = strAt(sample, r, "country_name");
        }
      }
      if (topCountry && Number.isFinite(topLe)) {
        const money = gdpCountry && Number.isFinite(topGdp)
          ? `${gdpCountry} has the highest GDP per person, $${Math.round(topGdp).toLocaleString("en-US")}.`
          : "";
        return {
          hook: `${topCountry} lives longest · ${topLe.toFixed(1)} years (${bestYr})`,
          blurb: [chart.subtitle || chart.title, money].filter(Boolean).join(" "),
          score: 84,
          preferKind: "choropleth",
          preferKinds: ["choropleth", "scatter", "line"],
          category: "Global",
        };
      }
      return {
        hook: "Wealth, health, and CO₂ by country",
        blurb: chart.title,
        score: 76,
        preferKind: "choropleth",
        category: "Global",
      };
}

function hook_aq(
  n: number,
  sample: QueryResult,
  _chart: ChartRecommendation,
): DiscoverHookResult {
  let worst = -Infinity;
  let city = "";
  
  // Also check for dangerous levels
  let dangerous = 0;
  let unhealthy = 0;
  
  for (let r = 0; r < sample.rows.length; r++) {
    const pm = numAt(sample, r, "pm2_5");
    if (pm > worst) {
      worst = pm;
      city = strAt(sample, r, "city");
    }
    if (pm >= 55) dangerous += 1;
    if (pm >= 35 && pm < 55) unhealthy += 1;
  }
  
  if (city && Number.isFinite(worst)) {
    let hook = "";
    let blurb = "";
    let score = 80 + Math.min(15, worst / 10);
    
    if (worst >= 150) {
      hook = `${city} hazardous air quality · PM2.5 ${worst.toFixed(0)}`;
      blurb = "Avoid outdoor activity — health alert";
      score = 96;
    } else if (worst >= 55) {
      hook = `${city} unhealthy air · PM2.5 ${worst.toFixed(0)} µg/m³`;
      blurb = `${dangerous} cities in danger zone · limit exposure`;
      score = 90;
    } else if (worst >= 35) {
      hook = `${city} elevated pollution · PM2.5 ${worst.toFixed(0)} µg/m³`;
      blurb = `${unhealthy + dangerous} cities above safe levels`;
      score = 82;
    } else {
      hook = `${city} PM2.5 ${worst.toFixed(0)} µg/m³`;
      blurb = "Compare cities on air quality";
      score = 76;
    }
    
    return {
      hook,
      blurb,
      score,
      preferKind: "geoBubbles",
      preferKinds: ["geoBubbles", "bar", "line"],
      category: "Air",
    };
  }
  
  return {
    hook: "City air quality snapshot",
    blurb: "PM2.5 levels across major cities",
    score: 74,
    preferKind: "geoBubbles",
    category: "Air",
  };
}

function hook_fx(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  // Biggest single-day move in the 90-day window
      let bestAbs = 0;
      let move = 0;
      let quote = "";
      let day = "";
      for (let r = 0; r < sample.rows.length; r++) {
        const chg = numAt(sample, r, "change_pct");
        if (Number.isFinite(chg) && Math.abs(chg) > bestAbs) {
          bestAbs = Math.abs(chg);
          move = chg;
          quote = strAt(sample, r, "quote");
          day = strAt(sample, r, "as_of").slice(0, 10);
        }
      }
      if (quote) {
        const quoteIdx = sample.columns.indexOf("quote");
        const pairSeries = monthlySeries(
          {
            columns: sample.columns,
            types: sample.types,
            rows: quoteIdx >= 0 ? sample.rows.filter((r) => String(r[quoteIdx] ?? "") === quote) : [],
            total_rows: sample.rows.length,
          },
          "as_of",
          "rate",
        );
        const fxExt = pairSeries.length >= 3 ? extremeSince(pairSeries, move >= 0 ? "high" : "low") : null;
        const fxNote = fxExt?.record
          ? `Highest in the loaded window (${quote})`
          : fxExt?.since
            ? `Most extreme since ${fxExt.since.t}`
            : "";
        return {
          hook: `EUR/${quote} ${move > 0 ? "+" : ""}${move.toFixed(2)}% in a day${day ? ` (${day})` : ""}`,
          blurb: [fxNote, chart.subtitle || chart.title].filter(Boolean).join(" · "),
          score: 73 + Math.min(18, bestAbs * 8),
          preferKind: "box",
          category: "Markets",
        };
      }
      return {
        hook: "Euro exchange rates, past 90 days",
        blurb: chart.title,
        score: 70,
        preferKind: "box",
        category: "Markets",
      };
}

function hook_fema(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  let newest = "";
      let state = "";
      let disaster = "";
      for (let r = 0; r < sample.rows.length; r++) {
        const d = strAt(sample, r, "declaration_date");
        if (d > newest) {
          newest = d;
          state = strAt(sample, r, "state");
          disaster = strAt(sample, r, "incident_type") || strAt(sample, r, "declaration_title");
        }
      }
      return {
        hook: disaster
          ? `${disaster}${state ? ` · ${state}` : ""}`
          : `${n} FEMA disaster declarations`,
        blurb: chart.subtitle || "US declarations by type and state.",
        score: 79,
        preferKind: "choropleth",
        category: "US",
      };
}

function hook_opensky(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  const planes = new Set<string>();
      for (let r = 0; r < sample.rows.length; r++) {
        const id = strAt(sample, r, "icao24");
        if (id) planes.add(id);
      }
      const count = planes.size || n;
      return {
        hook: `${count} aircraft over the US right now`,
        blurb: chart.subtitle || "Flight paths wrapped on the globe.",
        score: 86 + Math.min(10, count / 50),
        preferKind: "globeTrail",
        category: "Transit",
      };
}

function hook_countries(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  let topPop = 0;
      let topName = "";
      for (let r = 0; r < sample.rows.length; r++) {
        const p = numAt(sample, r, "population");
        if (p > topPop) {
          topPop = p;
          topName = strAt(sample, r, "name");
        }
      }
      return {
        hook: topName
          ? `${topName} leads population (~${(topPop / 1e9).toFixed(2)}B)`
          : `${n} countries loaded`,
        blurb: chart.subtitle || "Countries filled by population.",
        score: 83,
        preferKind: "choropleth",
        category: "Global",
      };
}

function hook_spacex(
  n: number,
  sample: QueryResult,
  _chart: ChartRecommendation,
): DiscoverHookResult {
  let ok = 0;
  let fail = 0;
  for (let r = 0; r < sample.rows.length; r++) {
    const upcoming = sample.rows[r]?.[colIndex(sample, "upcoming")];
    if (upcoming === true || upcoming === "true") continue;
    const s = sample.rows[r]?.[colIndex(sample, "success")];
    if (s == null || s === "") continue;
    if (s === true || s === "true") ok += 1;
    else fail += 1;
  }
  const finished = ok + fail;
  const rate = finished > 0 ? Math.round((100 * ok) / finished) : 0;
  
  // Perfect record or near-perfect = higher score
  if (finished >= 5 && rate === 100) {
    return {
      hook: `SpaceX · perfect ${finished}/${finished} success rate`,
      blurb: "Flawless streak continues",
      score: 95,
      preferKind: "bar",
      category: "Space",
    };
  }
  
  // Very high success rate
  if (finished >= 10 && rate >= 95) {
    return {
      hook: `SpaceX · ${rate}% success across ${finished} flights`,
      blurb: "Industry-leading reliability",
      score: 88,
      preferKind: "bar",
      category: "Space",
    };
  }
  
  // Normal reporting
  if (finished > 0) {
    return {
      hook: `SpaceX · ${rate}% success across ${finished} flights`,
      blurb: "Cadence and success rate over time",
      score: 81,
      preferKind: "bar",
      category: "Space",
    };
  }
  
  return {
    hook: `${n} SpaceX flights on the books`,
    blurb: "Historical launch data and upcoming missions",
    score: 70,
    preferKind: "bar",
    category: "Space",
  };
}

function hook_nyc311(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  const counts = new Map<string, number>();
      for (let r = 0; r < sample.rows.length; r++) {
        const t = strAt(sample, r, "complaint_type");
        if (!t) continue;
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
      let top = "";
      let topN = 0;
      for (const [k, v] of counts) {
        if (v > topN) {
          topN = v;
          top = k;
        }
      }
      return {
        hook: top ? `NYC 311 · ${top} leads (${topN})` : `${n} recent NYC 311 tickets`,
        blurb: chart.subtitle || "Map complaints or break down by borough.",
        score: 87,
        preferKind: "geoPoints",
        category: "Cities",
      };
}

function hook_covid(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  let topCases = 0;
      let topCountry = "";
      let topToday = 0;
      let todayCountry = "";
      for (let r = 0; r < sample.rows.length; r++) {
        const c = numAt(sample, r, "cases");
        const t = numAt(sample, r, "today_cases");
        const name = strAt(sample, r, "country");
        if (c > topCases) {
          topCases = c;
          topCountry = name;
        }
        if (t > topToday) {
          topToday = t;
          todayCountry = name;
        }
      }
      return {
        hook:
          topToday > 100
            ? `${todayCountry} +${Math.round(topToday).toLocaleString()} reported new cases (upstream daily; often laggy)`
            : `${topCountry} leads cumulative cases`,
        blurb: chart.subtitle || chart.title,
        score: 84 + Math.min(10, topToday > 100 ? topToday / 5000 : 0),
        preferKind: "choropleth",
        category: "Health",
      };
}

function hook_launches(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  let soonest = Infinity;
      let next = "";
      for (let r = 0; r < sample.rows.length; r++) {
        const net = strAt(sample, r, "net");
        const t = Date.parse(net);
        if (!Number.isFinite(t) || t < Date.now() - 86_400_000) continue;
        if (t < soonest) {
          soonest = t;
          next = strAt(sample, r, "name") || strAt(sample, r, "agency");
        }
      }
      if (!next) {
        next = strAt(sample, 0, "name") || strAt(sample, 0, "agency");
      }
      return {
        hook: next ? `Next up · ${next}` : `${n} upcoming launches`,
        blurb: chart.subtitle || "Agencies, pads, and rockets on the calendar.",
        score: 85,
        preferKind: "bar",
        category: "Space",
      };
}

function hook_eonet(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  const counts = new Map<string, number>();
      for (let r = 0; r < sample.rows.length; r++) {
        const c = strAt(sample, r, "category");
        if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
      }
      const [topCat, topN] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
      return {
        hook: topCat ? `${topN} ${topCat.toLowerCase()} active right now` : `${n} natural events tracked by NASA`,
        blurb: chart.subtitle || "Wildfires, storms, and volcanoes on the map.",
        score: 86 + Math.min(8, n / 40),
        preferKind: "geoPoints",
        category: "Earth",
      };
}

function hook_citibike(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  let bikes = 0;
      let empty = 0;
      let measured = 0;
      for (let r = 0; r < sample.rows.length; r++) {
        const b = numAt(sample, r, "bikes_available");
        if (!Number.isFinite(b)) continue;
        measured += 1;
        bikes += b;
        if (b === 0) empty += 1;
      }
      if (!measured) {
        return {
          hook: `${n} Citi Bike docks`,
          blurb: chart.subtitle || "Every NYC dock right now.",
          score: 60,
          preferKind: "geoPoints",
          category: "Cities",
        };
      }
      return {
        hook: `${Math.round(bikes).toLocaleString()} Citi Bikes free · ${empty} docks empty`,
        blurb: chart.subtitle || "Every NYC dock right now.",
        score: bikes > 0 ? 84 : 62,
        preferKind: "geoPoints",
        category: "Cities",
      };
}

function hook_spaceweather(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  const peak = maxFiniteAt(sample, "kp");
      const kp = peak?.value ?? NaN;
      const g = Number.isFinite(kp) ? stormLevel(kp) : "";
      const storm = g && g !== "G0" ? g : "";
      const crossing = trendCrossing(monthlySeries(sample, "ts", "kp"), 5, true, 48);
      const crossNote = crossing ? `A Holt forecast crosses Kp 5 around ${crossing}.` : "";
      return {
        hook: storm
          ? `Geomagnetic storm this week · Kp ${kp.toFixed(1)} (${storm})`
          : Number.isFinite(kp)
            ? `Quiet sun · Kp peaked at ${kp.toFixed(1)}`
            : "Space weather this week",
        blurb: [crossNote, chart.subtitle || "Kp 5+ means auroras farther from the poles."].filter(Boolean).join(" "),
        score: storm ? 92 : 74,
        preferKind: "line",
        preferKinds: ["line", "area"],
        category: "Space",
      };
}

function hook_ukcarbon(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  // Newest half hour with a measurement, else the newest forecast
      let newestTs = "";
      let value = NaN;
      let index = "";
      for (let r = 0; r < sample.rows.length; r++) {
        const ts = strAt(sample, r, "ts");
        const v = Number.isFinite(numAt(sample, r, "actual")) ? numAt(sample, r, "actual") : numAt(sample, r, "forecast");
        if (Number.isFinite(v) && ts > newestTs) {
          newestTs = ts;
          value = v;
          index = strAt(sample, r, "intensity_index");
        }
      }
      const ukSeries = monthlySeries(sample, "ts", "actual");
      const ukAnom = recentAnomaly(ukSeries, 12, 3.5, 6);
      const ukExt = ukSeries.length >= 3 ? extremeSince(ukSeries, "high") : null;
      const ukSignal = ukAnom
        ? "Unusual carbon spike vs recent history"
        : ukExt?.record
          ? "Highest intensity in loaded window"
          : "";
      return {
        hook: Number.isFinite(value) ? `UK grid at ${Math.round(value)} gCO₂/kWh${index ? ` (${index})` : ""}` : "Britain's grid carbon today",
        blurb: [ukSignal, chart.subtitle || chart.title].filter(Boolean).join(" · "),
        score: ukAnom ? 84 : 78,
        preferKind: "line",
        category: "Energy",
      };
}

function hook_pageviews(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  let best = -Infinity;
      let title = "";
      let day = "";
      for (let r = 0; r < sample.rows.length; r++) {
        const v = numAt(sample, r, "views");
        if (Number.isFinite(v) && v > best) {
          best = v;
          title = strAt(sample, r, "article");
          day = strAt(sample, r, "day");
        }
      }
      const when = day || "recently";
      return {
        hook: title ? `#1 on Wikipedia ${when}: ${title}` : `What the world read ${when}`,
        blurb: Number.isFinite(best) ? `${Math.round(best).toLocaleString()} views · ${chart.subtitle || chart.title}` : chart.title,
        score: 88,
        preferKind: "bar",
        category: "Culture",
      };
}

function hook_climate(
  n: number,
  sample: QueryResult,
  _chart: ChartRecommendation,
): DiscoverHookResult {
  // Average anomaly for the latest complete year
  const byYear = new Map<number, number[]>();
  for (let r = 0; r < sample.rows.length; r++) {
    const y = numAt(sample, r, "year");
    const a = numAt(sample, r, "anomaly_c");
    if (!Number.isFinite(y) || !Number.isFinite(a)) continue;
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y)!.push(a);
  }
  const full = [...byYear.entries()].filter(([, v]) => v.length === 12).sort((a, b) => b[0] - a[0])[0];
  const avg = full ? full[1].reduce((s, v) => s + v, 0) / 12 : NaN;
  
  // Compare to historical data for context
  let hook = "";
  let blurb = "";
  let score = 87;
  
  if (full && Number.isFinite(avg)) {
    // Get all years to find if this is a record
    const allYears = [...byYear.entries()]
      .filter(([, v]) => v.length === 12)
      .map(([yr, vals]) => ({
        yr,
        avg: vals.reduce((s, v) => s + v, 0) / vals.length,
      }))
      .sort((a, b) => a.avg - b.avg);
    
    const isRecord = full[0] === allYears[allYears.length - 1].yr;
    const top3 = allYears.slice(-3).some((yr) => yr.yr === full[0]);
    
    hook = `${full[0]} was ${avg >= 0 ? "+" : ""}${avg.toFixed(2)}°C vs 20th century`;
    
    const yearly = allYears.map((y) => {
      const t = `${y.yr}-01-01`;
      return { t, x: Date.parse(`${t}T00:00:00Z`), y: y.avg };
    });
    const extreme = extremeSince(yearly, "high");
    if (isRecord) {
      hook = `${full[0]} was hottest on record · ${avg.toFixed(2)}°C above normal`;
      blurb = extreme?.months
        ? `Hottest in ${extreme.months}+ years of the modern record`
        : "Continuing the warming trend since 1880";
      score = 96;
    } else if (top3) {
      hook = `${full[0]} among warmest years · ${avg.toFixed(2)}°C above normal`;
      blurb = "Still in top 3 warmest years recorded";
      score = 92;
    } else {
      blurb = extreme?.record
        ? "A new high in the 1880–present series"
        : "Global temperature trend since 1880";
    }
  } else {
    hook = "Global temperature since 1880";
    blurb = "Monthly temperature anomaly record";
    score = 75;
  }
  
  return {
    hook,
    blurb,
    score,
    preferKind: "line",
    category: "Climate",
  };
}

function hook_gdacs(
  n: number,
  sample: QueryResult,
  _chart: ChartRecommendation,
): DiscoverHookResult {
  let red = 0;
  let orange = 0;
  let green = 0;
  let worst = "";
  let worstScore = -Infinity;
  let worstType = "";
  
  for (let r = 0; r < sample.rows.length; r++) {
    const lvl = strAt(sample, r, "alert_level");
    const sc = numAt(sample, r, "alert_score");
    const title = strAt(sample, r, "title");
    const eventType = strAt(sample, r, "event_type");
    
    if (lvl === "Red") {
      red += 1;
      if (!worst && sc > worstScore) {
        worstScore = sc;
        worst = title;
        worstType = eventType;
      }
    } else if (lvl === "Orange") {
      orange += 1;
      if (red === 0 && sc > worstScore) {
        worstScore = sc;
        worst = title;
        worstType = eventType;
      }
    } else {
      green += 1;
    }
  }
  
  let hook = "";
  let blurb = "";
  let score = 78;
  
  if (red > 0) {
    hook = `${red} RED disaster alert${red > 1 ? "s" : ""} — immediate action required`;
    blurb = worst && worstType ? `${worstType}: ${worst}` : "Major disasters underway";
    score = 98;
  } else if (orange > 2) {
    hook = `${orange} orange disaster alerts worldwide`;
    blurb = worst && worstType ? `Significant: ${worst}` : "Multiple developing disasters";
    score = 90;
  } else if (orange > 0) {
    hook = `${orange} orange disaster alert${orange > 1 ? "s" : ""}`;
    blurb = worst && worstType ? `${worstType}: ${worst}` : "Moderate impact events";
    score = 85;
  } else if (n > 0) {
    hook = `${n} disasters being tracked`;
    blurb = green > 0 ? `${green} green alerts — minimal impact` : "Global disaster monitoring";
    score = 75;
  } else {
    hook = "No active major disasters";
    blurb = "Quiet worldwide";
    score = 60;
  }
  
  return {
    hook,
    blurb,
    score,
    preferKind: "geoBubbles",
    category: "Earth",
  };
}

function hook_buoys(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  let maxWave = -Infinity;
      let station = "";
      for (let r = 0; r < sample.rows.length; r++) {
        const h = numAt(sample, r, "wave_height_m");
        if (h > maxWave) {
          maxWave = h;
          station = strAt(sample, r, "station");
        }
      }
      return {
        hook: Number.isFinite(maxWave) ? `${maxWave.toFixed(1)} m waves at buoy ${station}` : `${n} ocean buoys reporting`,
        blurb: chart.subtitle || "Waves, wind, and water temperature at sea.",
        score: 76 + Math.min(14, Math.max(0, maxWave) * 2),
        preferKind: "geoBubbles",
        category: "Earth",
      };
}

function hook_mbta(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  return {
        hook: `${n} MBTA vehicles moving in Boston`,
        blurb: chart.subtitle || "Every bus and train, live.",
        score: 82,
        preferKind: "geoPoints",
        category: "Cities",
      };
}

function hook_aurora(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  let peakN = -Infinity;
      let peakS = -Infinity;
      for (let r = 0; r < sample.rows.length; r++) {
        const p = numAt(sample, r, "probability");
        if (!Number.isFinite(p)) continue;
        if (numAt(sample, r, "latitude") >= 0) peakN = Math.max(peakN, p);
        else peakS = Math.max(peakS, p);
      }
      const peak = Math.max(peakN, peakS);
      if (!Number.isFinite(peak)) {
        return {
          hook: "Aurora forecast map",
          blurb: chart.subtitle || "Where the northern and southern lights are likely.",
          score: 65,
          preferKind: "geoBubbles",
          category: "Space",
        };
      }
      return {
        hook: peak >= 50 ? `Strong aurora: up to ${Math.round(peak)}% chance overhead` : `Aurora chance peaks at ${Math.round(peak)}% right now`,
        blurb: chart.subtitle || "Where the northern and southern lights are likely.",
        score: 70 + Math.min(25, peak / 3),
        preferKind: "geoBubbles",
        category: "Space",
      };
}

function hook_asteroids(
  n: number,
  sample: QueryResult,
  _chart: ChartRecommendation,
): DiscoverHookResult {
  let closest = Infinity;
  let name = "";
  
  // Also track if there are any truly close flybys
  const closeApproaches: Array<{ name: string; distance: number; size: number }> = [];
  
  for (let r = 0; r < sample.rows.length; r++) {
    const d = numAt(sample, r, "distance_ld");
    if (d < closest) {
      closest = d;
      name = strAt(sample, r, "designation") || strAt(sample, r, "name");
    }
    // Track close approaches (< 0.5 LD)
    if (d < 0.5 && d > 0) {
      closeApproaches.push({
        name: strAt(sample, r, "designation") || strAt(sample, r, "name"),
        distance: d,
        size: numAt(sample, r, "diameter_m"),
      });
    }
  }
  
  if (closeApproaches.length > 0) {
    // Sort by distance
    closeApproaches.sort((a, b) => a.distance - b.distance);
    const closestClose = closeApproaches[0]!;
    const size = Math.round(closestClose.size);
    
    if (closestClose.distance < 0.2) {
      const hook = `${closestClose.name} passes at ${closestClose.distance.toFixed(2)} LD · ${size}m wide`;
      return {
        hook,
        blurb: "Potentially hazardous close approach in the next 60 days",
        score: 97,
        preferKind: "bubble",
        category: "Space",
      };
    }
    
    return {
      hook: `${closestClose.name} flyby · ${closestClose.distance.toFixed(2)} LD from Earth`,
      blurb: `${n} close approaches tracked · ${size}m diameter asteroid`,
      score: 92,
      preferKind: "bubble",
      category: "Space",
    };
  }
  
  if (Number.isFinite(closest) && closest < 1) {
    return {
      hook: `${name} passes within ${closest.toFixed(1)}× the Moon's distance`,
      blurb: `${n} asteroid approaches in the next 60 days`,
      score: 94,
      preferKind: "bubble",
      category: "Space",
    };
  }
  
  if (Number.isFinite(closest)) {
    return {
      hook: `${name} flies by at ${closest.toFixed(1)}× lunar distance`,
      blurb: `${n} close approaches tracked in the next 60 days`,
      score: 84,
      preferKind: "bubble",
      category: "Space",
    };
  }
  
  return {
    hook: "Asteroids passing Earth soon",
    blurb: `${n} close approaches in the next 60 days`,
    score: 70,
    preferKind: "bubble",
    category: "Space",
  };
}

function hook_steam(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  const peak = maxFiniteAt(sample, "peak_players");
      const name = peak ? strAt(sample, peak.row, "name") : "";
      return {
        hook: name
          ? `${name} · ${Math.round(peak!.value).toLocaleString()} playing now`
          : "What gamers are playing",
        blurb: chart.subtitle || "Live concurrent players (CCU) on Steam.",
        score: 83,
        preferKind: "bar",
        category: "Culture",
      };
}

function hook_bitcoin(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  const counts = new Map<string, number>();
      for (let r = 0; r < sample.rows.length; r++) {
        const p = strAt(sample, r, "pool");
        if (p) counts.set(p, (counts.get(p) ?? 0) + 1);
      }
      const [pool, blocks] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
      return {
        hook: pool ? `${pool} mined ${blocks} of the last ${n} Bitcoin blocks` : `The last ${n} Bitcoin blocks`,
        blurb: chart.subtitle || chart.title,
        score: 80,
        preferKind: "bar",
        category: "Markets",
      };
}

function hook_debt(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  let latest = "";
  let total = NaN;
  for (let r = 0; r < sample.rows.length; r++) {
    const d = strAt(sample, r, "record_date");
    if (d > latest) {
      latest = d;
      total = numAt(sample, r, "total_debt");
    }
  }
  const series = monthlySeries(sample, "record_date", "total_debt");
  const trillions = series.map((p) => ({ ...p, y: p.y / 1e12 }));
  const nowT = Number.isFinite(total) ? total / 1e12 : 0;
  const nextRound = Math.ceil(nowT + 0.01);
  const crossing = trendCrossing(trillions, nextRound, true);
  const anomaly = recentAnomaly(trillions, 12, 3.5, 6);
  if (crossing) {
    return {
      hook: `US debt on pace to cross $${nextRound}T`,
      blurb: `Projected around ${monthName(crossing)} · now $${nowT.toFixed(2)}T`,
      score: 92,
      preferKind: "line",
      preferKinds: ["line", "area"],
      preferField: "total_debt",
      category: "Economy",
    };
  }
  return {
    hook: Number.isFinite(total) ? `US debt: $${nowT.toFixed(2)} trillion` : "US national debt since 1993",
    blurb: anomaly
      ? `A recent spike stands out on the long debt curve · ${chart.subtitle || chart.title}`
      : chart.subtitle || chart.title,
    score: anomaly ? 86 : 81,
    preferKind: "line",
    preferKinds: ["line", "area"],
    category: "Economy",
  };
}

function hook_usafacts_states(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  // Richest state in the newest vintage; real income since the first vintage; who grew most;
  // how many states saw (survey) unemployment rise vs the prior vintage.
  const years = new Set<number>();
  for (let r = 0; r < sample.rows.length; r++) {
    const y = numAt(sample, r, "yr");
    if (Number.isFinite(y)) years.add(y);
  }
  const sorted = [...years].sort((a, b) => a - b);
  const latest = sorted.at(-1) ?? NaN;
  const prior = sorted.at(-2) ?? NaN;
  const first = sorted[0] ?? NaN;
  const unempPrior = new Map<string, number>();
  const popFirst = new Map<string, number>();
  const realFirst: number[] = [];
  const realLatest: number[] = [];
  let topIncome = -Infinity;
  let topState = "";
  for (let r = 0; r < sample.rows.length; r++) {
    const y = numAt(sample, r, "yr");
    const st = strAt(sample, r, "state_abbr");
    const real = numAt(sample, r, "real_median_income");
    if (Number.isFinite(real) && y === first) realFirst.push(real);
    if (Number.isFinite(real) && y === latest) realLatest.push(real);
    if (y === prior) unempPrior.set(st, numAt(sample, r, "unemployment_rate"));
    if (y === first) popFirst.set(st, numAt(sample, r, "population"));
    if (y !== latest) continue;
    const inc = numAt(sample, r, "median_household_income");
    if (inc > topIncome) {
      topIncome = inc;
      topState = strAt(sample, r, "state_name");
    }
  }
  let rose = 0;
  let compared = 0;
  let growName = "";
  let growPct = -Infinity;
  for (let r = 0; r < sample.rows.length; r++) {
    if (numAt(sample, r, "yr") !== latest) continue;
    const st = strAt(sample, r, "state_abbr");
    const before = unempPrior.get(st);
    const now = numAt(sample, r, "unemployment_rate");
    if (before != null && Number.isFinite(before) && Number.isFinite(now)) {
      compared++;
      if (now > before) rose++;
    }
    const p0 = popFirst.get(st);
    const p1 = numAt(sample, r, "population");
    if (p0 && Number.isFinite(p1) && latest > first) {
      const g = (p1 / p0 - 1) * 100;
      if (g > growPct) {
        growPct = g;
        growName = strAt(sample, r, "state_name");
      }
    }
  }
  const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
  const realChange = (mean(realLatest) / mean(realFirst) - 1) * 100;
  if (topState && Number.isFinite(topIncome)) {
    const realLine = Number.isFinite(realChange) && latest > first
      ? `After inflation, the typical state's median income is ${realChange >= 0 ? "up" : "down"} ${Math.abs(realChange).toFixed(1)}% since ${first}.`
      : "";
    const bits = [
      growName && Number.isFinite(growPct) ? `${growName} grew fastest (+${growPct.toFixed(1)}% people).` : "",
      compared ? `Unemployment rose in ${rose} of ${compared} states vs ${prior}.` : "",
      `${topState}'s nominal median is $${Math.round(topIncome).toLocaleString("en-US")} (${latest}).`,
    ].filter(Boolean);
    const leadReal = Number.isFinite(realChange) && latest > first && Math.abs(realChange) >= 5;
    return {
      hook: leadReal
        ? `Typical state income is ${realChange >= 0 ? "up" : "down"} ${Math.abs(realChange).toFixed(1)}% after inflation since ${first}`
        : `${topState} earns the most · $${Math.round(topIncome).toLocaleString("en-US")} median income (${latest})`,
      blurb: [leadReal ? "" : realLine, `${chart.subtitle || chart.title}.`, ...bits].filter(Boolean).join(" "),
      score: leadReal ? 86 : 84,
      preferKind: leadReal ? "line" : "choropleth",
      preferKinds: ["line", "choropleth", "bar"],
      preferField: leadReal ? "real_median_income" : "median_household_income",
      category: "Economy",
    };
  }
  return {
    hook: "Income, poverty, and jobs in every state",
    blurb: chart.subtitle || chart.title,
    score: 74,
    preferKind: "choropleth",
    category: "Economy",
  };
}

/** Economy readings worth leading with when they reach a level not seen in a decade or more. */
const NATION_EXTREMES: { field: string; label: string; worse: "high" | "low"; unit: "%" | "$" | "k" }[] = [
  { field: "treasury_10y_rate", label: "The 10-year Treasury rate is", worse: "high", unit: "%" },
  { field: "unemployment_rate", label: "Unemployment is", worse: "high", unit: "%" },
  { field: "inflation_yoy_pct", label: "Inflation is", worse: "high", unit: "%" },
  { field: "fed_funds_rate", label: "The fed funds rate is", worse: "high", unit: "%" },
  { field: "gas_price_usd", label: "Gas costs", worse: "high", unit: "$" },
  { field: "job_openings_k", label: "Job openings are at", worse: "low", unit: "k" },
  { field: "housing_starts_k", label: "Housing starts are at", worse: "low", unit: "k" },
];

function hook_usafacts_nation(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  // Lead with the jobs report: jobs added last month + unemployment; inflation, rates,
  // an inverted yield curve, or an NBER recession go in the blurb.
  let latest = "";
  let row = -1;
  for (let r = 0; r < sample.rows.length; r++) {
    const m = strAt(sample, r, "month");
    if (m > latest && Number.isFinite(numAt(sample, r, "unemployment_rate"))) {
      latest = m;
      row = r;
    }
  }
  if (row >= 0) {
    const unemp = numAt(sample, row, "unemployment_rate");
    const infl = numAt(sample, row, "inflation_yoy_pct");
    const jobs = numAt(sample, row, "jobs_added_k");
    const ff = numAt(sample, row, "fed_funds_rate");
    const t10 = numAt(sample, row, "treasury_10y_rate");
    const inRecession = strAt(sample, row, "recession") === "Recession";
    const when = usMonthLabel(latest);
    const jobsText = Number.isFinite(jobs) ? `${jobs >= 0 ? "+" : "−"}${formatThousands(Math.abs(jobs))} jobs` : "";
    const extras = [
      Number.isFinite(infl) ? `inflation ${infl.toFixed(1)}%` : "",
      Number.isFinite(ff) ? `fed funds ${ff.toFixed(2)}%` : "",
      Number.isFinite(ff) && Number.isFinite(t10) && t10 < ff ? "yield curve inverted" : "",
      inRecession ? "in an NBER recession" : "",
    ].filter(Boolean);
    // A reading not seen in 10+ years (the 10-year yield at a 24-year high) outranks a routine jobs report.
    const rare = NATION_EXTREMES.map((m) => ({ m, e: extremeSince(monthlySeries(sample, "month", m.field), m.worse) }))
      .filter((x): x is { m: (typeof NATION_EXTREMES)[number]; e: NonNullable<ReturnType<typeof extremeSince>> } => !!x.e && (x.e.record || x.e.months >= 120))
      .sort((a, b) => (b.e.record ? 1e6 : b.e.months) - (a.e.record ? 1e6 : a.e.months))[0];
    if (rare) {
      const { m, e } = rare;
      const word = m.worse === "high" ? "highest" : "lowest";
      const value = m.unit === "%" ? `${e.latest.y.toFixed(2)}%` : m.unit === "$" ? `$${e.latest.y.toFixed(2)}` : `${Math.round(e.latest.y).toLocaleString("en-US")}k`;
      return {
        hook: `${m.label} ${value} — ${e.record ? "a record since 1990" : `${word} since ${monthName(e.since!.t)}`}`,
        blurb: [`${jobsText ? `${jobsText} in ${when}, ` : ""}unemployment ${unemp.toFixed(1)}%.`, extras.length ? `${extras.join(" · ")}.` : ""].filter(Boolean).join(" "),
        score: 86 + Math.min(6, Math.round(e.months / 60)),
        preferKind: "line",
        preferKinds: ["line", "area", "bar"],
        preferField: m.field,
        category: "Economy",
      };
    }
    return {
      hook: jobsText
        ? `${jobsText} in ${when} · unemployment ${unemp.toFixed(1)}%`
        : `US unemployment ${unemp.toFixed(1)}%${Number.isFinite(infl) ? ` · inflation ${infl.toFixed(1)}%` : ""} (${when})`,
      blurb: [`${chart.subtitle || chart.title}.`, extras.length ? `${extras.join(" · ")}.` : ""].filter(Boolean).join(" "),
      score: 80 + (Number.isFinite(infl) && infl >= 3 ? 4 : 0) + (Number.isFinite(jobs) && jobs < 0 ? 4 : 0) + (inRecession ? 3 : 0),
      // The "Jobs added, last 12 months" bars carry the headline number.
      preferKind: jobsText ? "bar" : "line",
      preferKinds: jobsText ? ["bar", "line", "area"] : ["line", "area", "bar"],
      category: "Economy",
    };
  }
  return {
    hook: "The US economy since 1990",
    blurb: chart.subtitle || chart.title,
    score: 74,
    preferKind: "line",
    category: "Economy",
  };
}

function hook_usafacts_state_jobs(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  // How many states saw the official jobless rate rise (or fall) over the past year.
  let latest = "";
  for (let r = 0; r < sample.rows.length; r++) {
    const m = strAt(sample, r, "month");
    if (m > latest && Number.isFinite(numAt(sample, r, "unemployment_rate"))) latest = m;
  }
  let rose = 0;
  let fell = 0;
  let compared = 0;
  let top = -Infinity;
  let topState = "";
  for (let r = 0; r < sample.rows.length; r++) {
    if (strAt(sample, r, "month") !== latest) continue;
    const rate = numAt(sample, r, "unemployment_rate");
    const d = numAt(sample, r, "unemployment_change_yoy");
    if (Number.isFinite(rate) && rate > top) {
      top = rate;
      topState = strAt(sample, r, "state_name");
    }
    if (!Number.isFinite(d)) continue;
    compared++;
    // BLS publishes one decimal, so anything within ±0.05 pp is no change.
    if (d > 0.05) rose++;
    else if (d < -0.05) fell++;
  }
  if (latest && compared) {
    const up = rose >= fell;
    const stateSeries = topState
      ? monthlySeries(
          {
            columns: sample.columns,
            types: sample.types,
            rows: sample.rows.filter((r) => String(r[sample.columns.indexOf("state_name")] ?? "") === topState),
            total_rows: sample.rows.length,
          },
          "month",
          "unemployment_rate",
        )
      : [];
    const stateExt = stateSeries.length >= 3 ? extremeSince(stateSeries, "high") : null;
    const signalNote = stateExt?.record
      ? `${topState} hit a record high in loaded history.`
      : stateExt?.since && stateExt.months >= 12
        ? `${topState} highest since ${monthName(stateExt.since.t)}.`
        : "";
    return {
      hook: `Unemployment ${up ? "rose" : "fell"} in ${up ? rose : fell} of ${compared} states over the past year (${usMonthLabel(latest)})`,
      blurb: [`${chart.subtitle || chart.title}.`, topState ? `Highest now: ${topState} at ${top.toFixed(1)}%.` : "", signalNote].filter(Boolean).join(" "),
      score: 81 + (up && rose / compared >= 0.6 ? 4 : 0),
      preferKind: "choropleth",
      category: "Economy",
    };
  }
  return {
    hook: "Unemployment in every state since 2008",
    blurb: chart.subtitle || chart.title,
    score: 74,
    preferKind: "choropleth",
    category: "Economy",
  };
}

/** "$1.06T" / "$970B" for an amount in billions. */
function formatBillions(b: number): string {
  const sign = b < 0 ? "−" : "";
  const a = Math.abs(b);
  return a >= 1000 ? `${sign}$${(a / 1000).toFixed(2)}T` : `${sign}$${a.toFixed(a >= 100 ? 0 : 1)}B`;
}

function hook_usafacts_budget(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  // Lead with what the debt costs: interest's share of every tax dollar and where its recent
  // trend points (Loom's "Recent trend" forecast). Interest vs defense, the deficit and any
  // anomaly in tariff receipts go in the blurb.
  const share = monthlySeries(sample, "month", "interest_share_pct");
  const latest = share.at(-1);
  if (latest) {
    const ahead = trendForecast(share, 24, "holt");
    const interest = monthlySeries(sample, "month", "net_interest_ttm_b");
    const defense = monthlySeries(sample, "month", "defense_ttm_b");
    const passed = firstCrossAbove(interest, defense);
    const deficit = monthlySeries(sample, "month", "deficit_ttm_b").at(-1);
    const tariffs = recentAnomaly(monthlySeries(sample, "month", "customs_duties_b"), 12, 3.5, 6);
    const extras = [
      interest.at(-1) && passed
        ? `Net interest (${formatBillions(interest.at(-1)!.y)} over 12 months) has outrun defense since ${monthName(passed)}.`
        : "",
      deficit ? `The 12-month deficit is ${formatBillions(deficit.y)}.` : "",
      tariffs
        ? `Tariff receipts broke pattern in ${monthName(tariffs.t)}: ${formatBillions(tariffs.y)} against a typical ${formatBillions(tariffs.baseline)}.`
        : "",
    ].filter(Boolean);
    const cents = (v: number) => `${v.toFixed(1)}¢`;
    const trend = ahead && ahead.y > latest.y + 0.2 ? ` — the recent trend points to ${cents(ahead.y)} by ${monthName(ahead.t)}` : "";
    return {
      hook: `Interest takes ${cents(latest.y)} of every federal tax dollar${trend}`,
      blurb: [`${chart.subtitle || chart.title}.`, ...extras].join(" "),
      score: 84 + (latest.y >= 15 ? 4 : 0) + (ahead && ahead.y > latest.y ? 2 : 0),
      preferKind: "line",
      preferField: "interest_share_pct",
      category: "Economy",
    };
  }
  return { hook: "Every dollar in and out of the Treasury", blurb: chart.subtitle || chart.title, score: 74, preferKind: "line", category: "Economy" };
}

function hook_usafacts_budget_lines(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  // Where net interest ranks among spending lines (12-month totals), first month vs newest.
  const at = (c: string) => sample.columns.indexOf(c);
  const [mi, fi, li, ti] = [at("month"), at("flow"), at("line"), at("amount_ttm_b")];
  const byMonth = new Map<string, { line: string; v: number }[]>();
  for (const r of sample.rows) {
    if (r[fi] !== "Outlays" || String(r[li]).startsWith("Other")) continue;
    const v = Number(r[ti]);
    if (r[ti] == null || !Number.isFinite(v)) continue;
    const m = String(r[mi]);
    byMonth.set(m, [...(byMonth.get(m) ?? []), { line: String(r[li]), v }]);
  }
  const months = [...byMonth.keys()].sort();
  const rankIn = (m: string | undefined) => {
    const lines = m ? [...(byMonth.get(m) ?? [])].sort((a, b) => b.v - a.v) : [];
    const i = lines.findIndex((l) => l.line === "Net interest");
    return i < 0 ? null : { rank: i + 1, of: lines.length, v: lines[i]!.v };
  };
  const first = rankIn(months[0]);
  const now = rankIn(months.at(-1));
  if (first && now) {
    const climbed = now.rank < first.rank;
    return {
      hook: climbed
        ? `Net interest climbed from #${first.rank} to #${now.rank} in federal spending`
        : `Net interest is #${now.rank} of ${now.of} spending lines`,
      blurb: `${chart.subtitle || chart.title}. ${formatBillions(now.v)} over the 12 months to ${monthName(months.at(-1)!)}, up from ${formatBillions(first.v)} in the 12 months to ${monthName(months[0]!)}.`,
      score: 82 + (climbed ? 4 : 0),
      preferKind: "bump",
      category: "Economy",
    };
  }
  return { hook: "Where federal money comes from and goes", blurb: chart.subtitle || chart.title, score: 74, preferKind: "bump", category: "Economy" };
}

/** Household strain measures, in reading order, with the direction that means trouble. */
const HOUSEHOLD_STRAIN: { field: string; label: string; worse: "high" | "low"; unit: "%" | "years" | "k" }[] = [
  { field: "card_delinquency_pct", label: "Credit card delinquency", worse: "high", unit: "%" },
  { field: "consumer_delinquency_pct", label: "Consumer loan delinquency", worse: "high", unit: "%" },
  { field: "mortgage_delinquency_pct", label: "Mortgage delinquency", worse: "high", unit: "%" },
  { field: "debt_service_pct", label: "Debt payments' share of income", worse: "high", unit: "%" },
  { field: "saving_rate_pct", label: "The saving rate", worse: "low", unit: "%" },
  { field: "home_price_years_of_pay", label: "A home's price in years of pay", worse: "high", unit: "years" },
  { field: "rental_vacancy_pct", label: "Rental vacancy", worse: "high", unit: "%" },
  { field: "initial_claims_k", label: "Weekly jobless claims", worse: "high", unit: "k" },
  { field: "prime_age_employment_pct", label: "Prime-age employment", worse: "low", unit: "%" },
];

function hook_usafacts_household(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  // The strain measure at its most unusual: a record, else the longest "highest / lowest since".
  const fmt = (v: number, unit: "%" | "years" | "k") => (unit === "%" ? `${v.toFixed(2)}%` : unit === "years" ? `${v.toFixed(1)} years` : `${Math.round(v)}k`);
  let best: { m: (typeof HOUSEHOLD_STRAIN)[number]; e: NonNullable<ReturnType<typeof extremeSince>>; points: ReturnType<typeof monthlySeries> } | null = null;
  for (const m of HOUSEHOLD_STRAIN) {
    const points = monthlySeries(sample, "quarter", m.field);
    const e = extremeSince(points, m.worse);
    if (!e || e.months < 12) continue;
    const weight = e.record ? e.months + 600 : e.months;
    const bestWeight = best ? (best.e.record ? best.e.months + 600 : best.e.months) : -1;
    if (weight > bestWeight) best = { m, e, points };
  }
  if (best) {
    const { m, e, points } = best;
    const word = m.worse === "high" ? "highest" : "lowest";
    const when = e.record ? `a record since ${monthName(points[0]!.t).slice(-4)}` : `${word} since ${monthName(e.since!.t)}`;
    const ahead = trendForecast(points, 8, "holt", 40);
    const worsening = ahead && (m.worse === "high" ? ahead.y > e.latest.y : ahead.y < e.latest.y);
    return {
      hook: `${m.label}: ${fmt(e.latest.y, m.unit)}, ${when}`,
      blurb: [
        `${chart.subtitle || chart.title}.`,
        worsening ? `On its recent trend: ${fmt(ahead!.y, m.unit)} by ${monthName(ahead!.t)}.` : "",
      ].filter(Boolean).join(" "),
      score: 80 + Math.min(8, Math.round(e.months / 24)) + (e.record ? 2 : 0),
      preferKind: "line",
      preferField: m.field,
      category: "Economy",
    };
  }
  return { hook: "How American households are holding up", blurb: chart.subtitle || chart.title, score: 74, preferKind: "line", category: "Economy" };
}

/** "Oct 2026" for a "YYYY-MM-DD" month. */
function usMonthLabel(month: string): string {
  return new Date(`${month.slice(0, 7)}-15T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}

/** Thousands of jobs → "142k" / "1.4M". */
function formatThousands(k: number): string {
  return k >= 1000 ? `${(k / 1000).toFixed(1)}M` : `${Math.round(k)}k`;
}

function hook_wiki(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  const titleCounts = new Map<string, number>();
  for (let r = 0; r < Math.min(50, sample.rows.length); r++) {
    const title = strAt(sample, r, "title");
    if (title && title.length > 0 && title.length < 100) {
      titleCounts.set(title, (titleCounts.get(title) || 0) + 1);
    }
  }
  const [hotTopic, hotCount] = [...titleCounts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];

  if (hotTopic && hotCount >= 5) {
    return {
      hook: `${hotTopic} · ${hotCount} edits in sample`,
      blurb: chart.subtitle || "Watch the live edit stream",
      score: 86,
      preferKind: "bar",
      category: "Culture",
    };
  }
  return {
    hook: `${n.toLocaleString()} recent Wikipedia edits`,
    blurb: chart.subtitle || "Watch the live edit stream",
    score: 82,
    preferKind: "bar",
    category: "Culture",
  };
}

// ---- 2026-10 keyless batch ----

/** Most frequent non-empty value of a column in the sample. */
function topValue(sample: QueryResult, col: string): { value: string; count: number } | null {
  const counts = new Map<string, number>();
  for (let r = 0; r < sample.rows.length; r++) {
    const v = strAt(sample, r, col);
    if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? { value: best[0], count: best[1] } : null;
}

function hook_fireballs(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const big = maxFiniteAt(sample, "impact_kt");
  const when = big ? strAt(sample, big.row, "ts").slice(0, 10) : "";
  return {
    hook: big && big.value >= 1
      ? `A ${big.value.toFixed(1)} kt fireball${when ? ` on ${when}` : ""}`
      : `${n} fireballs seen from orbit`,
    blurb: chart.subtitle || "Bright meteors caught by government sensors.",
    score: 78 + Math.min(12, (big?.value ?? 0) / 2),
    preferKind: "geoBubbles",
    category: "Space",
  };
}

function hook_satellites(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  return {
    hook: `${n} satellites bright enough to see tonight`,
    blurb: chart.subtitle || "Orbits of the naked-eye sky.",
    score: 74,
    preferKind: "scatter",
    category: "Space",
  };
}

function hook_internet_outages(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const top = topValue(sample, "country");
  const worst = maxFiniteAt(sample, "drop_pct");
  return {
    hook: top
      ? `Internet outages: ${top.value} flagged ${top.count}× this week`
      : `${n} internet outage alerts this week`,
    blurb: worst ? `Deepest drop: ${Math.round(worst.value)}% below normal` : chart.subtitle,
    score: 80 + Math.min(10, n / 50),
    preferKind: "bar",
    category: "Global",
  };
}

function hook_faa_delays(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const worst = maxFiniteAt(sample, "max_delay_min");
  const stops = sample.rows.filter((_, r) => strAt(sample, r, "status_type") === "Ground stop").length;
  if (stops > 0) {
    return { hook: `${stops} US airport ground stop${stops === 1 ? "" : "s"} right now`, blurb: chart.subtitle, score: 90, preferKind: "bar", category: "Transit" };
  }
  return {
    hook: worst ? `${strAt(sample, worst.row, "airport")}: delays up to ${Math.round(worst.value)} min` : `${n} US airport status notices`,
    blurb: chart.subtitle || "FAA airport status right now.",
    score: n > 0 ? 76 + Math.min(10, (worst?.value ?? 0) / 15) : 50,
    preferKind: "bar",
    category: "Transit",
  };
}

function hook_lobbying(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const big = maxFiniteAt(sample, "amount_usd");
  return {
    hook: big
      ? `${strAt(sample, big.row, "client")}: $${Math.round(big.value).toLocaleString()} in lobbying`
      : `${n} new lobbying filings`,
    blurb: chart.subtitle || "Who lobbies Congress, and on what.",
    score: 77,
    preferKind: "bar",
    category: "US",
  };
}

function hook_fda_recalls(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const classOne = sample.rows.filter((_, r) => strAt(sample, r, "classification") === "Class I").length;
  return {
    hook: classOne ? `${classOne} serious (Class I) FDA recalls` : `${n} recent FDA recalls`,
    blurb: chart.subtitle || "Food, drug, and device recalls.",
    score: 78 + Math.min(10, classOne / 5),
    preferKind: "bar",
    category: "Health",
  };
}

function hook_vehicle_recalls(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const big = maxFiniteAt(sample, "potentially_affected");
  return {
    hook: big && big.value >= 10_000
      ? `${strAt(sample, big.row, "manufacturer")} recalls ${Math.round(big.value).toLocaleString()} vehicles`
      : `${n} new vehicle recalls`,
    blurb: chart.subtitle || strAt(sample, big?.row ?? 0, "subject"),
    score: 76 + Math.min(12, Math.log10(Math.max(1, big?.value ?? 1)) * 2),
    preferKind: "bar",
    category: "Transit",
  };
}

function hook_arxiv(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const top = topValue(sample, "primary_category");
  return {
    hook: top ? `${top.value} leads ${n} new arXiv papers` : `${n} new arXiv papers`,
    blurb: chart.subtitle || "What researchers just posted.",
    score: 75,
    preferKind: "bar",
    category: "News",
  };
}

function hook_github_events(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const top = topValue(sample, "event_type");
  return {
    hook: top ? `${Math.round((top.count / Math.max(1, n)) * 100)}% of GitHub activity is ${top.value}` : `${n} public GitHub events`,
    blurb: chart.subtitle || "What developers are doing right now.",
    score: 72,
    preferKind: "bar",
    category: "Culture",
  };
}

function hook_books(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  let title = "";
  for (let r = 0; r < sample.rows.length; r++) {
    if (strAt(sample, r, "site") === "Open Library" && numAt(sample, r, "rank") === 1) title = strAt(sample, r, "title");
  }
  return {
    hook: title ? `Most-read book today: ${title}` : `${n} trending books`,
    blurb: chart.subtitle || "Open Library and Project Gutenberg.",
    score: 74,
    preferKind: "bar",
    category: "Culture",
  };
}

function hook_nyc_inspections(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const worst = maxFiniteAt(sample, "score");
  return {
    hook: worst && worst.value >= 28
      ? `${strAt(sample, worst.row, "restaurant")} scored ${worst.value} on inspection`
      : `${n} NYC restaurant inspection findings`,
    blurb: chart.subtitle || "Grades, scores, and violations.",
    score: 76,
    preferKind: "geoPoints",
    category: "Cities",
  };
}

function hook_chicago_crime(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const top = topValue(sample, "primary_type");
  return {
    hook: top ? `${top.value.toLowerCase()} leads Chicago's latest ${n} reports` : `${n} Chicago crime reports`,
    blurb: chart.subtitle || "Block-level police reports.",
    score: 74,
    preferKind: "geoPoints",
    category: "Cities",
  };
}

function hook_nyc_parking(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const top = topValue(sample, "violation");
  return {
    hook: top ? `NYC's top ticket: ${top.value.toLowerCase()}` : `${n} NYC parking tickets`,
    blurb: chart.subtitle || "Violations and fines.",
    score: 70,
    preferKind: "bar",
    category: "Cities",
  };
}

function hook_powerball(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const top = topValue(sample, "powerball");
  return {
    hook: top ? `Powerball ${top.value} is the most-drawn red ball` : `${n} Powerball draws`,
    blurb: chart.subtitle || "Every drawing since 2010.",
    score: 72,
    preferKind: "bar",
    category: "Culture",
  };
}

function hook_fed_spending(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const big = maxFiniteAt(sample, "pct_of_total");
  return {
    hook: big ? `${strAt(sample, big.row, "agency")} holds ${big.value.toFixed(1)}% of the federal budget` : `${n} federal agencies' budgets`,
    blurb: chart.subtitle || "Budget authority, obligations, outlays.",
    score: 78,
    preferKind: "bar",
    category: "Economy",
  };
}

function hook_bikeshare(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const empty = sample.rows.filter((_, r) => numAt(sample, r, "bikes_available") === 0).length;
  return {
    hook: empty ? `${empty} bike share docks sit empty right now` : `${n} bike share docks in 3 cities`,
    blurb: chart.subtitle || "Chicago, DC, and San Francisco.",
    score: 76,
    preferKind: "geoPoints",
    category: "Transit",
  };
}

function hook_bluesky(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  let tag = "";
  let best = -1;
  for (let r = 0; r < sample.rows.length; r++) {
    if (strAt(sample, r, "dimension") !== "hashtag") continue;
    const p = numAt(sample, r, "posts");
    if (p > best) {
      best = p;
      tag = strAt(sample, r, "key");
    }
  }
  return {
    hook: tag ? `${tag} is trending on Bluesky` : "Bluesky posts per minute, live",
    blurb: chart.subtitle || "Languages and hashtags, counted.",
    score: 80,
    preferKind: "bar",
    category: "Culture",
  };
}

function hook_bgp(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  let asn = "";
  let best = -1;
  for (let r = 0; r < sample.rows.length; r++) {
    if (strAt(sample, r, "dimension") !== "origin_asn") continue;
    const a = numAt(sample, r, "announcements");
    if (a > best) {
      best = a;
      asn = strAt(sample, r, "key");
    }
  }
  return {
    hook: asn ? `${asn} is the noisiest network on the internet right now` : "Live internet routing updates",
    blurb: chart.subtitle || "BGP announcements and withdrawals.",
    score: 73,
    preferKind: "bar",
    category: "Global",
  };
}

function hook_nobel(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const top = topValue(sample, "category");
  return {
    hook: top ? `${top.value} leads the Nobel prize count` : `${n} Nobel Prize laureates`,
    blurb: chart.subtitle || "Every award since 1901.",
    score: 78,
    preferKind: "bar",
    category: "Culture",
  };
}

function hook_trivia(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const top = topValue(sample, "category");
  return {
    hook: top ? `Quiz night: ${top.count} questions on ${top.value}` : `${n} trivia questions ready`,
    blurb: chart.subtitle || "Categories, difficulty, and types.",
    score: 74,
    preferKind: "bar",
    category: "Culture",
  };
}

function hook_pokemon(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const best = maxFiniteAt(sample, "total");
  return {
    hook: best ? `${strAt(sample, best.row, "name")} has the highest Gen‑1 base stats` : `${n} Pokémon from Gen 1`,
    blurb: chart.subtitle || "Types, size, and battle stats.",
    score: 82,
    preferKind: "scatter",
    category: "Culture",
  };
}

function hook_met(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const top = topValue(sample, "department");
  return {
    hook: top ? `${top.value} holds the most of today's Met sample` : `${n} objects from the Met collection`,
    blurb: chart.subtitle || "Departments, cultures, and public-domain art.",
    score: 76,
    preferKind: "bar",
    category: "Culture",
  };
}

function hook_openfood(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const top = topValue(sample, "nutriscore");
  return {
    hook: top ? `Nutri-Score ${top.value} is the most common grade` : `${n} packaged foods`,
    blurb: chart.subtitle || "Brands, Nutri-Score, and nutrition per 100 g.",
    score: 75,
    preferKind: "bar",
    category: "Health",
  };
}

function hook_radio(n: number, sample: QueryResult, chart: ChartRecommendation): DiscoverHookResult {
  const best = maxFiniteAt(sample, "votes");
  return {
    hook: best ? `${strAt(sample, best.row, "name")} leads the radio vote` : `${n} internet radio stations`,
    blurb: chart.subtitle || "Countries, codecs, and popularity.",
    score: 73,
    preferKind: "bar",
    category: "Culture",
  };
}

function hookDefault(
  n: number,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  return {
      hook: chart.title,
      blurb: chart.subtitle,
      score: chart.score,
      category: "Live",
    };
}

export const DISCOVER_HOOKS: { [K in SourceKind | "wiki"]: DiscoverHookFn } = {
  "usgs": hook_usgs,
  "hn": hook_hn,
  "lobsters": hook_lobsters,
  "firms": hook_firms,
  "nwis": hook_nwis,
  "starlink": hook_starlink,
  "crypto": hook_crypto,
  "iss": hook_iss,
  "nws": hook_nws,
  "meteo": hook_meteo,
  "world_bank": hook_world_bank,
  "aq": hook_aq,
  "fx": hook_fx,
  "fema": hook_fema,
  "opensky": hook_opensky,
  "countries": hook_countries,
  "spacex": hook_spacex,
  "nyc311": hook_nyc311,
  "covid": hook_covid,
  "launches": hook_launches,
  "eonet": hook_eonet,
  "citibike": hook_citibike,
  "spaceweather": hook_spaceweather,
  "ukcarbon": hook_ukcarbon,
  "pageviews": hook_pageviews,
  "climate": hook_climate,
  "gdacs": hook_gdacs,
  "buoys": hook_buoys,
  "mbta": hook_mbta,
  "aurora": hook_aurora,
  "asteroids": hook_asteroids,
  "steam": hook_steam,
  "bitcoin": hook_bitcoin,
  "debt": hook_debt,
  "usafacts_states": hook_usafacts_states,
  "usafacts_nation": hook_usafacts_nation,
  "usafacts_state_jobs": hook_usafacts_state_jobs,
  "usafacts_budget": hook_usafacts_budget,
  "usafacts_budget_lines": hook_usafacts_budget_lines,
  "usafacts_household": hook_usafacts_household,
  "fireballs": hook_fireballs,
  "satellites": hook_satellites,
  "internet_outages": hook_internet_outages,
  "faa_delays": hook_faa_delays,
  "lobbying": hook_lobbying,
  "fda_recalls": hook_fda_recalls,
  "vehicle_recalls": hook_vehicle_recalls,
  "arxiv": hook_arxiv,
  "github_events": hook_github_events,
  "books": hook_books,
  "nyc_inspections": hook_nyc_inspections,
  "chicago_crime": hook_chicago_crime,
  "nyc_parking": hook_nyc_parking,
  "powerball": hook_powerball,
  "fed_spending": hook_fed_spending,
  "bikeshare": hook_bikeshare,
  "bluesky": hook_bluesky,
  "bgp": hook_bgp,
  "nobel": hook_nobel,
  "trivia": hook_trivia,
  "pokemon": hook_pokemon,
  "met": hook_met,
  "openfood": hook_openfood,
  "radio": hook_radio,
  "wiki": hook_wiki,
};

export function discoverHookFor(
  kind: DiscoverKind,
  sample: QueryResult,
  chart: ChartRecommendation,
): DiscoverHookResult {
  const n = sample.rows.length;
  const fn = isDiscoverPackKind(kind) ? hookDefault : DISCOVER_HOOKS[kind];
  const result = fn(n, sample, chart);
  return {
    ...result,
    score: clampScore(applySeasonalBoost(kind, result.score)),
  };
}

/**
 * Light seasonal / time-of-day multipliers for discover ranking.
 * Kept small so severity-based scores still dominate.
 */
function applySeasonalBoost(kind: DiscoverKind, baseScore: number): number {
  const now = new Date();
  const month = now.getMonth(); // 0-11
  const hour = now.getHours();
  const dayOfWeek = now.getDay(); // 0 (Sun) - 6 (Sat)

  let boost = 1.0;

  switch (kind) {
    case "aurora":
    case "spaceweather":
      // Aurora season: autumn/winter (Sep–Mar)
      boost *= month >= 8 || month <= 2 ? 1.15 : 0.95;
      break;
    case "eonet":
    case "firms":
      // Fire season: Jun–Oct (Northern hemisphere)
      if (month >= 5 && month <= 9) boost *= 1.1;
      break;
    case "buoys":
      if (month >= 9 || month <= 3) boost *= 1.08;
      break;
    case "meteo":
    case "nws":
    case "aq":
      if (month >= 5 && month <= 8 && hour >= 12 && hour <= 18) {
        boost *= 1.08; // summer afternoon
      } else if ((month >= 11 || month <= 1) && hour >= 6 && hour <= 9) {
        boost *= 1.08; // winter morning
      }
      break;
  }

  if (dayOfWeek === 0 || dayOfWeek === 6) {
    if (kind === "steam" || kind === "pageviews" || kind === "hn") boost *= 1.05;
  } else if (
    (kind === "crypto" || kind === "fx" || kind === "bitcoin" || kind === "hn") &&
    hour >= 9 &&
    hour <= 17
  ) {
    boost *= 1.05;
  }

  boost = Math.max(0.9, Math.min(1.2, boost));
  return baseScore * boost;
}
