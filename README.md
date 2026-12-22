# Monograph UI

[![CI](https://github.com/wjkoh/monograph-ui/actions/workflows/ci.yml/badge.svg)](https://github.com/wjkoh/monograph-ui/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Created: Tuesday, December 22, 2026 at 2:18 AM PST

A zero-Node, pure-CSS institutional design system for single-binary web dashboards, operator telemetry consoles, client pilots, A2UI surfaces, and long-form technical books.

Monograph UI packages native CSS `@layer` stylesheets and three self-hosted SIL OFL-1.1 variable fonts (`Source Sans 3`, `Literata`, and `JetBrains Mono`) into a 25 KB full bundle with zero build frameworks, zero runtime JavaScript, strict Content-Security-Policy compatibility, WCAG 2.1 AA contrast, 390px mobile parity, obsidian dark mode, and pure `#000000` monochrome laser printouts.

## Screenshots

### Approval Inbox and Agent Operations Console

Flat paper surfaces, a 4-column tabular spend strip, a 7/5 editing and live preview workspace, and a numbered conflict reconciliation table.

![Approval Inbox and Agent Operations Console](docs/screenshots/desktop-ops-inbox.png)

### Autonomous Ledger Telemetry (Light and Obsidian Dark)

Switch between institutional paper and obsidian dark mode by setting `data-theme="dark"` or `data-theme="auto"` on `<html>`.

| Institutional Paper (`light`) | Obsidian Dark (`data-theme="dark"`) |
| :---: | :---: |
| ![Autonomous Ledger Telemetry Light](docs/screenshots/desktop-quant-telemetry.png) | ![Autonomous Ledger Telemetry Dark](docs/screenshots/desktop-quant-dark.png) |

### Investment Committee Deal Review and Locked A2UI Surface

Four-pillar underwriting scorecard paired with an inline ledger-computed A2UI Copilot block using the same semantic classes.

![Deal Review and Locked A2UI Surface](docs/screenshots/desktop-deal-a2ui.png)

### Editorial Technical Chapter and 390px Mobile Parity

Pair `editorial.css` for 690px Literata reading prose and 960px breakout tables. Every wide table stacks cleanly into key-value cards on 390px mobile with zero horizontal overflow.

| Editorial Reading Mode (`editorial.css`) | 390px Mobile Console Stack |
| :---: | :---: |
| ![Editorial Technical Chapter](docs/screenshots/desktop-editorial-chapter.png) | ![390px Mobile Console Stack](docs/screenshots/mobile-quant-telemetry.png) |

### Monochrome Laser Print Mode (`@media print`)

Printing from either light or dark mode automatically strips navigation bars and interactive buttons, switches all text, borders, pills, and vector strokes to pure `#000000` on `#ffffff` paper with zero halftone gray dithering, repeats table headers across page breaks, and avoids splitting rows or callout bands.

![Monochrome Laser Printout](docs/screenshots/print-quant-telemetry.png)

## Architecture

| File | Footprint | Responsibility |
| :--- | :---: | :--- |
| `css/tokens.css` | 6.2 KB | `@layer` cascade, self-hosted `@font-face` rules, light and dark color tokens, `html.text-scale-lg` readability scale, and `#000000` `@media print` overrides |
| `css/console.css` | 14.9 KB | Single top bar, flush-left 1280px rail, 4-column KPI strip, numbered tables with 390px mobile stacking, four-tone semantic pills, buttons, forms, callout bands, and A2UI panels |
| `css/editorial.css` | 2.6 KB | 690px Literata reading prose, 960px breakout tables, blockquotes, code blocks, and editorial callouts |
| `dist/monograph-ui.css` | 24.4 KB | Concatenated single-file bundle of all three stylesheets for one-line vendoring |
| `dist/monograph-console.css` | 21.8 KB | Concatenated console-only bundle (`tokens.css` + `console.css`) |
| `dist/monograph-editorial.css` | 9.5 KB | Concatenated editorial-only bundle (`tokens.css` + `editorial.css`) |
| `fonts/*.woff2` | 308 KB | Self-hosted SIL OFL-1.1 variable Latin WOFF2 fonts with zero external CDN calls |

## Quick Start

### Plain HTML or Single-Binary Go (`//go:embed`)

Copy `dist/monograph-console.css` (or `dist/monograph-ui.css`) and `fonts/` into your embedded static assets directory, then link the stylesheet:

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <link rel="stylesheet" href="/static/css/monograph-console.css" />
  <title>Operator Console</title>
</head>
<body>
  <main class="page">
    <div class="page-head">
      <div>
        <h1 class="page-title">Service Telemetry</h1>
        <p class="page-sub">Zero external dependencies and strict CSP compliance.</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-primary" type="button">Export Snapshot</button>
      </div>
    </div>
  </main>
</body>
</html>
```

### Themes and Accessibility Controls

- **Light default:** Omit `data-theme` on `<html>` for warm institutional paper `#faf9f6` and navy `#1f3b63`.
- **Obsidian dark mode:** Set `<html lang="en" data-theme="dark">`.
- **Automatic OS theme:** Set `<html lang="en" data-theme="auto">` to follow `prefers-color-scheme: dark`.
- **Large readability scale:** Add `class="text-scale-lg"` on `<html>` to scale all proportional typography by 115%.
- **Monochrome printouts:** `@media print` automatically resets light and dark themes to `#000000` ink on `#ffffff` paper with repeating table headers and zero gray halftone dithering.

## Design Invariants

- **Paper surface over shadowed boxes:** Use flat white paper, thin hairlines, and vertical dividers instead of nested drop-shadow cards.
- **At most one primary filled button per viewport:** Reserve `.btn-primary` for the single main action; style secondary controls with `.btn` and preference switches with `.seg-group`.
- **Strict four-tone semantic pills:** Limit status badges to `.pill-ok` emerald, `.pill-warn` amber, `.pill-bad` crimson, and `.pill-info` blue, always paired with geometric glyphs (`✓`, `▲`, `■`, `●`).
- **Tabular numerals everywhere:** Numeric columns, spend metrics, and timestamps use `font-variant-numeric: tabular-nums`.

## Verification and Visual QA

Every check runs offline with zero npm packages using Node.js built-in modules, headless Chromium, Biome, and the W3C Nu HTML5 Checker (`vnu`):

```bash
node scripts/build.mjs
node scripts/verify.mjs
```

Inside `nix develop`, run the strict gate requiring Biome and W3C `vnu`:

```bash
task verify:strict
```

The six-layer verifier enforces:

1. **Bundle and SHA-256 integrity:** Verifies `dist/` bundles match `css/` sources with zero drift and matches [SHA256SUMS](SHA256SUMS).
2. **CSS and JS standards:** Checks balanced syntax, `@layer` order, zero external CDN URLs, zero undefined `var(--token)` references, zero screen `!important` overrides, `node --check`, and `biome lint`.
3. **W3C HTML5 and ARIA landmarks:** Enforces `vnu --Werror`, single `<main id="main-content">`, skip-to-content links, `aria-current="page"`, unique IDs, `<label for>` matching, and zero inline styles or scripts.
4. **Computed WCAG 2.1 AA contrast:** Evaluates real rendered foreground and background luminance across both light and obsidian dark themes (`>= 4.5:1` normal text, `>= 3.0:1` large text).
5. **Monochrome print and readability scale:** Verifies `@media print` renders pure `rgb(0, 0, 0)` on `rgb(255, 255, 255)` with navigation hidden, and `html.text-scale-lg` scales 115% with zero overflow.
6. **Visual QA and Regression Diffing:** Verifies zero horizontal overflow (`scrollWidth <= clientWidth`), loaded self-hosted fonts, zero browser exceptions across 11 desktop and 390px mobile checks, and zero-dependency PNG pixel plus 8x8 perceptual block-diff thresholds against all seven baseline screenshots in `docs/screenshots/`.

To regenerate all screenshots under `docs/screenshots/`:

```bash
node scripts/verify.mjs --write-screenshots
```

## Documentation and Licensing

- [LICENSE](LICENSE) for MIT terms.
- [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) for SIL OFL-1.1 font attributions (`Source Sans 3`, `Literata`, `JetBrains Mono`).
- [SHA256SUMS](SHA256SUMS) for vendoring integrity verification.
- [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md) for contributor standards and vulnerability reporting.
