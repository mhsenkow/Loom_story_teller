# Mobile release acceptance checklist (LOOM-700)

Complete on a **physical device** using an **archived static export** (IPA, Release AAB/APK, or Release build — not `next dev` / `make tablet` / `make phone` hot reload alone).

Build the archive first: [MOBILE_ARCHIVE_TEST.md](./MOBILE_ARCHIVE_TEST.md). Shell strategy: [MOBILE_IOS.md](./MOBILE_IOS.md) · [MOBILE_ANDROID.md](./MOBILE_ANDROID.md).

**Build under test:** _______________  
**Device / OS:** _______________  
**Shell:** Tauri iOS ☐ · Capacitor Android ☐ · Capacitor iOS (experimental) ☐  
**Tester / date:** _______________

## Journey

| Step | Pass | Notes / backlog ID |
|------|------|-------------------|
| Fresh install opens to Start / onboarding | ☐ | |
| Discover or import data (local file or catalog) | ☐ | See also [MOBILE_PICKER.md](./MOBILE_PICKER.md) |
| Chart renders and responds to encoding changes | ☐ | |
| Keyboard / field editing in Query or Dive | ☐ | |
| Background app → resume (no white screen) | ☐ | |
| Force-quit → reopen; session / folder state sane | ☐ | |
| Export PNG, CSV, or HTML reaches Share or Files | ☐ | |
| Share a chart PNG → Save Image asks for Photos access and saves (no crash) | ☐ | iOS |
| Feedback → Attach screenshot → Take Photo asks for camera access (no crash) | ☐ | |
| Airplane mode: offline message, no infinite spinner | ☐ | |
| Oversized file rejected with clear error | ☐ | |

## Evidence

- Screenshot or screen recording for share/export step
- Version + build from Settings, Xcode Organizer, or Play Internal testing build details
- Link any failure to a `LOOM-###` item in the backlog

## Physical-device notes (Pass III)

- Record StatusBar / safe-area insets (notch, home indicator) and keyboard covering live-edit sheets.
- Confirm Discover cold open stays usable under ~8 s on mid-tier phones when online; note failures as backlog, not SLA breaches.
- Capacitor Android: verify StatusBar style matches theme; Tauri iOS (and experimental Capacitor iOS, if tested) should both clear the share/export Photos prompt.

## Sign-off

Mark only the track(s) you actually exercised. Do not treat this checklist as store approval status.

- ☐ Ready to upload for **TestFlight / App Store Connect** (Tauri iOS — `make tablet-weave`)
- ☐ Ready to upload for **Play Internal testing** (Capacitor Android — `make phone-weave`)

## Related docs

| Doc | Role |
|-----|------|
| [MOBILE_IOS.md](./MOBILE_IOS.md) | Tauri vs Capacitor iOS |
| [MOBILE_ANDROID.md](./MOBILE_ANDROID.md) | Capacitor Android / Play AAB |
| [MOBILE_ARCHIVE_TEST.md](./MOBILE_ARCHIVE_TEST.md) | Pre-acceptance archived-build smoke |
| [MOBILE_PICKER.md](./MOBILE_PICKER.md) | Import / Files picker device checks |
