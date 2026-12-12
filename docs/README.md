# Loom docs index

Developer notes under `docs/`. Prefer **living guides** and **platform** docs over dated dumps when behavior may have drifted. Deeper architecture lives in [DOCS.md](../DOCS.md); agent map in [AGENTS.md](../AGENTS.md).

## Start here (prominent)

| Doc | Why |
|-----|-----|
| [CAPABILITY_MATRIX.md](CAPABILITY_MATRIX.md) | What each runtime (desktop / web / iOS / Android) can do |
| [USAFACTS.md](USAFACTS.md) | Authority for `usafacts_*` feeds, columns, retries, charts |
| [DEPLOYMENT_GATES.md](DEPLOYMENT_GATES.md) | PR → preview → production promotion |
| [MOBILE_IOS.md](MOBILE_IOS.md) | Tauri vs Capacitor iOS shell strategy |
| [MOBILE_ANDROID.md](MOBILE_ANDROID.md) | Capacitor Android / Play path |
| [MOBILE_ACCEPTANCE.md](MOBILE_ACCEPTANCE.md) | Physical-device release checklist |
| [MOBILE_ARCHIVE_TEST.md](MOBILE_ARCHIVE_TEST.md) | Archived-static (no Metro) device smoke |
| [MOBILE_PICKER.md](MOBILE_PICKER.md) | Document picker + device sign-off |

Screenshots for the product README: [screenshots/README.md](screenshots/README.md).

---

## Living guides

Ongoing policy, budgets, and product contracts. Update these when behavior changes.

| Doc | Use when |
|-----|----------|
| [CAPABILITY_MATRIX.md](CAPABILITY_MATRIX.md) | Platform limits and parity claims |
| [USAFACTS.md](USAFACTS.md) | Changing a USAFacts series, ACS variable, or column |
| [PRIVACY_NATIVE.md](PRIVACY_NATIVE.md) | Local vs network surfaces by shell |
| [PERFORMANCE_BUDGETS.md](PERFORMANCE_BUDGETS.md) | Parse / main-thread / bundle size budgets |
| [ADVISORY_TRIAGE.md](ADVISORY_TRIAGE.md) | npm / Rust advisory cadence before release |
| [MONITORING.md](MONITORING.md) | Alerts, schedules, always-on Worker cron |
| [DATA_LIBRARY.md](DATA_LIBRARY.md) | My data / bookmarks / combinations |
| [OFFLINE_CACHING.md](OFFLINE_CACHING.md) | Offline read/write boundaries |
| [BROWSER_JSON_FLATTEN.md](BROWSER_JSON_FLATTEN.md) | Nested JSON / NDJSON ingest policy |
| [PARSER_COVERAGE_INVENTORY.md](PARSER_COVERAGE_INVENTORY.md) | Which parsers have fixture tests |
| [LOCAL_DATA_CONTROLS.md](LOCAL_DATA_CONTROLS.md) | Inspect / clear client storage map |

---

## Platform

Shells, deploy, and update delivery.

| Doc | Use when |
|-----|----------|
| [MOBILE_IOS.md](MOBILE_IOS.md) | iOS shell strategy (Tauri production path) |
| [MOBILE_ANDROID.md](MOBILE_ANDROID.md) | Android Capacitor / Play Store path |
| [MOBILE_ACCEPTANCE.md](MOBILE_ACCEPTANCE.md) | Physical-device RC checklist |
| [MOBILE_ARCHIVE_TEST.md](MOBILE_ARCHIVE_TEST.md) | Packaged `out/` smoke before acceptance |
| [MOBILE_PICKER.md](MOBILE_PICKER.md) | Mobile document picker certification |
| [DEPLOYMENT_GATES.md](DEPLOYMENT_GATES.md) | Promotion gates and credentials |
| [WEB_DEPLOY.md](WEB_DEPLOY.md) | `make loft`, wrangler, static-export limits |
| [DOCKER.md](DOCKER.md) | `make shuttle` local Docker UI (no Worker `/api/*`) |
| [WORKER_ENVIRONMENTS.md](WORKER_ENVIRONMENTS.md) | Production vs preview Worker / KV / secrets |
| [UPDATE_CHANNELS.md](UPDATE_CHANNELS.md) | How each platform gets updates |
| [CHANGELOG_GUIDE.md](CHANGELOG_GUIDE.md) | When to add in-app What’s new entries |

---

## Audits / archive

Point-in-time snapshots and closed backlogs. **Not current product truth** — use for ticket archaeology; verify against code (`sourceRegistry.ts`, `chartSpecParity.ts`, `package.json`) and the living guides above.

| Doc | Why archived |
|-----|----------------|
| [LOOM_700_IMPROVEMENTS_2026-10-12.md](LOOM_700_IMPROVEMENTS_2026-10-12.md) | **Archive** — closed LOOM-001…700 dump (2026-10-12); living work → [NEXT_STEPS.md](NEXT_STEPS.md) |
| [DEPENDENCY_AUDIT_2026-10-12.md](DEPENDENCY_AUDIT_2026-10-12.md) | Dependency pins snapshot; triage via [ADVISORY_TRIAGE.md](ADVISORY_TRIAGE.md) |
| [UPSTREAM_ENDPOINTS_2026-10-12.md](UPSTREAM_ENDPOINTS_2026-10-12.md) | Upstream inventory snapshot; registry + Worker are authoritative |
| [PORTABLE_SPEC_PARITY_2026-10-12.md](PORTABLE_SPEC_PARITY_2026-10-12.md) | Generated SpecParity table; refresh from `chartSpecParity.ts` if needed |
| [CHART_QUALITY_AUDIT.md](CHART_QUALITY_AUDIT.md) | Historical chart quality checkpoint log |

---

## Planning

Active pointers, checklists, and open design trackers. Checkboxes may lag `main` — verify before treating an item as unfinished.

| Doc | Notes |
|-----|-------|
| [NEXT_STEPS.md](NEXT_STEPS.md) | Current shortlist / post–LOOM-700 pointer |
| [PASS_IV.md](PASS_IV.md) | Holistic Pass IV batches + stretch |
| [DATA_FEED_COLLECTIONS_PLAN.md](DATA_FEED_COLLECTIONS_PLAN.md) | Feed / Collections plan (Phases 0–2 shipped) |
| [DISCOVER_100.md](DISCOVER_100.md) | Discover “first look” improvement checklist |
| [ENCODING_VISUAL_IMPROVEMENTS.md](ENCODING_VISUAL_IMPROVEMENTS.md) | Encoding / Visual panel shipped-vs-next |
| [MULTI_IMPORT_OUTCOMES.md](MULTI_IMPORT_OUTCOMES.md) | Proposed multi-file import UX (not a shipped contract) |
