# iOS — Loom

Bundle ID: `com.loom.storyteller` · Team: `WC44W2QVE4`

**Production App Store / TestFlight path is Tauri iOS** (`src-tauri/gen/apple`), not this Capacitor tree. The `ios/` Capacitor shell is legacy / experimental only — do not archive both to the same listing.

## Docs

- Store listing & Connect checklist: [APP_STORE_CONNECT.md](APP_STORE_CONNECT.md)
- Shell strategy (Tauri vs Capacitor): [docs/MOBILE_IOS.md](../docs/MOBILE_IOS.md)
- Acceptance: [docs/MOBILE_ACCEPTANCE.md](../docs/MOBILE_ACCEPTANCE.md)

## Commands (repo root)

| Target | Purpose |
|--------|---------|
| `make tablet` | Simulator / device dev (web-parity) |
| `make tablet-weave` | App Store IPA → TestFlight |
| `make tablet-xcode` | Open Xcode for Archive / Distribute |

Web-parity only: no DuckDB on iPad/iPhone. Re-auth Apple ID in Xcode → Settings → Accounts before the first IPA build.
