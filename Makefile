# =================================================================
#  🧵 LOOM — Command Loom (run `make` to see all commands)
# =================================================================
#  Every command is a weaving metaphor because we're extra like that.
#
#  Quick ref:
#    make spin       — full dev (Tauri + Next.js + Ollama, hot reload)
#    make thread     — frontend-only dev (no Rust)
#    make check      — TS + Worker + Rust + Vitest + coverage
#    make ci         — full PR gate (incl. MCP + bundle budget)
#    make weave      — production .app bundle
#    make tablet     — iOS sim/device (web-parity)
#    make phone      — Android Studio / device (web-parity)
#    make spool      — generate sample data for testing
#    make shuttle    — web UI in Docker
#    make loft       — deploy web UI to Cloudflare Workers
#    make loft-mcp   — deploy Loom MCP / ChatGPT plugin Worker
#    make unspool    — remove generated .loom-data
#    make unravel    — deep clean (deps, build artifacts, data)
# =================================================================

.DEFAULT_GOAL := help
SHELL := /bin/bash

# --- Colors for pretty output ---
PURPLE := \033[0;35m
CYAN   := \033[0;36m
GREEN  := \033[0;32m
DIM    := \033[2m
RESET  := \033[0m
BOLD   := \033[1m

# =================================================================
#  HELP
# =================================================================

.PHONY: help
help: ## 🧵 Show all Loom commands
	@echo ""
	@echo "  $(PURPLE)$(BOLD)🧵 LOOM$(RESET) — Data Storyteller"
	@echo "  $(DIM)Local-first data storytelling for macOS$(RESET)"
	@echo ""
	@echo "  $(BOLD)DEVELOP$(RESET)"
	@grep -E '^[a-zA-Z_-]+:.*?## 🔧' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "    $(CYAN)%-22s$(RESET) %s\n", $$1, $$2}'
	@echo ""
	@echo "  $(BOLD)BUILD$(RESET)"
	@grep -E '^[a-zA-Z_-]+:.*?## 📦' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "    $(CYAN)%-22s$(RESET) %s\n", $$1, $$2}'
	@echo ""
	@echo "  $(BOLD)DATA$(RESET)"
	@grep -E '^[a-zA-Z_-]+:.*?## 📊' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "    $(CYAN)%-22s$(RESET) %s\n", $$1, $$2}'
	@echo ""
	@echo "  $(BOLD)DOCKER$(RESET)"
	@grep -E '^[a-zA-Z_-]+:.*?## 🐳' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "    $(CYAN)%-22s$(RESET) %s\n", $$1, $$2}'
	@echo ""
	@echo "  $(BOLD)CLOUD$(RESET)"
	@grep -E '^[a-zA-Z_-]+:.*?## ☁️' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "    $(CYAN)%-22s$(RESET) %s\n", $$1, $$2}'
	@echo ""
	@echo "  $(BOLD)QUALITY$(RESET)"
	@grep -E '^[a-zA-Z_-]+:.*?## ✅' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "    $(CYAN)%-22s$(RESET) %s\n", $$1, $$2}'
	@echo ""
	@echo "  $(BOLD)CLEANUP$(RESET)"
	@grep -E '^[a-zA-Z_-]+:.*?## 🧹' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "    $(CYAN)%-22s$(RESET) %s\n", $$1, $$2}'
	@echo ""

# =================================================================
#  DEVELOP — Day-to-day dev commands
# =================================================================

.PHONY: spin
spin: ## 🔧 Start full dev mode (Tauri + Next.js + Ollama + hot reload)
	@echo "$(PURPLE)🧵 Spinning up the loom...$(RESET)"
	@if command -v ollama >/dev/null 2>&1; then \
		if ! curl -sf http://localhost:11434/api/version >/dev/null 2>&1; then \
			echo "$(DIM)  Starting Ollama in background (Suggest with AI)...$(RESET)"; \
			(ollama serve &); \
			sleep 2; \
		else \
			echo "$(DIM)  Ollama already running$(RESET)"; \
		fi; \
	fi
	npm run tauri dev

.PHONY: thread
thread: ## 🔧 Frontend-only dev server (no Rust, faster startup)
	@echo "$(PURPLE)🧵 Threading the frontend...$(RESET)"
	npm run dev

.PHONY: warp
warp: ## 🔧 Rust backend check (type-check without full build)
	@echo "$(PURPLE)🧵 Warping the backend...$(RESET)"
	cd src-tauri && cargo check

.PHONY: setup
setup: node_modules src-tauri/target ## 🔧 Install all dependencies (first-time setup)
	@echo "$(GREEN)✓ Loom is ready. Run 'make spin' to start.$(RESET)"

node_modules: package.json
	@echo "$(CYAN)Installing JS dependencies...$(RESET)"
	npm install
	@touch node_modules

src-tauri/target: src-tauri/Cargo.toml
	@echo "$(CYAN)Fetching Rust dependencies...$(RESET)"
	cd src-tauri && cargo fetch
	@mkdir -p src-tauri/target

# =================================================================
#  BUILD — Production artifacts
# =================================================================

.PHONY: weave
weave: ## 📦 Production build → .app bundle
	@echo "$(PURPLE)🧵 Weaving the final fabric...$(RESET)"
	npm run tauri build
	@echo "$(GREEN)✓ Bundle at src-tauri/target/release/bundle/$(RESET)"

.PHONY: weave-mas
weave-mas: ## 📦 Mac App Store .pkg (sandbox + user-selected folders)
	@echo "$(PURPLE)🧵 Weaving the Mac App Store fabric...$(RESET)"
	./scripts/mas-build.sh
	@echo "$(GREEN)✓ MAS pkg at src-tauri/target/mas/Loom.pkg$(RESET)"

.PHONY: tablet
tablet: ## 🔧 iOS simulator / device dev (web-parity shell)
	@echo "$(PURPLE)🧵 Threading the tablet loom...$(RESET)"
	npm run tauri ios dev

.PHONY: tablet-weave
tablet-weave: ## 📦 iOS App Store IPA (TestFlight / App Store Connect)
	@echo "$(PURPLE)🧵 Weaving the iPad fabric...$(RESET)"
	@test -d src-tauri/gen/apple || (echo "Run: npm run tauri ios init -- --ci" && exit 1)
	npm run tauri ios build -- --export-method app-store-connect
	@echo "$(GREEN)✓ IPA under src-tauri/gen/apple/build/$(RESET)"
	@echo "  Upload: xcrun altool --upload-app --type ios --file <ipa> --apiKey \$$APPLE_API_KEY_ID --apiIssuer \$$APPLE_API_ISSUER"
	@echo "  Or open Xcode: npm run tablet:xcode → Product → Archive → Distribute"

.PHONY: tablet-xcode
tablet-xcode: ## 📦 Open iOS project in Xcode for Archive / TestFlight
	@echo "$(PURPLE)🧵 Opening Xcode…$(RESET)"
	npm run tauri ios build -- --open

.PHONY: phone
phone: ## 🔧 Android Studio / device (Capacitor web-parity shell)
	@echo "$(PURPLE)🧵 Threading the phone loom...$(RESET)"
	./scripts/android-play-aab.sh open

.PHONY: phone-weave
phone-weave: ## 📦 Android Play Store AAB (Internal testing / Production)
	@echo "$(PURPLE)🧵 Weaving the Android fabric...$(RESET)"
	./scripts/android-play-aab.sh
	@echo "$(GREEN)✓ AAB at android/app/build/outputs/bundle/release/app-release.aab$(RESET)"
	@echo "  Upload: Play Console → Testing → Internal testing (see android/PLAY_STORE.md)"

.PHONY: phone-sync
phone-sync: ## 🔧 Rebuild web + cap sync android (no AAB)
	@echo "$(PURPLE)🧵 Syncing Android web assets...$(RESET)"
	./scripts/android-play-aab.sh sync

.PHONY: weave-web
weave-web: ## 📦 Static web export only (no Tauri shell)
	@echo "$(PURPLE)🧵 Weaving web export...$(RESET)"
	npm run build
	@echo "$(GREEN)✓ Static site at ./out/$(RESET)"

.PHONY: weave-rust
weave-rust: ## 📦 Rust release build only
	@echo "$(PURPLE)🧵 Weaving the rust core...$(RESET)"
	cd src-tauri && cargo build --release

# =================================================================
#  DATA — Sample data generation for testing
# =================================================================

.PHONY: spool
spool: ## 📊 Generate sample datasets (100K scatter / 50K sales / 200K timeseries)
	@echo "$(PURPLE)🧵 Spooling sample data...$(RESET)"
	@mkdir -p .loom-data
	python3 scripts/generate_data.py
	@echo "$(GREEN)✓ Sample data at .loom-data/$(RESET)"
	@echo "  Mount this folder in Loom to explore."

.PHONY: spool-small
spool-small: ## 📊 Generate small test datasets (1K / 500 / 2K rows)
	@echo "$(PURPLE)🧵 Spooling small dataset...$(RESET)"
	@mkdir -p .loom-data
	python3 scripts/generate_data.py --size small
	@echo "$(GREEN)✓ Done$(RESET)"

.PHONY: spool-mega
spool-mega: ## 📊 Generate stress-test datasets (5M / 2M / 5M rows)
	@echo "$(PURPLE)🧵 Spooling mega dataset... (this takes a minute)$(RESET)"
	@mkdir -p .loom-data
	python3 scripts/generate_data.py --size mega
	@echo "$(GREEN)✓ Done$(RESET)"

# =================================================================
#  DOCKER — Containerized workflows
# =================================================================

.PHONY: shuttle
shuttle: ## 🐳 Build and run the web UI in Docker
	@echo "$(PURPLE)🧵 Loading the shuttle...$(RESET)"
	docker compose up --build
	@echo "$(GREEN)✓ Loom web running at http://localhost:3000$(RESET)"

.PHONY: shuttle-build
shuttle-build: ## 🐳 Build Docker image only
	@echo "$(PURPLE)🧵 Building shuttle image...$(RESET)"
	docker compose build

.PHONY: shuttle-down
shuttle-down: ## 🐳 Stop Docker containers
	@echo "$(PURPLE)🧵 Docking the shuttle...$(RESET)"
	docker compose down

.PHONY: shuttle-shell
shuttle-shell: ## 🐳 Shell into running container
	docker compose exec loom-web /bin/sh

# =================================================================
#  CLOUD — Cloudflare Workers (static web UI + MCP)
# =================================================================

.PHONY: loft
loft: check-ts check-worker test ## ☁️ Build + deploy web UI to Cloudflare Workers
	@echo "$(PURPLE)🧵 Lofting the web UI to Cloudflare...$(RESET)"
	npm run deploy
	@echo "$(GREEN)✓ Deployed → https://loom.ibm.io/ (also workers.dev)$(RESET)"

.PHONY: loft-mcp
loft-mcp: check-mcp ## ☁️ Deploy Loom MCP / ChatGPT plugin Worker
	@echo "$(PURPLE)🧵 Lofting the Loom MCP server...$(RESET)"
	cd mcp && npm install && npm run deploy
	@echo "$(GREEN)✓ MCP → https://loom-mcp.mhsenkow.workers.dev/mcp$(RESET)"

.PHONY: thread-mcp
thread-mcp: ## 🔧 Dev-serve Loom MCP Worker locally
	@echo "$(PURPLE)🧵 Threading MCP on :8787...$(RESET)"
	cd mcp && npm install && npm run dev

.PHONY: loft-dry
loft-dry: ## ☁️ Dry-run Cloudflare deploy (no upload)
	@echo "$(PURPLE)🧵 Dry-run loft...$(RESET)"
	npm run deploy:dry

# =================================================================
#  QUALITY — Linting, type-checking, formatting
# =================================================================

.PHONY: check
check: check-ts check-worker check-rust test test-coverage ## ✅ TS + Worker + Rust + Vitest + coverage (no MCP; LOOM-510)
	@echo "$(GREEN)✓ All checks passed$(RESET)"

.PHONY: ci
ci: preflight check-ts check-worker check-mcp build test test-coverage bundle-budget check-rust ## ✅ Full gate (mirrors GitHub CI + Workers + MCP)
	@echo "$(GREEN)✓ CI gate passed$(RESET)"
	@echo "$(CYAN)Note: Playwright e2e is GitHub-only (LOOM_E2E=1); not part of local make ci.$(RESET)"

.PHONY: build
build: weave-web ## ✅ Production static export (CI alias)

.PHONY: bundle-budget
bundle-budget: ## ✅ First-load JavaScript budget
	npm run bundle-budget

.PHONY: preflight
preflight: ## ✅ Node/Rust version preflight (LOOM-663)
	@scripts/preflight-runtimes.sh

.PHONY: check-worker
check-worker: ## ✅ Catalog Worker TypeScript (LOOM-470)
	@echo "$(CYAN)Checking catalog Worker...$(RESET)"
	npx tsc --noEmit -p workers/tsconfig.json

.PHONY: check-mcp
check-mcp: ## ✅ Loom MCP Worker TypeScript (LOOM-471)
	@echo "$(CYAN)Checking MCP Worker...$(RESET)"
	cd mcp && npm ci && npx tsc --noEmit -p tsconfig.json

.PHONY: ios-preflight
ios-preflight: ## ✅ iOS identity + CLI flag sanity (LOOM-669, LOOM-666)
	@scripts/ios-version-check.sh
	@scripts/ios-cli-check.sh

.PHONY: ios-release-preflight
ios-release-preflight: ## ✅ Mobile RC provenance + signing preflight (LOOM-650)
	@chmod +x scripts/ios-release-preflight.sh
	@scripts/ios-release-preflight.sh

.PHONY: test
test: ## ✅ Run unit tests (Vitest + Rust lib tests)
	@echo "$(CYAN)Running tests...$(RESET)"
	npm run test:run
	cd src-tauri && cargo test --lib

.PHONY: check-ts
check-ts: ## ✅ TypeScript type-check + lint
	@echo "$(CYAN)Checking TypeScript...$(RESET)"
	npx tsc --noEmit
	npm run lint

.PHONY: test-coverage
test-coverage: ## ✅ Vitest coverage thresholds (src/lib + workers)
	@echo "$(CYAN)Running coverage thresholds...$(RESET)"
	npm run test:coverage

.PHONY: check-rust
check-rust: ## ✅ Rust fmt check + type-check + clippy
	@echo "$(CYAN)Checking Rust...$(RESET)"
	cd src-tauri && cargo fmt --check
	cd src-tauri && cargo check
	cd src-tauri && cargo clippy --all-targets -- -D warnings

.PHONY: fmt
fmt: ## ✅ Format all code (Prettier + rustfmt)
	@echo "$(CYAN)Formatting...$(RESET)"
	npx prettier --write 'src/**/*.{ts,tsx,css}' 2>/dev/null || true
	cd src-tauri && cargo fmt

# =================================================================
#  CLEANUP — Tear it all down
# =================================================================

.PHONY: unspool
unspool: ## 🧹 Remove generated data
	@echo "$(PURPLE)🧵 Unspooling data...$(RESET)"
	rm -rf .loom-data
	@echo "$(GREEN)✓ Clean$(RESET)"

.PHONY: unravel
unravel: ## 🧹 Deep clean (node_modules, build artifacts, data)
	@echo "$(PURPLE)🧵 Unraveling everything...$(RESET)"
	rm -rf node_modules .next out .loom-data
	cd src-tauri && cargo clean
	@echo "$(GREEN)✓ Fully unwoven$(RESET)"

.PHONY: tidy
tidy: ## 🧹 Light clean (build caches only)
	@echo "$(PURPLE)🧵 Tidying up...$(RESET)"
	rm -rf .next out
	@echo "$(GREEN)✓ Tidy$(RESET)"
