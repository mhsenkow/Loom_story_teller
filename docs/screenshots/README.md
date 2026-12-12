# Screenshots

Images used by the main [README](../../README.md). All are captured from the live site, [loom.ibm.io](https://loom.ibm.io), so they show what people actually get.

| File | What it shows | Capture viewport | Checked-in size |
|------|---------------|------------------|-----------------|
| `loom-chart.png` | Chart view — `sales_demo.csv` (`mock://sales.csv`), Sum of revenue by city (horizontal bars, data labels) | 1440×900 @2× | 1600×1000 |
| `loom-map.png` | Chart view — USGS past-hour earthquakes, bubble map sized by magnitude, colored by `mag_type` | 1440×900 @2× | 1600×1000 |
| `loom-dive.png` | Dive — live Wikipedia edits, count over time grouped by `wiki` | 1440×900 @2× | 1600×1000 |
| `loom-explorer.png` | Explorer — `sales_demo.csv` table with sparklines, value bars, filters | 1440×900 @2× | 1600×1000 |
| `loom-query.png` | Query — `SELECT * FROM loom_active LIMIT 100` with results | 1440×900 @2× | 1600×1000 |
| `loom-phone.png` | Chart view on a phone — Sum of units by product | 390×844 @2× | 780×1688 |

There is **no** `package.json` script that writes into this folder. App Store / device store shots are separate (`node scripts/capture-ios-store-screenshots.mjs` → `ios/store/screenshots/`); reuse its `#chart=` / `#dive=` payloads and dismiss-chrome helpers when automating README refresh.

## How to capture

Every chart setup lives in the URL, so screenshots are reproducible: build a `#chart=…` link with `encodeChartLink` (`src/lib/chartLink.ts`) or a `#dive=…` link with `encodeDiveLink` (`src/lib/dive.ts`) — or set the chart up in the app and copy the address bar. Opening the link in a fresh browser profile loads the dataset (demo files and live feeds reopen on their own), skips first-run onboarding, and lands on that exact chart.

1. Prefer [loom.ibm.io](https://loom.ibm.io). For a local build: `npm run build`, then `npm run preview` (or `npx serve out -s`) and open that origin instead.
2. Open each link at the capture viewport above with device pixel ratio **2** and a clean profile. Headless Chromium via **`@playwright/test`** (`playwright` / `chromium` — already a repo dep) works well; give live feeds ~10 s to load. Seed `localStorage` keys the same way as `scripts/capture-ios-store-screenshots.mjs` if onboarding or “What’s new” chrome appears.
3. For Explorer and Query, open the chart link, then press `1` (Explorer) or `3` (Query) and click **Execute**. Dive is `4` if you land on Chart first.
4. Downscale desktop captures to **1600 px** wide (`sips -Z 1600 in.png --out out.png` on macOS) so checked-in files match the table above. Keep the phone capture at full @2× size (780×1688).
5. Write PNGs into this directory with the filenames in the table (overwrite in place).

Use PNG. Live-feed shots change every time — that's expected.
