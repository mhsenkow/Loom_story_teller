# Cursor agent config

This folder holds Cursor-specific wiring. It is **not** the product source of truth.

## Read these first (repo root)

1. [`AGENTS.md`](../AGENTS.md) — agent map, conventions, feature checklist
2. [`DOCS.md`](../DOCS.md) — architecture, data flow, IPC, chart pipeline
3. [`rules/loom-stack.mdc`](rules/loom-stack.mdc) — always-on Cursor summary of Loom contracts

On conflicts, **AGENTS.md** and **DOCS.md** win. `loom-stack.mdc` is a short Cursor mirror.

## What’s here

| Path | Role |
|------|------|
| `rules/loom-stack.mdc` | Always-applied Loom standards for Cursor sessions |

Do not duplicate product docs into new Cursor rules; edit the root docs and keep the rule in sync.

## `.claude/`

The sibling [`.claude/`](../.claude/) directory is **gitignored** (local Claude Code / worktrees only). Ignore it for Loom product guidance; use the three sources above.
