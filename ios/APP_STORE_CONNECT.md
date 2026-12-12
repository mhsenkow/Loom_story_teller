# App Store Connect — Loom (iOS / iPad)

**Last reviewed:** 2026-12-12

Bundle ID: `com.loom.storyteller`  
Team: `WC44W2QVE4` · Category: **Productivity** · Price: **$4.95**  

**Production shell: Tauri iOS** (`src-tauri/gen/apple`, web-parity — no DuckDB). Same static UI as [loom.ibm.io](https://loom.ibm.io).

Strategy: [docs/MOBILE_IOS.md](../docs/MOBILE_IOS.md) · Acceptance: [docs/MOBILE_ACCEPTANCE.md](../docs/MOBILE_ACCEPTANCE.md)

> Capacitor under `ios/` is **legacy / experimental** only. Do not archive Capacitor and Tauri to the same App Store listing. Release ownership stays with **Tauri** (`make tablet-weave`).

## Listing copy

### Name
Loom Storyteller  
(store name — “Loom” alone is taken)

### Subtitle (≤30 chars)
Data stories on your iPad

### Promotional text (≤170)
Live quakes, flights, Wikipedia, crypto, weather — or a CSV. Chart it and share. Paid download; data stays on device except feeds you open.

### Description
Loom turns interesting data into charts you can actually read — and share.

On iPad and iPhone you get the same storytelling surface as loom.ibm.io:

• Live feeds — earthquakes, aircraft, Wikipedia edits, crypto, weather, and more  
• Chart suggestions that fit your columns  
• Dive — filter, group, and metric without writing SQL  
• Share — PNG for Stories / Square / Wide, or a link that reopens the chart  

Load a CSV from Files, or tap a curated pack / open-data catalog. No account required.

This App Store build is a one-time paid download ($4.95) with no in-app purchases and no login. The separate macOS Loom app adds folder mount, DuckDB SQL, and WebGPU scatter.

### Keywords
data,chart,csv,visualization,story,earthquake,flights,wikipedia,productivity,ipad

### URLs
- Support: https://github.com/mhsenkow/Loom_story_teller  
- Marketing: https://loom.ibm.io  
- Privacy: https://loom.ibm.io/privacy  

## Age rating
4+ (questionnaire complete in ASC).

## App Privacy (portal — API cannot set nutrition labels)
In App Store Connect → App Privacy, set **Data Not Collected** if you do not analytics-track.
Disclose only if you later add SDKs that collect. Live HTTPS feeds the user opens are network requests to third parties / the Worker, not “data collected by you” for Apple’s nutrition labels when you don’t retain identity.

## Content rights
`USES_THIRD_PARTY_CONTENT` (open-data / live upstreams).

## Review notes (paste / keep in ASC)
Paid one-time ($4.95). No login. Icon = woven loom cube mark.

1. Launch → “What’s interesting right now” or Data & sources → Earthquakes / Wikipedia.  
2. Chart opens; optional Edit encoding/look.  
3. Share → export PNG.  

Privacy: https://loom.ibm.io/privacy  

For a longer Resolution Center reply, see [APP_REVIEW_REPLY.md](./APP_REVIEW_REPLY.md).

## Screenshots & previews (repo)

| Slot | Path |
|------|------|
| iPhone 6.7" | `store/screenshots/iphone67/` (1290×2796) |
| iPad 13" | `store/screenshots/ipad13/` (2064×2752) |
| App Icon source | `store/AppIcon-1024.png` (+ `-dark`, `-tinted`) |
| Preview videos | `store/preview-iphone67.mp4`, `store/preview-ipad13.mp4` |

Rebuild previews: `node scripts/build-app-previews.mjs`  
Upload media: `node scripts/upload-store-media.mjs`  

Canonical mark: [`brand/loom-icon-1024.png`](../brand/loom-icon-1024.png). Regenerate icons with `node scripts/prepare-app-icons.mjs`, then `npx tauri icon brand/loom-icon-1024.png`.

App preview video is optional; slideshow MP4s that miss Apple’s audio/spec requirements fail ASC processing.

## One-time portal setup

1. Xcode → Settings → Accounts → Michael Senkow (team `WC44W2QVE4`) signed in  
2. developer.apple.com → Identifiers → App ID `com.loom.storyteller` (iOS App) — *or let Xcode create it on first Archive*  
3. App Store Connect → My Apps → New App → iOS → Bundle ID `com.loom.storyteller` → SKU `loom-storyteller`  
4. Paste Name / Subtitle / Description / Keywords / URLs above  
5. Upload via `make tablet-weave` or Archive from `make tablet-xcode`

## Build & upload (Tauri — production)

```bash
make tablet-weave          # App Store / TestFlight IPA
# or open Xcode to Archive / Distribute:
make tablet-xcode
```

API upload (after IPA exists):

```bash
export APPLE_API_KEY_ID=397A4HMVSU
export APPLE_API_ISSUER=69a6de78-8ab8-47e3-e053-5b8c7c11a4d1
# key file: ~/.appstoreconnect/private_keys/AuthKey_397A4HMVSU.p8
xcrun altool --upload-app -f <path-to.ipa> -t ios \
  --apiKey "$APPLE_API_KEY_ID" --apiIssuer "$APPLE_API_ISSUER"
```

Before each release: `./scripts/ios-version-check.sh` and [MOBILE_ACCEPTANCE.md](../docs/MOBILE_ACCEPTANCE.md).

## Status (newest first)

Treat ASC as source of truth for what’s attached to the live version; this log is a local timeline.

- **2026-11-12:** Tauri IPA `0.1.2` via `make tablet-weave` — delivery `a9297ffe-78c9-4a90-8075-681a59347cb4`. Signed `Apple Distribution: Michael Senkow (WC44W2QVE4)`. Attach in ASC when processing finishes.
- **2026-11-12 (earlier):** delivery `3edb9aa9-fd7e-4bdb-9537-82d87cbc49ec` (`0.1.1`, shell-plugin link fix).
- **2026-10-27:** Version **1.0** · Capacitor-era build **33** was WAITING_FOR_REVIEW (submission `dee02292-0cf1-48c0-95ab-3bd8002b91f7`). Prefer swapping to the Tauri binary above for ongoing releases.
- Screenshots / previews: six frames each for iPhone 6.7" and iPad 13" live in `store/screenshots/`; confirm ASC slots match before submit.
- Portal-only: confirm **App Privacy** nutrition labels if ASC still flags them.
