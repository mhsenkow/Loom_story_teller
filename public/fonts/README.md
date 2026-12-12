# Bundled Loom typefaces

Loom ships **16 named faces** — the same set exposed in Settings / Chart → Visual typography (`FONT_CHOICES` in `src/lib/fontCatalog.ts`) and claimed in the product README. Family CSS names match the picker (without Fontsource’s “Variable” suffix). Each family lives in its own subdirectory next to this file.

## The 16 faces

| Group | CSS family | Directory | Form | Styles | Weights |
|-------|------------|-----------|------|--------|---------|
| Sans | Inter | `inter/` | variable | normal + italic | 100–900 |
| Sans | IBM Plex Sans | `ibm-plex-sans/` | variable | normal + italic | 100–700 |
| Sans | Geist | `geist/` | variable | normal + italic | 100–900 |
| Sans | Source Sans 3 | `source-sans-3/` | variable | normal + italic | 200–900 |
| Sans | Atkinson Hyperlegible Next | `atkinson-hyperlegible-next/` | variable | normal + italic | 200–800 |
| Sans | DM Sans | `dm-sans/` | variable | normal + italic | 100–1000 |
| Sans | Space Grotesk | `space-grotesk/` | variable | normal | 300–700 |
| Sans | Manrope | `manrope/` | variable | normal | 200–800 |
| Serif | Lora | `lora/` | variable | normal + italic | 400–700 |
| Serif | Libre Baskerville | `libre-baskerville/` | variable | normal + italic | 400–700 |
| Serif | Source Serif 4 | `source-serif-4/` | variable | normal + italic | 200–900 |
| Serif | Fraunces | `fraunces/` | variable | normal + italic | 100–900 |
| Serif | IBM Plex Serif | `ibm-plex-serif/` | static | normal + italic | 300, 400, 500, 600, 700 |
| Mono | JetBrains Mono | `jetbrains-mono/` | variable | normal + italic | 100–800 |
| Mono | Fira Code | `fira-code/` | variable | normal | 300–700 |
| Mono | IBM Plex Mono | `ibm-plex-mono/` | static | normal + italic | 300, 400, 500, 600, 700 |

Variable-axis families are preferred. **IBM Plex Mono** and **IBM Plex Serif** use static weight/style files. WOFF fallbacks are omitted; supported Loom runtimes use WOFF2. All unicode subsets shipped by the pinned Fontsource packages are retained.

## License and attribution

Every family directory includes its upstream `LICENSE`. All sixteen are **SIL Open Font License 1.1**. Keep each `LICENSE` when redistributing the fonts. Attribution lines below match the copyright / rights notice at the top of each present `LICENSE` (Fontsource package copies):

| Family | Attribution (from `LICENSE`) |
|--------|------------------------------|
| Inter | Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter) |
| IBM Plex Sans | Copyright 2019 IBM Corp. |
| Geist | Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font) |
| Source Sans 3 | Google Inc. |
| Atkinson Hyperlegible Next | Copyright 2020-2024 The Atkinson Hyperlegible Next Project Authors (https://github.com/googlefonts/atkinson-hyperlegible-next) |
| DM Sans | Copyright 2014 The DM Sans Project Authors (https://github.com/googlefonts/dm-fonts) |
| Space Grotesk | Copyright 2020 The Space Grotesk Project Authors (https://github.com/floriankarsten/space-grotesk) |
| Manrope | Copyright 2019 The Manrope Project Authors (https://github.com/sharanda/manrope) |
| Lora | Copyright 2011 The Lora Project Authors (https://github.com/cyrealtype/Lora-Cyrillic), with Reserved Font Name “Lora” |
| Libre Baskerville | Copyright 2012 The Libre Baskerville Project Authors (https://github.com/impallari/Libre-Baskerville) |
| Source Serif 4 | Google Inc. |
| Fraunces | Copyright 2020 The Fraunces Project Authors (github.com/undercasetype/Fraunces) |
| IBM Plex Serif | Copyright 2020 IBM Corp. |
| JetBrains Mono | Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono) |
| Fira Code | Copyright 2014-2020 The Fira Code Project Authors (https://github.com/tonsky/FiraCode) |
| IBM Plex Mono | Copyright 2017 IBM Corp. |

Source packages: [Fontsource](https://fontsource.org/docs/getting-started/install).

## Manifest, CSS, and updates

`manifest.json` records each upstream package, exact version, download URL, SHA-512 archive integrity, supported styles/weights, and included files. Archives were checked against registry integrity before extraction.

`src/styles/fonts.css` holds the matching `@font-face` rules. Files are served from this directory and bundled into native shells. Browsers request only used faces/subsets; the service worker caches used WOFF2 files per application build. No third-party runtime font requests or build-time downloads are required.

When updating fonts, verify archive integrity, preserve each `LICENSE`, update `manifest.json` and `fonts.css` together, and run `src/lib/__tests__/fontCatalog.test.ts`. New deployments get a fresh static cache through the build ID. Do not add font binaries outside the pinned manifest workflow.
