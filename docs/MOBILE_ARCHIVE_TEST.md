# Archived static frontend on device (LOOM-683)

Run this smoke **before each mobile RC**, then continue with [MOBILE_ACCEPTANCE.md](./MOBILE_ACCEPTANCE.md). Goal: prove the packaged `out/` export (not Metro / `next dev`) talks to absolute Worker origins.

## Build

1. Export static UI: `make weave-web` (writes `./out`).
2. Package a release shell:
   - **iOS (supported):** `make tablet-weave` → IPA under `src-tauri/gen/apple/build/`
   - **iOS (Xcode Archive UI):** `make tablet-xcode`
   - **Android:** `make phone-weave` → `android/app/build/outputs/bundle/release/app-release.aab`  
     (web-only refresh without AAB: `make phone-sync`)
3. Install the archive on a simulator or physical device (no local Next/Tauri/Capacitor live-reload server).

Shell strategy: [MOBILE_IOS.md](./MOBILE_IOS.md) · [MOBILE_ANDROID.md](./MOBILE_ANDROID.md).

## Smoke

1. Cold launch → open a catalog chart → import a local CSV → export PNG.
2. Confirm API calls hit `https://loom.ibm.io/api/*` (not `capacitor://localhost/api` or relative `/api` against the WebView origin).
3. If import paths changed, also run [MOBILE_PICKER.md](./MOBILE_PICKER.md).

## Record

Device model, OS version, commit SHA, and which command produced the archive (`tablet-weave` / `phone-weave`) in release notes.

## Related docs

| Doc | Role |
|-----|------|
| [MOBILE_ACCEPTANCE.md](./MOBILE_ACCEPTANCE.md) | Full physical-device journeys |
| [MOBILE_PICKER.md](./MOBILE_PICKER.md) | Document picker edge cases |
| [MOBILE_IOS.md](./MOBILE_IOS.md) | Tauri iOS commands |
| [MOBILE_ANDROID.md](./MOBILE_ANDROID.md) | Capacitor Android commands |
