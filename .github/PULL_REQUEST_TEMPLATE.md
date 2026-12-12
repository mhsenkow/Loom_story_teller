## Summary

<!-- User-visible outcome. What changes for people using Loom? -->

-

## Runtimes touched

<!-- Check all that apply. -->

- [ ] Desktop (Tauri + DuckDB)
- [ ] Web (static export / browser ingest)
- [ ] iOS (web-parity shell)
- [ ] Android (web-parity shell)
- [ ] Worker (`catalog-proxy` / feeds / publish)

## Test plan

- [ ] `make check` passes locally
- [ ] `make ci` ready for merge / release gate
- [ ] Desktop: exercise affected DuckDB / IPC paths (if checked above)
- [ ] Web: verify browser / upload / live-feed paths (if checked above)
- [ ] iOS / Android: smoke the web-parity journey (if checked above)
- [ ] Worker: route / health / cache behavior verified (if checked above)

## Docs / changelog

- [ ] `DOCS.md` updated for internal architecture or data-path changes
- [ ] `README.md` updated when the change is user-facing
- [ ] `src/lib/changelog.ts` entry added when people will notice it
- [ ] N/A — no doc or changelog update needed
