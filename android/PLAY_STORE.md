# Google Play Console — Loom (Android)

**Last reviewed:** 2026-12-12

Application ID: `com.loom.storyteller`  
Category: **Productivity** · Price: **$4.95** (one-time; no IAP)  
Shell: Capacitor (`android/`) packing the same static UI as [loom.ibm.io](https://loom.ibm.io)

Strategy: [docs/MOBILE_ANDROID.md](../docs/MOBILE_ANDROID.md) · Acceptance: [docs/MOBILE_ACCEPTANCE.md](../docs/MOBILE_ACCEPTANCE.md)

## One-time Console setup

1. Join [Google Play Console](https://play.google.com/console) ($25 USD one-time developer fee if new).
2. **Create app** → name **Loom Storyteller**, default language English (US), app, paid.
3. Enable **Play App Signing** (default). First upload uses the Loom **upload key** in `.secrets/android/`.
4. Complete **Dashboard** tasks before Production: privacy policy, App content (rating, target audience, news/COVID as N/A), Data safety, Store listing, Paid app setup / countries.

## Store listing

### Name
Loom Storyteller  
(short name / launcher: **Loom**)

### Short description (≤80)
Live feeds or a CSV to charts you can share. Data stays on-device.

### Full description
Loom turns interesting data into charts you can actually read — and share.

On Android you get the same storytelling surface as loom.ibm.io:

• Live feeds — earthquakes, aircraft, Wikipedia edits, crypto, weather, and more  
• Chart suggestions that fit your columns  
• Dive — filter, group, and metric without writing SQL  
• Share — PNG for Stories / Square / Wide, or a link that reopens the chart  

Load a CSV from Files, or tap a curated pack / open-data catalog. No account required.

This Play build is a one-time paid download ($4.95) with no in-app purchases and no login. Desktop Loom (macOS) adds folder mount, DuckDB SQL, and WebGPU scatter.

### Graphics
| Asset | File in repo |
|-------|----------------|
| App icon 512×512 | `store-assets/icon-512-opaque.png` (prefer if Console rejects alpha) or `store-assets/icon-512.png` |
| Feature graphic 1024×500 | `store-assets/feature-graphic-1024x500.png` |
| Phone screenshots | `store-assets/phone/` (`01-chart` … `05-map`; ≥2 required) |
| 7" / 10" tablet | Optional but recommended |

Canonical mark: [`brand/loom-icon-1024.png`](../brand/loom-icon-1024.png). Regenerate via `node scripts/prepare-app-icons.mjs`.

### Contact
- Support: https://github.com/mhsenkow/Loom_story_teller  
- Marketing: https://loom.ibm.io  
- Privacy: https://loom.ibm.io/privacy  

## Data safety / content

Mirror iOS App Privacy posture: **no analytics SDK**; disclose network access for user-opened live feeds and optional public share uploads. Privacy policy URL above.

Content rating: questionnaire → expect **Everyone** / PEGI 3-style for productivity + open-data charts (no user-generated chat, no ads).

## Build & upload

```bash
make phone-weave
# → android/app/build/outputs/bundle/release/app-release.aab
```

Play Console → **Testing → Internal testing → Create new release** → upload AAB → add yourself as tester → share opt-in link.

When Internal looks good: promote to Closed testing or Production. First Production review often takes 1–7 days for new developers. Closed testing may require **12 opted-in testers × 14 days** before Production for new paid apps — confirm current Play policy in Console.

## Versioning

| Field | Location | Repo (as of last review) |
|-------|----------|--------------------------|
| `versionName` | `app/build.gradle` | `0.1.2` |
| `versionCode` | same | `2` (must increase every upload) |

## Upload key fingerprints (local)

```bash
keytool -list -v -keystore .secrets/android/loom-upload.jks -alias loom-upload
```

Play Console → App integrity shows the **app signing** cert after first upload; keep the upload key backup.

## Review notes (paste for reviewers)

Paid one-time ($4.95). No login. WebView shell of loom.ibm.io.

1. Launch → “What’s interesting right now” or Data & sources → Earthquakes / Wikipedia.  
2. Chart opens; optional Edit encoding/look.  
3. Share → export PNG.  

Privacy: https://loom.ibm.io/privacy

## Status log

- **2026-10-28:** Paid **USD $4.95**. Listing copy + graphics (icon, feature graphic, phone screenshots) saved. App content (Data safety + Content ratings) filled. **Internal testing** release **1 (1.0)** Active; tester list **Loom internal**. Closed testing (Alpha) track exists but still needs countries + testers + release before Production gates apply.
- **2026-10-28:** Play Console app created (`com.loom.storyteller`); category Productivity; contact/privacy filled.
- **2026-10-27:** Capacitor `android/` scaffolded; release AAB via `make phone-weave`.
