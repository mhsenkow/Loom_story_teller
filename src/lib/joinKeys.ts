// =================================================================
// Loom — Canonical join keys for cross-feed stories
// =================================================================
// Maps raw cell values to canonical forms for each JoinRole.
// Reuses geoAtlas alias tables. Pure TS, no DOM.
// =================================================================

import type { JoinRole } from "./sourceRegistry";

// ---- US state aliases (abbr ↔ FIPS, name → FIPS) ----

const STATE_ABBR_TO_FIPS: Record<string, string> = {
  AL: "01", AK: "02", AZ: "04", AR: "05", CA: "06", CO: "08", CT: "09", DE: "10",
  DC: "11", FL: "12", GA: "13", HI: "15", ID: "16", IL: "17", IN: "18", IA: "19",
  KS: "20", KY: "21", LA: "22", ME: "23", MD: "24", MA: "25", MI: "26", MN: "27",
  MS: "28", MO: "29", MT: "30", NE: "31", NV: "32", NH: "33", NJ: "34", NM: "35",
  NY: "36", NC: "37", ND: "38", OH: "39", OK: "40", OR: "41", PA: "42", RI: "44",
  SC: "45", SD: "46", TN: "47", TX: "48", UT: "49", VT: "50", VA: "51", WA: "53",
  WV: "54", WI: "55", WY: "56", PR: "72", VI: "78", GU: "66", AS: "60", MP: "69",
};

const STATE_NAME_TO_ABBR: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA",
  colorado: "CO", connecticut: "CT", delaware: "DE", "district of columbia": "DC",
  florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL",
  indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA",
  maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN",
  mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV",
  "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY",
  "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK",
  oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC",
  "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
  virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI",
  wyoming: "WY", "puerto rico": "PR", "virgin islands": "VI", guam: "GU",
  "american samoa": "AS", "northern mariana islands": "MP",
};

const FIPS_TO_ABBR: Record<string, string> = Object.fromEntries(
  Object.entries(STATE_ABBR_TO_FIPS).map(([a, f]) => [f, a]),
);

// ---- Country aliases (name / ISO-2 → ISO-3) ----

const ISO2_TO_ISO3: Record<string, string> = {
  AF: "AFG", AL: "ALB", DZ: "DZA", AS: "ASM", AD: "AND", AO: "AGO", AG: "ATG",
  AR: "ARG", AM: "ARM", AU: "AUS", AT: "AUT", AZ: "AZE", BS: "BHS", BH: "BHR",
  BD: "BGD", BB: "BRB", BY: "BLR", BE: "BEL", BZ: "BLZ", BJ: "BEN", BT: "BTN",
  BO: "BOL", BA: "BIH", BW: "BWA", BR: "BRA", BN: "BRN", BG: "BGR", BF: "BFA",
  BI: "BDI", CV: "CPV", KH: "KHM", CM: "CMR", CA: "CAN", CF: "CAF", TD: "TCD",
  CL: "CHL", CN: "CHN", CO: "COL", KM: "COM", CG: "COG", CD: "COD", CR: "CRI",
  CI: "CIV", HR: "HRV", CU: "CUB", CY: "CYP", CZ: "CZE", DK: "DNK", DJ: "DJI",
  DM: "DMA", DO: "DOM", EC: "ECU", EG: "EGY", SV: "SLV", GQ: "GNQ", ER: "ERI",
  EE: "EST", SZ: "SWZ", ET: "ETH", FJ: "FJI", FI: "FIN", FR: "FRA", GA: "GAB",
  GM: "GMB", GE: "GEO", DE: "DEU", GH: "GHA", GR: "GRC", GD: "GRD", GT: "GTM",
  GN: "GIN", GW: "GNB", GY: "GUY", HT: "HTI", HN: "HND", HU: "HUN", IS: "ISL",
  IN: "IND", ID: "IDN", IR: "IRN", IQ: "IRQ", IE: "IRL", IL: "ISR", IT: "ITA",
  JM: "JAM", JP: "JPN", JO: "JOR", KZ: "KAZ", KE: "KEN", KI: "KIR", KP: "PRK",
  KR: "KOR", KW: "KWT", KG: "KGZ", LA: "LAO", LV: "LVA", LB: "LBN", LS: "LSO",
  LR: "LBR", LY: "LBY", LI: "LIE", LT: "LTU", LU: "LUX", MG: "MDG", MW: "MWI",
  MY: "MYS", MV: "MDV", ML: "MLI", MT: "MLT", MH: "MHL", MR: "MRT", MU: "MUS",
  MX: "MEX", FM: "FSM", MD: "MDA", MC: "MCO", MN: "MNG", ME: "MNE", MA: "MAR",
  MZ: "MOZ", MM: "MMR", NA: "NAM", NR: "NRU", NP: "NPL", NL: "NLD", NZ: "NZL",
  NI: "NIC", NE: "NER", NG: "NGA", MK: "MKD", NO: "NOR", OM: "OMN", PK: "PAK",
  PW: "PLW", PA: "PAN", PG: "PNG", PY: "PRY", PE: "PER", PH: "PHL", PL: "POL",
  PT: "PRT", QA: "QAT", RO: "ROU", RU: "RUS", RW: "RWA", KN: "KNA", LC: "LCA",
  VC: "VCT", WS: "WSM", SM: "SMR", ST: "STP", SA: "SAU", SN: "SEN", RS: "SRB",
  SC: "SYC", SL: "SLE", SG: "SGP", SK: "SVK", SI: "SVN", SB: "SLB", SO: "SOM",
  ZA: "ZAF", SS: "SSD", ES: "ESP", LK: "LKA", SD: "SDN", SR: "SUR", SE: "SWE",
  CH: "CHE", SY: "SYR", TW: "TWN", TJ: "TJK", TZ: "TZA", TH: "THA", TL: "TLS",
  TG: "TGO", TO: "TON", TT: "TTO", TN: "TUN", TR: "TUR", TM: "TKM", TV: "TUV",
  UG: "UGA", UA: "UKR", AE: "ARE", GB: "GBR", US: "USA", UY: "URY", UZ: "UZB",
  VU: "VUT", VE: "VEN", VN: "VNM", YE: "YEM", ZM: "ZMB", ZW: "ZWE", XK: "XKX",
  UK: "GBR", EL: "GRC", PS: "PSE",
};

const COUNTRY_NAME_ALIASES: Record<string, string> = {
  "united states of america": "USA", "united states": "USA", usa: "USA", america: "USA", "u.s.": "USA",
  "united kingdom": "GBR", uk: "GBR", "great britain": "GBR", britain: "GBR",
  russia: "RUS", "russian federation": "RUS",
  "south korea": "KOR", "north korea": "PRK",
  "czech republic": "CZE", czechia: "CZE",
  iran: "IRN", vietnam: "VNM", laos: "LAO", bolivia: "BOL", venezuela: "VEN",
  tanzania: "TZA", moldova: "MDA", myanmar: "MMR", burma: "MMR",
  "ivory coast": "CIV", "cote d'ivoire": "CIV",
  "democratic republic of the congo": "COD", "dr congo": "COD", drc: "COD",
  congo: "COG", "republic of the congo": "COG",
  "bosnia and herzegovina": "BIH", bosnia: "BIH",
  "dominican republic": "DOM",
  "timor-leste": "TLS", "east timor": "TLS",
  palestine: "PSE", syria: "SYR", swaziland: "SWZ", eswatini: "SWZ",
  macedonia: "MKD", "north macedonia": "MKD",
  canada: "CAN", mexico: "MEX", brazil: "BRA", argentina: "ARG", chile: "CHL",
  colombia: "COL", peru: "PER", ecuador: "ECU", uruguay: "URY", paraguay: "PRY",
  france: "FRA", germany: "DEU", italy: "ITA", spain: "ESP", portugal: "PRT",
  netherlands: "NLD", "the netherlands": "NLD", holland: "NLD", belgium: "BEL",
  switzerland: "CHE", austria: "AUT", poland: "POL", ukraine: "UKR", romania: "ROU",
  greece: "GRC", sweden: "SWE", norway: "NOR", finland: "FIN", denmark: "DNK",
  ireland: "IRL", iceland: "ISL", hungary: "HUN", slovakia: "SVK", croatia: "HRV",
  serbia: "SRB", bulgaria: "BGR", belarus: "BLR", lithuania: "LTU", latvia: "LVA", estonia: "EST",
  china: "CHN", "people's republic of china": "CHN", japan: "JPN", india: "IND",
  indonesia: "IDN", thailand: "THA", philippines: "PHL", malaysia: "MYS",
  singapore: "SGP", pakistan: "PAK", bangladesh: "BGD", "sri lanka": "LKA", nepal: "NPL",
  taiwan: "TWN", "hong kong": "HKG", mongolia: "MNG", kazakhstan: "KAZ", uzbekistan: "UZB",
  australia: "AUS", "new zealand": "NZL",
  turkey: "TUR", turkiye: "TUR", "türkiye": "TUR", israel: "ISR", "saudi arabia": "SAU",
  "united arab emirates": "ARE", uae: "ARE", qatar: "QAT", kuwait: "KWT", jordan: "JOR",
  iraq: "IRQ", lebanon: "LBN", oman: "OMN", yemen: "YEM", afghanistan: "AFG",
  egypt: "EGY", "south africa": "ZAF", nigeria: "NGA", kenya: "KEN", ethiopia: "ETH",
  ghana: "GHA", morocco: "MAR", algeria: "DZA", tunisia: "TUN", libya: "LBY",
  sudan: "SDN", uganda: "UGA", angola: "AGO", cameroon: "CMR", senegal: "SEN",
  zimbabwe: "ZWE", zambia: "ZMB", mozambique: "MOZ", madagascar: "MDG",
  "republic of korea": "KOR", "korea, republic of": "KOR", "korea, rep.": "KOR",
  "united states of america (the)": "USA", "u.s.a.": "USA",
};

// Every code an alias can produce must also be accepted raw, or "Hong Kong" and "HKG" never meet.
const KNOWN_ISO3 = new Set([...Object.values(ISO2_TO_ISO3), ...Object.values(COUNTRY_NAME_ALIASES)]);

// ---- Canonical converters ----

/** Normalize a raw state value to a 2-digit FIPS code, or null if unrecognized. */
export function canonicalStateFips(raw: unknown): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d{1,2}$/.test(s)) {
    const fips = s.padStart(2, "0");
    return FIPS_TO_ABBR[fips] ? fips : null;
  }
  if (/^[A-Za-z]{2}$/.test(s)) {
    const up = s.toUpperCase();
    return STATE_ABBR_TO_FIPS[up] ?? null;
  }
  const low = s.toLowerCase();
  const abbr = STATE_NAME_TO_ABBR[low];
  return abbr ? STATE_ABBR_TO_FIPS[abbr]! : null;
}

/** Normalize a raw country value to ISO-3166-1 alpha-3, or null. */
export function canonicalCountryIso3(raw: unknown): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const up = s.toUpperCase();
  if (up.length === 3 && KNOWN_ISO3.has(up)) return up;
  if (up.length === 2 && ISO2_TO_ISO3[up]) return ISO2_TO_ISO3[up]!;
  const low = s.toLowerCase();
  const alias = COUNTRY_NAME_ALIASES[low];
  if (alias) return alias;
  return null;
}

/** Normalize a raw value to a 4-digit year integer, or null. */
export function canonicalYear(raw: unknown): number | null {
  if (raw == null) return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 1000 || raw > 2200) return null;
    return Math.floor(raw);
  }
  const s = String(raw).trim();
  // Compact YYYYMM / YYYYMMDD → year.
  const compact = /^(\d{4})(?:0[1-9]|1[0-2])(?:\d{2})?$/.exec(s);
  // ISO date / timestamp → year (avoid Number("2024-01-15") → NaN). The lookahead keeps
  // "12345" from reading as 1234.
  const iso = compact ?? /^(\d{4})(?:-\d{2}(?:-\d{2})?)?(?![\dA-Za-z])/.exec(s);
  if (iso) {
    const y = Number(iso[1]);
    return y >= 1000 && y <= 2200 ? y : null;
  }
  const n = Number(s);
  if (!Number.isFinite(n) || n < 1000 || n > 2200) return null;
  return Math.floor(n);
}

/** Normalize a date-like value to `YYYY-MM`, or null. Prefer ISO; avoid locale Date parsing. */
export function canonicalMonth(raw: unknown): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  const m = s.match(/^(\d{4})-(\d{2})/);
  if (m) {
    const month = Number(m[2]);
    if (month >= 1 && month <= 12) return `${m[1]}-${m[2]}`;
    return null;
  }
  // YYYY/MM or YYYYMM
  const alt = s.match(/^(\d{4})[\/.](\d{2})/) || s.match(/^(\d{4})(\d{2})$/);
  if (alt) {
    const month = Number(alt[2]);
    if (month >= 1 && month <= 12) return `${alt[1]}-${alt[2]}`;
    return null;
  }
  return null;
}

/** Normalize a date-like value to `YYYY-MM-DD`, or null. */
export function canonicalDate(raw: unknown): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1]!;
  // Bare numbers are not dates (V8 reads "5" as 2001-05-01).
  if (!s || /^[-+]?\d+(\.\d+)?$/.test(s)) return null;
  const d = new Date(s);
  if (!Number.isFinite(d.getTime())) return null;
  // Zone-less strings parse as local time: keep the written calendar day, not its UTC shift.
  // ISO year-month ("2024-01") parses as UTC, like any explicit zone after a clock time.
  const zoned = /^\d{4}-\d{2}$/.test(s) || /(?:\dZ\b|\b(?:GMT|UTC)\b|\d:\d{2}(?::\d{2}(?:\.\d+)?)?\s*[+-]\d{2}:?\d{2}\s*$)/i.test(s);
  if (zoned) return d.toISOString().slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Map a JoinRole to its canonical converter. */
export function canonicalize(role: JoinRole, raw: unknown): string | number | null {
  switch (role) {
    case "state": return canonicalStateFips(raw);
    case "country": return canonicalCountryIso3(raw);
    case "year": return canonicalYear(raw);
    case "month": return canonicalMonth(raw);
    case "date": return canonicalDate(raw);
  }
}

// ---- Match rate reporting ----

export interface JoinMatchReport {
  role: JoinRole;
  total: number;
  matched: number;
  matchRate: number;
  unmatchedSamples: string[];
}

/**
 * Given two sets of raw values for the same role, report the match rate.
 * Values are canonicalized; a match means both sides have the same canonical key.
 */
export function joinMatchRate(
  role: JoinRole,
  leftValues: unknown[],
  rightValues: unknown[],
  maxSamples = 5,
): JoinMatchReport {
  const leftKeys = new Set<string>();
  let leftSkipped = 0;
  for (const v of leftValues) {
    const c = canonicalize(role, v);
    if (c != null) leftKeys.add(String(c));
    else if (v != null && String(v).trim() !== "") leftSkipped++;
  }
  const rightKeys = new Set<string>();
  const rightRaw = new Map<string, string>();
  let rightSkipped = 0;
  for (const v of rightValues) {
    const c = canonicalize(role, v);
    if (c != null) {
      rightKeys.add(String(c));
      if (!rightRaw.has(String(c))) rightRaw.set(String(c), String(v));
    } else if (v != null && String(v).trim() !== "") {
      rightSkipped++;
    }
  }
  // Harmonic-ish rate: require both sides' keys to meet, so left orphans pull the rate down.
  const union = new Set([...leftKeys, ...rightKeys]);
  const total = Math.max(union.size, 1);
  let matched = 0;
  const unmatched: string[] = [];
  for (const k of rightKeys) {
    if (leftKeys.has(k)) {
      matched++;
    } else if (unmatched.length < maxSamples) {
      unmatched.push(rightRaw.get(k) ?? k);
    }
  }
  for (const k of leftKeys) {
    if (!rightKeys.has(k) && unmatched.length < maxSamples) {
      unmatched.push(`left-only:${k}`);
    }
  }
  if ((leftSkipped > 0 || rightSkipped > 0) && unmatched.length < maxSamples) {
    unmatched.push(`non-canonical:${leftSkipped + rightSkipped}`);
  }
  return {
    role,
    total,
    matched,
    matchRate: total > 0 ? matched / total : 0,
    unmatchedSamples: unmatched,
  };
}

/** Sample size for canonical-role auto-detect (wider than UI preview caps). */
export const JOIN_ROLE_DETECT_SAMPLE = 500;

export function detectBestCanonicalRole(
  leftVals: unknown[],
  rightVals: unknown[],
): JoinRole | "" {
  const cap = JOIN_ROLE_DETECT_SAMPLE;
  const left = leftVals.slice(0, cap);
  const right = rightVals.slice(0, cap);
  let bestRole: JoinRole | "" = "";
  let bestRate = 0.5;
  for (const r of ["state", "country", "year", "month", "date"] as JoinRole[]) {
    const report = joinMatchRate(r, left, right);
    if (report.matchRate > bestRate) {
      bestRate = report.matchRate;
      bestRole = r;
    }
  }
  return bestRole;
}
