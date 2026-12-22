# Security Policy

Created: Tuesday, December 22, 2026 at 2:15 AM PST

Monograph UI is a static pure-CSS and self-hosted font kit designed for strict Content-Security-Policy environments and air-gapped single-binary deployments.

## Security Guarantees

- **Zero Runtime JavaScript:** No scripts ship in `css/` or `dist/`, eliminating client-side script execution surface.
- **Zero External Network Calls:** Every font file lives locally under `fonts/` with zero Google Fonts, CDN, or third-party asset requests.
- **Strict CSP Compatible:** All reference templates avoid inline `style="..."` attributes and inline scripts.
- **Deterministic Integrity:** [SHA256SUMS](./SHA256SUMS) records cryptographic digests for every CSS source file, concatenated bundle under `dist/`, and bundled WOFF2 font.

## Reporting a Vulnerability

Please report security issues privately through GitHub Security Advisories on this repository rather than opening a public issue.
