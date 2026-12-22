#!/usr/bin/env node
// Render 1200×627 link cards (og:image) in headless Chromium (dev aid + check).
//
//   node scripts/preview-link-card.mjs [outDir] [--theme=dark|light]
//
// Bundles src/lib/linkCard.ts with esbuild and paints cards through the
// production path (renderLinkCard → paintChartBody → the real renderers) for:
//   slimeMold (Chicago-crime-like "Primary type ↔ arrest"), gooClusters,
//   bakedPie, meadow, bar, scatter, line, choropleth (world atlas), lavaLamp,
//   plus lavaLamp-empty (text-only fallback).
// Writes <case>/card.png, <case>/card.jpg (the bytes a share would publish)
// and <case>/thumb300.png (what a feed shows at ~300px wide).
// Fails (exit 1) when a chart card covers < 65% of the card or a JPEG is
// over 250 KB. Needs `npx playwright install chromium` once.
import { build } from "esbuild";
import { mkdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const args = process.argv.slice(2);
const outDir = resolve(args.find((a) => !a.startsWith("--")) ?? join(tmpdir(), "loom-link-cards"));
const theme = args.find((a) => a.startsWith("--theme="))?.split("=")[1] ?? "dark";
const root = resolve(new URL("..", import.meta.url).pathname);

const entry = `
import { renderLinkCard, encodeCardJpeg, renderDashboardCard, toCardJpeg, LINK_CARD_W, LINK_CARD_H } from ${JSON.stringify(join(root, "src/lib/linkCard.ts"))};
import { loadAtlas } from ${JSON.stringify(join(root, "src/lib/geoAtlas.ts"))};
const THEMES = {
  dark: { bg: "#0d1117", text: "#e6edf3", label: "#9198a1", border: "#30363d", muted: "#9198a1", accent: "#58a6ff" },
  light: { bg: "#ffffff", text: "#1f2328", label: "#59636e", border: "#d0d7de", muted: "#59636e", accent: "#0969da" },
};
const theme = THEMES[${JSON.stringify(theme)}] ?? THEMES.dark;
const PAL = ["#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f", "#edc948", "#b07aa1", "#ff9da7"];

// Chicago-crime-like rows: primary_type × arrest (true/false), one row per incident.
const TYPES = [
  ["THEFT", 0.10, 260], ["BATTERY", 0.20, 210], ["CRIMINAL DAMAGE", 0.06, 140], ["ASSAULT", 0.15, 105],
  ["DECEPTIVE PRACTICE", 0.05, 80], ["MOTOR VEHICLE THEFT", 0.08, 72], ["OTHER OFFENSE", 0.18, 66],
  ["NARCOTICS", 0.97, 44], ["BURGLARY", 0.07, 40], ["ROBBERY", 0.09, 38], ["WEAPONS VIOLATION", 0.70, 30],
  ["CRIMINAL TRESPASS", 0.55, 22], ["PUBLIC PEACE VIOLATION", 0.40, 12], ["INTERFERENCE WITH PUBLIC OFFICER", 0.92, 9],
];
const crime = [];
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (const [t, rate, n] of TYPES) for (let i = 0; i < n; i++) crime.push([t, rnd() < rate ? "true" : "false", "2026-12-" + String(1 + (i % 20)).padStart(2, "0")]);
const crimeCols = ["primary_type", "arrest", "date"];

const regions = ["North America", "Europe", "Asia Pacific", "Latin America", "Middle East", "Africa", "Oceania", "Nordics", "Caribbean", "Central Asia"];
const cat = [];
for (let i = 0; i < 240; i++) {
  const r = Math.floor(Math.pow((i * 0.6180339) % 1, 1.6) * regions.length);
  const g = ["Alpha", "Beta", "Gamma", "Delta"][(r + (i % 2)) % 4];
  cat.push([regions[r], g, Math.round(10 + ((i * 37) % 90) + 30 * Math.sin(i / 9)), 5 + ((i * 13) % 40)]);
}
const catCols = ["region", "group", "value", "other"];
// Daily series for line / lava lamp; per-country values for the map.
const days = [];
for (let i = 0; i < 120; i++) {
  const d = new Date(Date.UTC(2026, 7, 1 + i)).toISOString().slice(0, 10);
  for (const [k, base] of [["Rides", 420], ["Deliveries", 260]]) days.push([d, k, Math.round(base + 90 * Math.sin(i / 11) + i * 1.6 + ((i * 37) % 23))]);
}
const dayCols = ["date", "service", "trips"];
const COUNTRIES = [["United States of America", 331], ["China", 1412], ["India", 1408], ["Brazil", 214], ["Nigeria", 213], ["Russia", 144], ["Mexico", 127],
  ["Japan", 125], ["Germany", 83], ["France", 68], ["United Kingdom", 67], ["Indonesia", 274], ["Pakistan", 231], ["Egypt", 109], ["Canada", 38], ["Australia", 26],
  ["Argentina", 46], ["South Africa", 60], ["Kenya", 54], ["Spain", 47], ["Italy", 59], ["Turkey", 85], ["Iran", 88], ["Ethiopia", 120], ["Colombia", 51]];
const geo = COUNTRIES.map(([c, v]) => [c, v]);
const geoCols = ["country", "population_m"];
const rec = (kind, title, x, y, c, extra = {}) => ({ id: "card-" + kind, kind, title, subtitle: "", score: 90, xField: x, yField: y, colorField: c, spec: {}, ...extra });

const CASES = [
  { id: "slimeMold", chart: rec("slimeMold", "Primary type ↔ arrest slime network", "primary_type", null, "arrest"), rows: crime, cols: crimeCols,
    headline: "Primary type ↔ arrest slime network · Chicago Crime", insight: "Narcotics and weapons cases end in arrest far more often than theft", source: "Chicago Data Portal" },
  { id: "gooClusters", chart: rec("gooClusters", "Value by region", "region", "value", "group"), rows: cat, cols: catCols,
    headline: "Where the value pools, by region", insight: "North America and Europe hold most of the total", source: "sample.csv" },
  { id: "bakedPie", chart: rec("bakedPie", "Share of value by region", "region", "value", null), rows: cat, cols: catCols,
    headline: "Share of value by region", insight: "Two regions make up more than half of every slice of the pie", source: "sample.csv" },
  { id: "meadow", chart: rec("meadow", "Value by region", "region", "value", "group"), rows: cat, cols: catCols,
    headline: "A meadow of regions, grown from value", insight: "Taller stems mean more value", source: "sample.csv" },
  { id: "bar", chart: rec("bar", "Total value by region", "region", "value", null), rows: cat, cols: catCols,
    headline: "Total value by region", insight: "North America leads by a wide margin", source: "sample.csv" },
  { id: "scatter", chart: rec("scatter", "Value vs other", "value", "other", "group"), rows: cat, cols: catCols,
    headline: "Value against other, coloured by group", insight: "No strong relationship between the two measures", source: "sample.csv" },
  { id: "line", chart: rec("line", "Daily trips by service", "date", "trips", "service"), rows: days, cols: dayCols,
    headline: "Daily trips by service, Aug–Nov", insight: "Rides keep climbing while deliveries hold steady", source: "Trips feed" },
  { id: "choropleth", chart: rec("choropleth", "Population by country", "country", "population_m", null), rows: geo, cols: geoCols,
    headline: "Population by country (millions)", insight: "China and India together hold over a third of the world", source: "UN World Population" },
  { id: "lavaLamp", chart: rec("lavaLamp", "Trips lava lamp", "date", "trips", "service"), rows: days, cols: dayCols,
    headline: "Trips rising and falling, Aug–Nov", insight: "Rides float higher as the season goes on", source: "Trips feed" },
  { id: "lavaLamp-empty", chart: rec("lavaLamp", "Lava lamp", "region", null, null), rows: cat, cols: catCols,
    headline: "Lava lamp of value over time", insight: "Needs a time column, so this card is text-only", source: "sample.csv", expectFallback: true },
];

window.__cards = [];
window.__ready = (async () => {
await loadAtlas("world");
for (const c of CASES) {
  const canvas = document.createElement("canvas");
  canvas.width = LINK_CARD_W; canvas.height = LINK_CARD_H; canvas.id = c.id;
  canvas.style.width = "1200px"; canvas.style.height = "627px";
  const ctx = canvas.getContext("2d");
  const t0 = performance.now();
  let res = null, err = "";
  try {
    res = renderLinkCard(ctx, { chart: c.chart, rows: c.rows, cols: c.cols, overrides: { colors: PAL, fontFamily: "Inter", axisFontSize: 12, opacity: 0.85, pointSize: 6, legendPosition: "auto" },
      theme, headline: c.headline, insight: c.insight, source: c.source, date: "2026-12-21" });
  } catch (e) { err = String(e && e.stack || e); }
  const ms = performance.now() - t0;
  const thumb = document.createElement("canvas");
  thumb.width = 300; thumb.height = Math.round(300 * LINK_CARD_H / LINK_CARD_W); thumb.id = c.id + "-thumb";
  const tctx = thumb.getContext("2d"); tctx.imageSmoothingQuality = "high"; tctx.drawImage(canvas, 0, 0, thumb.width, thumb.height);
  document.body.append(canvas, thumb);
  window.__cards.push({ id: c.id, canvas, thumb, res, err, ms, expectFallback: !!c.expectFallback });
}
})();
const b64 = async (blob) => {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
};
// Dashboard card (T4) from three chart tiles, and toCardJpeg on a tall 4:5 image.
window.__extras = async () => {
  const tiles = ["bar", "scatter", "gooClusters"].map((id) => window.__cards.find((c) => c.id === id).canvas.toDataURL("image/png"));
  const dash = await renderDashboardCard({ name: "Regional value dashboard", tiles, date: "2026-12-21", source: "sample.csv", theme });
  const tall = document.createElement("canvas"); tall.width = 1080; tall.height = 1350;
  const tctx = tall.getContext("2d"); tctx.fillStyle = theme.bg; tctx.fillRect(0, 0, 1080, 1350);
  tctx.drawImage(window.__cards[0].canvas, 0, 400, 1080, 565);
  const tallBlob = await new Promise((r) => tall.toBlob(r, "image/png"));
  const norm = await toCardJpeg(tallBlob);
  return [
    { id: "dashboard", size: dash.blob.size, w: dash.width, h: dash.height, jpeg: await b64(dash.blob) },
    { id: "toCardJpeg-4x5", size: norm.blob.size, w: norm.width, h: norm.height, jpeg: await b64(norm.blob) },
  ];
};
window.__encode = async (id) => {
  const card = window.__cards.find((c) => c.id === id);
  const enc = await encodeCardJpeg(card.canvas);
  const buf = new Uint8Array(await enc.blob.arrayBuffer());
  let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { jpeg: btoa(bin), quality: enc.quality, size: enc.blob.size, png: card.canvas.toDataURL("image/png").split(",")[1], thumb: card.thumb.toDataURL("image/png").split(",")[1] };
};
`;

const dir = mkdtempSync(join(tmpdir(), "loom-card-"));
const entryPath = join(dir, "entry.ts");
writeFileSync(entryPath, entry);
const out = await build({
  entryPoints: [entryPath],
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  tsconfig: join(root, "tsconfig.json"),
  absWorkingDir: root,
  logLevel: "error",
  define: { "process.env.NODE_ENV": '"production"' },
});
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1240, height: 900 } });
page.on("pageerror", (e) => console.log("pageerror:", e.message));
await page.setContent("<html><body style='background:#888;margin:0'></body></html>");
await page.addScriptTag({ content: out.outputFiles[0].text });
await page.evaluate(() => window.__ready);
const cards = await page.evaluate(() =>
  window.__cards.map((c) => ({ id: c.id, err: c.err, ms: c.ms, expectFallback: c.expectFallback,
    res: c.res && { usedFallback: c.res.usedFallback, family: c.res.family, coverage: c.res.coverage, labelDevicePx: c.res.labelDevicePx,
      emptyMessage: c.res.emptyMessage ?? null, headlineLines: c.res.layout.headline.lines, headlinePx: c.res.layout.headline.fontPx, chart: c.res.layout.chart, bg: c.res.bg } })),
);
let failed = false;
for (const c of cards) {
  const enc = await page.evaluate((id) => window.__encode(id), c.id);
  const caseDir = join(outDir, c.id);
  mkdirSync(caseDir, { recursive: true });
  writeFileSync(join(caseDir, "card.png"), Buffer.from(enc.png, "base64"));
  writeFileSync(join(caseDir, "card.jpg"), Buffer.from(enc.jpeg, "base64"));
  writeFileSync(join(caseDir, "thumb300.png"), Buffer.from(enc.thumb, "base64"));
  const problems = [];
  if (c.err) problems.push(`error: ${c.err.split("\n")[0]}`);
  if (!c.res) problems.push("no result");
  else if (c.expectFallback) {
    if (!c.res.usedFallback) problems.push("expected a text-only card");
  } else {
    if (c.res.usedFallback) problems.push(`fell back to text (${c.res.emptyMessage})`);
    if (c.res.coverage < 0.65) problems.push(`plot coverage ${(c.res.coverage * 100).toFixed(1)}% < 65%`);
  }
  if (enc.size > 250 * 1024) problems.push(`jpeg ${(enc.size / 1024).toFixed(0)} KB > 250 KB`);
  if (problems.length) failed = true;
  console.log(
    `${problems.length ? "FAIL" : "ok  "} ${c.id.padEnd(15)} ${c.ms.toFixed(0).padStart(4)}ms family=${c.res?.family ?? "-"} coverage=${c.res ? (c.res.coverage * 100).toFixed(1) : "-"}% ` +
      `jpeg=${(enc.size / 1024).toFixed(0)}KB@q${enc.quality} headline=${c.res?.headlinePx}px×${c.res?.headlineLines.length} labels≥${c.res?.labelDevicePx}px` +
      (c.res?.emptyMessage ? ` empty="${c.res.emptyMessage}"` : "") + (problems.length ? `  ← ${problems.join("; ")}` : ""),
  );
}
for (const x of await page.evaluate(() => window.__extras())) {
  mkdirSync(join(outDir, x.id), { recursive: true });
  writeFileSync(join(outDir, x.id, "card.jpg"), Buffer.from(x.jpeg, "base64"));
  const bad = x.size > 250 * 1024 || x.w !== 1200 || x.h !== 627;
  if (bad) failed = true;
  console.log(`${bad ? "FAIL" : "ok  "} ${x.id.padEnd(15)} ${x.w}×${x.h} jpeg=${(x.size / 1024).toFixed(0)}KB`);
}
console.log(`Cards in ${outDir}`);
await browser.close();
process.exit(failed ? 1 : 0);
