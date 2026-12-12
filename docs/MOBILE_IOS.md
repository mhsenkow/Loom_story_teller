# iOS shells — maintained strategy (LOOM-652)

Loom ships two iOS wrappers around the same static Next export (`out/`). They are **not** interchangeable for release.

## Production path: Tauri iOS (`src-tauri/gen/apple`)

| Item | Value |
|------|--------|
| Bundle ID | `com.loom.storyteller` |
| Team | `WC44W2QVE4` |
| Native bridge | Tauri 2 (`src-tauri/src/mobile.rs` — no DuckDB) |
| Data | Web-parity: browser ingestion + Worker APIs (`isDesktop()` gates DuckDB IPC) |
| Dev | `make tablet` (or `npm run tablet`) |
| IPA | `make tablet-weave` (or `./scripts/ios-submit.sh build`) |
| Xcode | `make tablet-xcode` (Archive / Distribute) |

Re-auth Apple ID in Xcode → Settings → Accounts before the first IPA build. This is the **supported App Store / TestFlight** path documented in [AGENTS.md](../AGENTS.md).

## Experimental / legacy: Capacitor (`ios/` + `capacitor.config.ts`)

| Item | Notes |
|------|--------|
| Same bundle ID | Kept for parity experiments; do not archive both to App Store Connect |
| Bridge | Capacitor WebView only |
| Build | `npx cap sync ios` after `npm run build` — **not** wired into `make tablet-weave` |

Use Capacitor only when explicitly testing Capacitor plugins. Release ownership stays with **Tauri iOS**.

## Feature parity matrix

| Capability | Tauri iOS | Capacitor iOS |
|------------|-----------|---------------|
| Static export in bundle | Yes | Yes |
| DuckDB / folder IPC | No (by design) | No |
| Worker `/api/*` | Yes (absolute origin) | Yes |
| Native share / export fallbacks | Web Share + download | Same |
| TestFlight automation | `make tablet-weave` / `scripts/ios-submit.sh` | Manual Xcode |

## Android (sibling)

Play Store uses Capacitor Android (`android/`), not Tauri. See [MOBILE_ANDROID.md](./MOBILE_ANDROID.md) and [android/PLAY_STORE.md](../android/PLAY_STORE.md). Same `com.loom.storyteller` application id; do not treat Capacitor iOS as the App Store owner.

## Before each mobile release

1. `make ios-preflight` (or `./scripts/ios-version-check.sh` + `./scripts/ios-cli-check.sh`)
2. Archived-build smoke: [MOBILE_ARCHIVE_TEST.md](./MOBILE_ARCHIVE_TEST.md)
3. Device journeys: [MOBILE_ACCEPTANCE.md](./MOBILE_ACCEPTANCE.md)
4. Import / Files picker (if data-in changed): [MOBILE_PICKER.md](./MOBILE_PICKER.md)

## Related docs

| Doc | Role |
|-----|------|
| [MOBILE_ANDROID.md](./MOBILE_ANDROID.md) | Capacitor Android / Play AAB |
| [MOBILE_ACCEPTANCE.md](./MOBILE_ACCEPTANCE.md) | Physical-device release checklist |
| [MOBILE_ARCHIVE_TEST.md](./MOBILE_ARCHIVE_TEST.md) | Archived static export on device |
| [MOBILE_PICKER.md](./MOBILE_PICKER.md) | Document picker / import edge cases |
| [CAPABILITY_MATRIX.md](./CAPABILITY_MATRIX.md) | Cross-runtime feature matrix |
