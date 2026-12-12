# App Store Connect — Loom (macOS)

**Last reviewed:** 2026-12-12

Bundle ID: `com.loom.storyteller`  
Team: `WC44W2QVE4` · Category: **Graphics & Design** (+ Utilities) · Price: **$4.95**  
Platform version: **macOS 1.0**

Shell: Tauri desktop (`src-tauri/`) — DuckDB, folder mount, WebGPU scatter when available. **Mac App Store builds are sandboxed** and must not auto-install unsigned DuckDB extensions.

## Name / subtitle (shared app info)
- **Name:** Loom Storyteller  
- **Subtitle:** Data stories  

## Promotional text (≤170)
Folder + DuckDB on Mac, live quakes/flights/Wikipedia, or a CSV. Chart it and share. Paid download; your files stay local.

## Description
Loom turns interesting data into charts you can actually read — and share.

On Mac you get the full Loom desktop:

• Link a folder of CSV or SQLite and explore with DuckDB SQL  
• Live feeds — earthquakes, aircraft, Wikipedia edits, crypto, weather, and more  
• Chart suggestions that fit your columns, plus Dive for filters without writing SQL  
• High-density scatter when WebGPU is available  
• Share — PNG for Stories / Square / Wide, or a link that reopens the chart  

Open a local folder, load a CSV, or tap a curated pack / open-data catalog. No account required.

This App Store build is a one-time paid download ($4.95) with no in-app purchases and no login. The same storytelling surface also runs at loom.ibm.io and on iPhone / iPad.

> **MAS constraint:** Do not advertise Parquet/Excel loading in the Mac App Store listing — those need unsigned DuckDB extensions that the sandbox rejects. Direct (notarized) DMG builds outside the Store may differ.

## Keywords
data,chart,csv,sql,duckdb,visualization,productivity,earthquake,flights,wikipedia

## URLs
- Marketing: https://loom.ibm.io  
- Support: https://github.com/mhsenkow/Loom_story_teller  
- Privacy: https://loom.ibm.io/privacy  

## Screenshots (`APP_DESKTOP`, 2880×1800)

Source: [`macos/store/screenshots/mac16x10/`](./store/screenshots/mac16x10/)

1. `01-chart.png` — chart canvas  
2. `02-dive.png` — Dive  
3. `03-explorer.png` — explorer  
4. `04-query.png` — Query / SQL  
5. `05-map.png` — map  

Preview: [`store/preview-mac.mp4`](./store/preview-mac.mp4)  
Rebuild: `node scripts/build-app-previews.mjs` · draft/upload helpers: `node scripts/draft-macos-asc.mjs`, `node scripts/upload-store-media.mjs`

## Review notes
Paid one-time ($4.95). No login. Desktop DuckDB + folder mount + live open data.

1. Launch → “What’s interesting right now” or Data & sources → Earthquakes / Wikipedia (or Link a folder).  
2. Chart opens; optional Edit encoding / Query.  
3. Share → export PNG.  

Privacy: https://loom.ibm.io/privacy

## Version attributes
- Copyright: 2026 Michael Senkow  
- Release: After approval  
- Uses IDFA: **No**  

## Mac App Store build (sandbox + user folders)

Same folder model as desktop: **only folders the user picks** (App Sandbox + `files.user-selected.read-write` + app-scope bookmarks). No blanket home-directory access.

| Piece | Path |
|-------|------|
| Entitlements | [`src-tauri/Entitlements.plist`](../src-tauri/Entitlements.plist) |
| Bundle merge config | [`src-tauri/tauri.appstore.conf.json`](../src-tauri/tauri.appstore.conf.json) |
| Provisioning profile | [`src-tauri/macos/Loom_Mac_App_Store.provisionprofile`](../src-tauri/macos/Loom_Mac_App_Store.provisionprofile) |
| Build | `make weave-mas` → `src-tauri/target/mas/Loom.pkg` |

```bash
make weave-mas
xcrun altool --upload-app --type macos \
  --file src-tauri/target/mas/Loom.pkg \
  --apiKey "$APPLE_API_KEY_ID" --apiIssuer "$APPLE_API_ISSUER"
```

Signing: **Apple Distribution** (app) + **3rd Party Mac Developer Installer** (pkg). Identity overrides: `APPLE_DISTRIBUTION_IDENTITY`, `APPLE_INSTALLER_IDENTITY`.

**Lesson from 2.1(a) rejection (2026-10-21):** Reviewers rejected an older build that auto-installed unsigned DuckDB extensions. After uploading a fix, **attach that build to the version** — TestFlight-only uploads do not change what’s in review.

## Status (newest first)

ASC is source of truth for the attached binary; this is a local timeline.

- **2026-11-12:** Uploaded CFBundleShortVersionString `0.1.2` · CFBundleVersion `13` (`tauri.appstore.conf.json`).
- **2026-10-27:** CFBundleVersion `12` attached · WAITING_FOR_REVIEW (submission `f382ec2e-0526-4432-b0af-cd7be6b211d8`). Listing copy: CSV/SQLite (no unsigned extensions).
- **2026-10-21:** Resubmitted build **11** after 2.1(a) malware-on-launch rejection of build **2** (extension autoinstall).
- Earlier CFBundleVersions `10` … `2` were iterative Monitor / forecast / Gatekeeper uploads; keep Organizer history if needed, not this doc.
- Confirm **App Privacy** in ASC web UI if Apple still flags it.

## Notarized DMG (outside the Store)

Direct install (not MAS):

`src-tauri/target/release/bundle/dmg/Loom_0.1.1_aarch64.dmg`
