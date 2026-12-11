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
1. **`postcss <=8.5.22`** (bundled as `postcss@8.4.31` inside `next@15.5.29`) — **High** (`GHSA-6g55-p6wh-862q`, `GHSA-r28c-9q8g-f849`, `GHSA-fxqj-rqcc-2cmp`, `GHSA-qx2v-qp2m-jg93`).
   - *Context:* `next@15.5.29` is already the latest `15.x` backport release (`npm view next dist-tags`). PostCSS is build-time CSS tooling inside Next.js and does not process untrusted user CSS at runtime. Upstream fix requires a breaking major upgrade to `next@16.5.1` (deferred until `@opennextjs/cloudflare` and `next-intl` compatibility is verified).
2. **`next@15.5.29`** — **Moderate** (transitive dependency on `postcss` above).

### Development-Only Dependencies (`npm audit` total: 16 vulnerabilities — 8 moderate, 5 high, 3 critical)
None of these ship in the production Cloudflare Worker bundle, but they affect local dev / CI machines:
- **`vitest` / `tinypool` / `@vitest/mocker`** — **Critical** (`GHSA-5gmw-xhrv-c9v3`, `GHSA-85c8-ppgw-ccpr`, `GHSA-82fw-gwwq-j7x9`, `GHSA-qxg6-89mg-rqv8`). Fix requires SemVer major `vitest@5.x`.
- **`cross-spawn`** — **Critical** (`GHSA-ghv9-86vm-4v8m`, Windows-only batch command injection). Fix available via `npm audit fix` (non-breaking).
- **`wrangler` / `miniflare` / `ws`** — **High** (`GHSA-37g9-w4hg-h9qr` in `ws` `<8.23.0`). Fix available via updating `wrangler` (non-breaking).
- **`@opennextjs/cloudflare` / `@opennextjs/aws` / `@node-minify/terser` / `terser` / `glob` / `minimatch`** — **Moderate**. Fixes available via non-breaking updates.
