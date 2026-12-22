# AGENTS.md

Created: Tuesday, December 22, 2026 at 2:15 AM PST

Operating rules for AI coding agents working inside `wjkoh/monograph-ui`.

## Hard Boundaries

1. **Zero Real PII:** Use only generic placeholders (`Alice Smith`, `Bob Jones`, `Acme`, `example.com`) in demos, docs, and screenshots.
2. **Zero Node Packages:** Never add `package.json` runtime dependencies, Tailwind, Sass, or bundler toolchains. Scripts under `scripts/` must use Node.js built-in modules only.
3. **Strict CSP Demo Hygiene:** Never add inline `style="..."` attributes, `<script>` tags, or external CDN URLs to `demo/*.html`.
4. **Verification Gate:** After editing any file under `css/` or `demo/`, always run `node scripts/build.mjs && node scripts/verify.mjs` before committing.
