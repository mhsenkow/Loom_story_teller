# Android (Capacitor)

Play shell for Loom. Application ID: `com.loom.storyteller`.

**Web-parity only:** Capacitor packs the same static Next export as the browser. No DuckDB — uploads, IndexedDB, and Worker `/api/*` match the web path.

## Commands

| Target | Role |
|--------|------|
| `make phone` | Dev: rebuild web, `cap sync`, open Android Studio |
| `make phone-weave` | Release: signed Play Store AAB |
| `make phone-sync` | Rebuild web + sync only (no AAB) |

## Docs

| Doc | Role |
|-----|------|
| [PLAY_STORE.md](./PLAY_STORE.md) | Play Console listing, pricing, store checklist |
| [docs/MOBILE_ANDROID.md](../docs/MOBILE_ANDROID.md) | Shell strategy, signing, release steps |
| [docs/MOBILE_ACCEPTANCE.md](../docs/MOBILE_ACCEPTANCE.md) | Device acceptance checklist |

Never commit `.jks` or `keystore.properties` (upload key lives under `.secrets/android/`).
