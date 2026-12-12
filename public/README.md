# `public/` — static web assets

Files here are copied as-is into the Next static export and served at the site root (web UI, Cloudflare Worker, Capacitor shells). Prefer editing sources here rather than under `out/`.

## Icons and social

| File | Role |
|------|------|
| `favicon-16x16.png`, `favicon-32x32.png` | Browser tab favicons |
| `apple-touch-icon.png` | iOS home-screen icon |
| `icon-192.png`, `icon-512.png` | PWA / manifest icons (`purpose`: any + maskable on 512) |
| `og.png` | Open Graph / link-preview (**1200×630**); keep in sync with `layout.tsx` meta. Repo copy for GitHub Settings → Social preview: `docs/github-social.png` |

## Fonts

`fonts/` holds the 16 bundled typefaces (WOFF2 + per-family `LICENSE`). See [`fonts/README.md`](fonts/README.md) for the catalog, `manifest.json`, and update workflow. CSS lives in `src/styles/fonts.css`.

## PWA and cache

| File | Role |
|------|------|
| `manifest.webmanifest` | Web app manifest (name, theme, icons, share target) |
| `sw.js` | Service worker; must revalidate (see `_headers`) |
| `build-id.txt` | Deploy build stamp for cache busting |
| `_headers` | Cloudflare / static host cache and CSP report-only rules |

## Other

| File | Role |
|------|------|
| `privacy.html` | Standalone privacy page |

Do not put secrets or large generated datasets here. Keep binaries under version control only when they are product assets (icons, fonts, OG).
