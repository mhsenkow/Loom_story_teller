# Changelog guide (“What’s new”)

Source of truth: [`src/lib/changelog.ts`](../src/lib/changelog.ts). That file feeds the in-app **What’s new** modal and the quiet links in the sidebar, Settings, and Help.

## When to add an entry

Follow step 7 of the [AGENTS.md](../AGENTS.md) feature checklist:

> If people will notice it, add an item to the top release in `src/lib/changelog.ts`. Write for users, not developers.

**Add** when the change is user-visible: new behavior, clearer copy, fixed broken journeys, new feeds or charts people can open.

**Skip** for internal refactors, CI/docs-only work, dependency bumps with no product change, and agent/dev tooling.

## How to edit

1. Newest release first in `CHANGELOG`.
2. Prefer appending an item to the current top release when shipping in the same day/pass.
3. Start a new release object (new `id`, `date`, `title`, optional `summary`, `items`) when the ship is a distinct pass or calendar day. Bump `id` with a suffix if two releases share a date (e.g. `2026-12-12-pass4`).
4. Titles and details should read like product notes — plain language, no ticket IDs or module names unless the user sees them.
5. Do not rewrite older releases unless correcting a factual error.

## Where it shows up

- Returning users see unseen releases once in the What’s new modal (before the discover scan).
- After that, the same notes stay available from sidebar / Settings / Help.
