# Parser coverage inventory (LOOM-497)

**Current pointer:** [NEXT_STEPS.md](NEXT_STEPS.md). Pass IV feed/fixture batch (IV-4) and FEMA note (#34): [PASS_IV.md](PASS_IV.md).

**Living planning docs:** [NEXT_STEPS.md](NEXT_STEPS.md) (current pointer) · [PASS_IV.md](PASS_IV.md) (Pass IV checklist) · [PARSER_COVERAGE_INVENTORY.md](PARSER_COVERAGE_INVENTORY.md) (this map)

| Surface | Module | Fixture tests |
|---------|--------|---------------|
| Browser CSV/TSV | `mock-data.ts` | `mock-data.test.ts` |
| Browser ingest | `webIngest.ts` | `webFormats.test.ts`, `importParity.test.ts` |
| Worker transforms | `workers/sourceTransforms.ts` | `sourceTransforms.test.ts` |
| Web stream parsers | `webStreams.ts` | `webStreamsParsers.test.ts`, `webStreamsResilience.test.ts` |
| Desktop sources | `sources.rs` | `sources_tests.rs` (Rust) |

**Golden fixtures (triple pass):** `firms_viirs.csv`, `nwis_iv.json`, `starlink_gp.json`, `lobsters.json` under `src-tauri/tests/fixtures/sources/` — locked in `sourceTransforms.test.ts` (Worker transform → `parseSourceRows`). Rust boundary fixtures for the same kinds remain a follow-up; degraded Worker payloads covered in LOOM-498 cases in that test file.

**USAFacts:** When gateway fixtures or ACS/BLS columns change, bump `SOURCE_CACHE_KIND_REV` (Worker + desktop cache key) so stale columnar shapes are not served. See `docs/USAFACTS.md`.

**FEMA page size:** Worker `handleSource` for FEMA is capped by Cloudflare’s **50 subrequest** limit (probe budget ≤45). Prefer a single list/API page over multi-page fan-out; increasing page size must stay inside that budget or Discover will mark the feed resting. (Pass IV IV-4 #34.)
