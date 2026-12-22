# Contributing to Monograph UI

Created: Tuesday, December 22, 2026 at 2:15 AM PST

Thank you for contributing to Monograph UI. Every change must preserve zero-build pure CSS, strict CSP compliance, WCAG 2.1 AA contrast, and zero external runtime dependencies.

## Hard Rules

1. **Zero Build Frameworks or Runtime JS:** Keep all production stylesheets pure CSS using native `@layer` cascades. Do not introduce Tailwind, PostCSS, Sass, npm dependencies, or runtime JavaScript frameworks.
2. **Strict CSP Hygiene:** Demo HTML pages must contain zero inline `style="..."` attributes, zero `<script>` tags, and zero external CDN links.
3. **Four-Tone Semantic Discipline:** Keep status colors restricted to emerald `ok`, amber `warn`, crimson `bad`, and blue `info` paired with accessible geometric glyphs.
4. **Zero Real PII:** Use generic synthetic fixtures such as `Alice Smith`, `Bob Jones`, `Acme`, and `example.com` across all demos and screenshots.
5. **Pure Black Monochrome Print:** Preserve `@media print` rules rendering `#000000` ink and borders on `#ffffff` paper with zero halftone gray dithering.

## Local Verification

Run the build and verification suite before opening a pull request:

```bash
node scripts/build.mjs
node scripts/verify.mjs
```

To regenerate README screenshots after visual updates:

```bash
node scripts/verify.mjs --write-screenshots
```
