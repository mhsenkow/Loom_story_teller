#!/usr/bin/env node
// Render an odd / creative chart kind to PNGs in headless Chromium (dev aid).
//
//   node scripts/preview-odd-chart.mjs <kind> [outDir] [--data=cat|xy|time] [--enc=x,y,c,s]
//
// Bundles src/lib/canvasCharts/oddRender.ts with esbuild, paints the kind on a
// real 2x canvas through the production dispatcher (renderOddChart) and saves:
//   light.png, dark.png, mini.png, nolegend.png (legendPosition none +
//   showDataLabels false), one.png (single category), empty.png (no rows)
// Prints paint time and hit-target count per case. Needs `npx playwright install chromium` once.
import { build } from "esbuild";
import { mkdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const args = process.argv.slice(2);
const kind = args.find((a) => !a.startsWith("--"));
if (!kind) {
  console.error("usage: node scripts/preview-odd-chart.mjs <kind> [outDir] [--data=cat|xy|time] [--enc=x,y,c,s]");
  process.exit(1);
}
const outDir = resolve(args.filter((a) => !a.startsWith("--"))[1] ?? join("/tmp", `loom-preview-${kind}`));
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const root = resolve(new URL("..", import.meta.url).pathname);

const entry = `
import { renderOddChart } from ${JSON.stringify(join(root, "src/lib/canvasCharts/oddRender.ts"))};
const KIND = ${JSON.stringify(kind)};
const DATA = ${JSON.stringify(flag("data") ?? "")};
const ENC = ${JSON.stringify(flag("enc") ?? "")};
const columns = ["region", "group", "value", "other", "third", "lon", "lat", "date"];
const regions = ["North America", "Europe", "Asia Pacific", "Latin America", "Middle East", "Africa", "Oceania", "Nordics", "Caribbean", "Central Asia", "Balkans", "Andes"];
const rows = [];
for (let i = 0; i < 240; i++) {
  const r = Math.floor(Math.pow((i * 0.6180339) % 1, 1.6) * regions.length);
  const g = ["Alpha", "Beta", "Gamma", "Delta"][(r + (i % 2)) % 4];
  const t = i / 240;
  rows.push([regions[r], g, 10 + ((i * 37) % 90) + 30 * Math.sin(i / 9), 5 + ((i * 13) % 40), 1 + ((i * 7) % 9),
    -100 + (i * 17) % 200, -40 + (i * 11) % 80, new Date(Date.UTC(2025, 0, 1 + Math.floor(t * 60))).toISOString().slice(0, 10)]);
}
const guess = { xy: [2, 3, 1, -1], time: [7, 2, 1, -1], cat: [0, 2, 1, 3] }[DATA || "cat"];
const enc = ENC ? ENC.split(",").map(Number) : guess;
const PAL = ["#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f", "#edc948", "#b07aa1", "#ff9da7"];
const themes = {
  light: { themeBg: "#ffffff", themeText: "#1f2328", themeMuted: "#59636e", themeBorder: "#d0d7de" },
  dark: { themeBg: "#0d1117", themeText: "#e6edf3", themeMuted: "#9198a1", themeBorder: "#30363d" },
};
function make(id, w, h, pad, mini, theme, data, extra = {}) {
  const c = document.createElement("canvas");
  c.width = w * 2; c.height = h * 2; c.style.width = w + "px"; c.style.height = h + "px"; c.id = id;
  const ctx = c.getContext("2d"); ctx.scale(2, 2);
  ctx.fillStyle = theme.themeBg; ctx.fillRect(0, 0, w, h);
  const hits = [];
  const t0 = performance.now();
  let err = "";
  try {
    renderOddChart(KIND, ctx, data, columns, enc[0], enc[1], enc[2], enc[3], w, h, pad,
      { colors: PAL, hits, fieldNames: columns, axisFontSize: 13, legendPosition: "auto", ...theme, ...extra }, mini);
  } catch (e) { err = " ERROR " + (e && e.stack || e); }
  const lab = document.createElement("div");
  lab.textContent = id + " " + (performance.now() - t0).toFixed(1) + "ms hits=" + hits.length + err;
  document.body.append(lab, c);
}
make("light", 900, 560, 48, false, themes.light, rows);
make("dark", 900, 560, 48, false, themes.dark, rows);
make("mini", 180, 120, 6, true, themes.light, rows);
make("nolegend", 900, 560, 48, false, themes.light, rows, { legendPosition: "none", showDataLabels: false });
make("one", 640, 420, 48, false, themes.dark, rows.filter((r) => r[0] === "Europe").slice(0, 6));
make("empty", 640, 420, 48, false, themes.light, []);
`;

const dir = mkdtempSync(join(tmpdir(), "loom-preview-"));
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
});
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 960, height: 2800 } });
page.on("pageerror", (e) => console.log("pageerror:", e.message));
await page.setContent("<html><body style='background:#888;margin:0;font:12px monospace'></body></html>");
await page.addScriptTag({ content: out.outputFiles[0].text });
for (const id of ["light", "dark", "mini", "nolegend", "one", "empty"]) {
  await page.locator(`#${id}`).screenshot({ path: join(outDir, `${id}.png`) });
}
console.log(await page.evaluate(() => [...document.querySelectorAll("div")].map((d) => d.textContent).join("\n")));
console.log(`PNGs in ${outDir}`);
await browser.close();
