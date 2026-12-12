# Brand mark sources

Master Loom app-icon artwork (woven cube). This folder is the **source** for native store / shell icons. Web favicons, PWA icons, and Open Graph / social preview art live under [`public/`](../public/) and are checked in separately.

## Files

| File | Role |
|------|------|
| `loom-icon-1024.png` | Canonical 1024×1024 mark. Edit this (or replace it), then regenerate downstream icons. |
| `loom-icon-1024-dark.png` | Dark appearance variant. Produced by `scripts/prepare-app-icons.mjs` (flatten on dark chrome). |
| `loom-icon-1024-tinted.png` | Tinted / grayscale template for iOS Home Screen tinting. Produced by the same script. |
| `loom-icon-1024.pre-amber.png` | Snapshot kept beside the canonical file (same pixel size). Not used by the regenerate scripts. |

## App icons (iOS / Android / desktop)

1. Put the new mark in `brand/loom-icon-1024.png`.
2. Run `node scripts/prepare-app-icons.mjs` — writes dark + tinted variants here, copies Any / Dark / Tinted 1024s into `ios/store/` and `ios/App/App/Assets.xcassets/AppIcon.appiconset/`, and updates that appiconset `Contents.json`.
3. Run `npx tauri icon brand/loom-icon-1024.png` — refreshes `src-tauri/icons/` (desktop) and Android mipmaps / related sizes.

Store docs that point here: [`ios/APP_STORE_CONNECT.md`](../ios/APP_STORE_CONNECT.md), [`android/PLAY_STORE.md`](../android/PLAY_STORE.md).

## GitHub / social preview and public web assets

Not generated from this folder. Served from `public/` and referenced by root metadata in `src/app/layout.tsx`:

| Asset | Use |
|-------|-----|
| `public/og.png` | Open Graph + Twitter card image (`/og.png`); also what link unfurls and GitHub-style social previews use when the page metadata points at it. |
| `public/favicon-16x16.png`, `favicon-32x32.png` | Browser favicons |
| `public/apple-touch-icon.png` | Apple touch icon (180×180) |
| `public/icon-192.png`, `icon-512.png` | PWA / `manifest.webmanifest` |

When the mark changes, update those `public/` files by hand (or a separate export) if they should match the new cube; `prepare-app-icons.mjs` does not touch them.
