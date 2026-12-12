# Android shell — Play Store path

Loom on Android uses **Capacitor** wrapping the same static Next export (`out/`) as the browser and the iOS web-parity shell (Tauri iOS). There is no DuckDB on Android.

| Item | Value |
|------|--------|
| Application ID | `com.loom.storyteller` |
| Shell | Capacitor (`android/` + `capacitor.config.ts`) |
| Data | Web-parity: uploads, IndexedDB, Worker `/api/*` |
| Min / target SDK | 24 / 36 |
| Dev | `make phone` (sync + open Android Studio) |
| Sync only | `make phone-sync` (rebuild web + `cap sync`; no AAB) |
| Play AAB | `make phone-weave` (or `./scripts/android-play-aab.sh`) |

## Why Capacitor (not Tauri Android)

iOS App Store release stays on **Tauri iOS** ([MOBILE_IOS.md](./MOBILE_IOS.md)). Android ships Capacitor so we keep one WebView shell with Play’s expected Gradle / App Bundle flow, matching the experimental Capacitor iOS tree without competing with the Tauri iOS archive.

## Signing (upload key)

Play App Signing should own the **app signing key**. Loom keeps a local **upload key**:

- Keystore: `.secrets/android/loom-upload.jks` (gitignored)
- Properties: `.secrets/android/keystore.properties` → copied to `android/keystore.properties` by the build script

Never commit `.jks` / `keystore.properties`. Back up `.secrets/android/` offline; losing the upload key requires a Play Console key reset.

## Before each Play release

1. Bump `versionCode` / `versionName` in `android/app/build.gradle`.
2. `make phone-weave` (builds `app-release.aab`).
3. Upload the AAB to Internal testing (then Closed / Production) per [android/PLAY_STORE.md](../android/PLAY_STORE.md).
4. Archived-build smoke: [MOBILE_ARCHIVE_TEST.md](./MOBILE_ARCHIVE_TEST.md).
5. Device journeys: [MOBILE_ACCEPTANCE.md](./MOBILE_ACCEPTANCE.md).
6. Import / Files picker (if data-in changed): [MOBILE_PICKER.md](./MOBILE_PICKER.md).

## Feature parity

Same matrix row as browser / iOS web path in [CAPABILITY_MATRIX.md](./CAPABILITY_MATRIX.md): no DuckDB, Worker feeds, share via Web Share / download.

## Related docs

| Doc | Role |
|-----|------|
| [MOBILE_IOS.md](./MOBILE_IOS.md) | Tauri iOS (App Store / TestFlight) |
| [MOBILE_ACCEPTANCE.md](./MOBILE_ACCEPTANCE.md) | Physical-device release checklist |
| [MOBILE_ARCHIVE_TEST.md](./MOBILE_ARCHIVE_TEST.md) | Archived static export on device |
| [MOBILE_PICKER.md](./MOBILE_PICKER.md) | Document picker / import edge cases |
| [android/PLAY_STORE.md](../android/PLAY_STORE.md) | Play listing / store checklist |
