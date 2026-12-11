# Dependency Security Risk Report

Generated from live `npm audit` and `npm audit --omit=dev` against `package-lock.json` on branch `feat/nlp-platform-audit-v1`. No audit findings are suppressed or hidden.

## 1. Zod Advisory Remediation (`GHSA-mrhx-c7xc-m3w5`) — FIXED

| Field | Verified Fact |
|---|---|
| Previous version | `zod@3.25.76` (affected by `GHSA-mrhx-c7xc-m3w5`, High) |
| Upgraded version | **`zod@4.6.7`** (`"^4.6.7"` in `package.json`, patched in `>=4.6.6`) |
| Advisory status | **Resolved** — no longer reported by `npm audit` or `npm audit --omit=dev`. |
| Code change required | Updated `parseValidatedJson` signature in `lib/api-v1.ts` (`z.ZodType<Output, z.ZodTypeDef, Input>` → `T extends z.ZodType`); all 15 importing files compile cleanly and pass all tests and production build. |

---

## 2. Remaining `npm audit` Findings (Unfiltered)

### Production Dependencies (`npm audit --omit=dev` — 2 vulnerabilities: 1 moderate, 1 high)
1. **`postcss@8.4.31`** (exact-pinned inside `node_modules/next/package.json` of `next@15.5.29`) — **High** (`GHSA-6g55-p6wh-862q`, `GHSA-r28c-9q8g-f849`, `GHSA-fxqj-rqcc-2cmp`, `GHSA-qx2v-qp2m-jg93`).
   - *Verified via `npm ls next postcss`:* Top-level `postcss` (used by `tailwindcss`, `autoprefixer`, `vite`) is already **`8.5.33`** (patched, NOT vulnerable). Only `next@15.5.29`'s internal exact pin (`"postcss": "8.4.31"`) triggers the advisory.
   - *Upgrade path:* `next@15.5.29` is the latest `15.x` backport release. No compatible non-major patch exists without forcing `next@16.5.1` (breaking major, requires `@opennextjs/cloudflare` & `next-intl` compatibility verification) or an unsupported `overrides` hack. Next.js's internal PostCSS runs only at build time on trusted first-party CSS (zero runtime untrusted CSS exposure).
2. **`next@15.5.29`** — **Moderate** (transitive dependency on `postcss@8.4.31` above).

### Development-Only Dependencies (`npm audit` total: 16 vulnerabilities — 8 moderate, 5 high, 3 critical)
None of these ship in the production Cloudflare Worker bundle, but they affect local dev / CI machines:
- **`vitest` / `tinypool` / `@vitest/mocker`** — **Critical** (`GHSA-5gmw-xhrv-c9v3`, `GHSA-85c8-ppgw-ccpr`, `GHSA-82fw-gwwq-j7x9`, `GHSA-qxg6-89mg-rqv8`). Fix requires SemVer major `vitest@5.x`.
- **`cross-spawn`** — **Critical** (`GHSA-ghv9-86vm-4v8m`, Windows-only batch command injection). Fix available via `npm audit fix` (non-breaking).
- **`wrangler` / `miniflare` / `ws`** — **High** (`GHSA-37g9-w4hg-h9qr` in `ws` `<8.23.0`). Fix available via updating `wrangler` (non-breaking).
- **`@opennextjs/cloudflare` / `@opennextjs/aws` / `@node-minify/terser` / `terser` / `glob` / `minimatch`** — **Moderate**. Fixes available via non-breaking updates.
