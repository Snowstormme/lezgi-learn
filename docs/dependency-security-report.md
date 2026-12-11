# Dependency Security Risk Report

Generated from live `npm audit` and `npm audit --omit=dev` against `package-lock.json` on branch `feat/nlp-platform-audit-v1`. No audit findings are suppressed or hidden.

## 1. Zod Advisory Investigation (`GHSA-mrhx-c7xc-m3w5`)

| Field | Verified Fact |
|---|---|
| Installed version | `zod@3.25.76` (requested `"^3.24.2"` in `package.json`) |
| Advisory ID | `GHSA-mrhx-c7xc-m3w5` (npm advisory `1243066`) |
| Severity | **High** |
| Title | *Zod can exhaust memory while validating oversized constrained collections* |
| Affected range | `<4.6.6` (all Zod 3.x releases are affected) |
| Compatible patched 3.x version | **None.** The fix is only published in `zod@4.6.6+` (`npm audit` suggests `zod@4.6.7`, SemVer major). |

### Does It Affect APIs Used by Lezgi Learn?
- **Partially, with strong mitigations already in place.**
- Across all 15 files importing `zod`, constrained collection schemas (`z.array(...)`) appear in only **4 places**:
  1. `app/api/v1/evaluate/route.ts:14` — `acceptedVariants: z.array(z.string().trim().min(1).max(400)).max(10).optional()`
  2. `features/mcp/server.ts:237` — `acceptedVariants: z.array(z.string().trim().min(1).max(400)).max(10).optional()`
  3. `features/ai/actions.ts:60` — `history: z.array(chatTurnSchema).max(10).optional()`
  4. `features/learning/actions.ts:112` — `matchedPairs: z.array(...).max(20).optional()` and `submissions: z.array(exerciseSubmissionSchema).max(50)`
- **Current Mitigations (Implemented in P1):**
  - All HTTP REST (`/api/v1/*`) and MCP (`/api/mcp`) endpoints reject bodies `> 16 KB` (`413`) and reject JSON structures with `> 300` total nodes or nesting depth `> 10` (`400`) **before Zod ever parses the payload**.
  - **Residual Exposure:** Next.js Server Actions (`features/ai/actions.ts`, `features/learning/actions.ts`) rely on Next.js's default 1 MB body limit rather than the 16 KB API helper, so an oversized array sent directly to a Server Action still reaches Zod 3.x unless capped or upgraded to Zod 4.

### Feasibility of Migrating to Zod 4 (`zod@^4.6.7`)
- **Feasibility: High (Low-effort, ~1–2 hour isolated PR).**
- Inspection of all 15 importing files shows almost exclusively standard `z.object`, `z.string`, `z.number`, `z.enum`, `z.array`, `z.boolean`, `z.union`, `z.unknown`, `z.ZodError` calls.
- **Only 1 direct breaking type signature found:**
  - `lib/api-v1.ts:251`: `schema: z.ZodType<Output, z.ZodTypeDef, Input>` (`z.ZodTypeDef` was removed/renamed in Zod 4; replace with `z.ZodType<Output>` or `z.ZodType`).
  - Minor check needed on `z.string().email()` / `z.string().uuid()` / `z.string().url()` deprecation warnings in Zod 4 (still supported or trivially migrated to `z.email()`, `z.uuid()`, `z.url()`).
- **Recommendation:** Schedule a dedicated PR to upgrade `zod` to `^4.6.7`, update `lib/api-v1.ts:251`, and run the full test + build suite.

---

## 2. All Other `npm audit` Findings (Unfiltered)

### Production Dependencies (`npm audit --omit=dev` — 3 vulnerabilities: 1 moderate, 2 high)
1. **`zod@3.25.76`** — **High** (`GHSA-mrhx-c7xc-m3w5`, above).
2. **`postcss <=8.5.22`** (bundled inside `next@15.5.29`) — **High** (`GHSA-6g55-p6wh-862q`, `GHSA-r28c-9q8g-f849`, `GHSA-fxqj-rqcc-2cmp`, `GHSA-qx2v-qp2m-jg93`).
   - *Context:* Build-time CSS tooling inside Next.js; does not process untrusted runtime user CSS in this app. Upstream fix requires breaking major upgrade to `next@16.5.1`.
3. **`next@15.5.29`** — **Moderate** (transitive dependency on `postcss` above).

### Development-Only Dependencies (`npm audit` total: 16 vulnerabilities — 8 moderate, 5 high, 3 critical)
None of these ship in the production Cloudflare Worker bundle, but they affect local dev / CI machines:
- **`vitest` / `tinypool` / `@vitest/mocker`** — **Critical** (`GHSA-5gmw-xhrv-c9v3`, `GHSA-85c8-ppgw-ccpr`, `GHSA-82fw-gwwq-j7x9`, `GHSA-qxg6-89mg-rqv8`). Fix requires SemVer major `vitest@5.x`.
- **`cross-spawn`** — **Critical** (`GHSA-ghv9-86vm-4v8m`, Windows-only batch command injection). Fix available via `npm audit fix` (non-breaking).
- **`wrangler` / `miniflare` / `ws`** — **High** (`GHSA-37g9-w4hg-h9qr` in `ws` `<8.23.0`). Fix available via updating `wrangler` (non-breaking).
- **`@opennextjs/cloudflare` / `@opennextjs/aws` / `@node-minify/terser` / `terser` / `glob` / `minimatch`** — **Moderate**. Fixes available via non-breaking updates.
