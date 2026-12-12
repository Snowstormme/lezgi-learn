# P3.4 — Full Application Text Normalization Integration Audit

**Branch:** `feat/p3-4-text-normalization-integration-audit` (based on `feat/p3-3-unicode-normalization-fixes` at `a27ecab`; `main` untouched at `f38dcc9`)  
**Mode:** End-to-end integration audit & cross-layer test suite (no broad refactoring, no remote DB changes, no dictionary merges).

---

## 1. End-to-End Text Lifecycle Audit (Layers A–G)

### A. User Input & B. Dictionary
- **Frontend (`features/dictionary/components/dictionary-explorer.tsx`):** Uses `toCanonicalLezgiSearchForm()` (Lezgi) + `normalizeRussianForLookup()` (Russian). Matches `кӀвал`, `КӀВАЛ`, `к1вал`, NFD `йиф`, and Russian `ё/е` identically to backend.
- **Backend (`features/ai/orchestrator.ts:searchDictionaryUnified`) & REST `GET /api/v1/dictionary/search`:** Uses `inspectAndNormalizeLezgiText().searchForm` + `normalizeRussianForLookup()`.
- **Residual nuance (FINDING-01):** `toCanonicalLezgiSearchForm("  Салам,   стха!  ")` preserves punctuation (`"салам, стха!"`), whereas `inspectAndNormalizeLezgiText().searchForm` strips punctuation (`"салам стха"`). Searching with trailing punctuation (`"Салам!"`) therefore matches on `/api/v1/dictionary/search` and MCP, but not in client-side `dictionary-explorer.tsx`.
- **Duplicate & synonym integrity:** `v-rahun` remains archived; `muhman`/`qunagh`, `dishegli`/`pab`, `bade`/`chexi-dide` remain distinct published synonyms (zero merges).

### C. Translation Engine (`features/ai/ml-engine.ts`, `features/ai/ml-text.ts`)
- `RU → LEZ` and `LEZ → RU` normalize via `normalizeMlText()` (NFC + context-aware palochka `U+04C0` + `ё → е`).
- NFD `"йиф".normalize('NFD')` → `"Ночь"` (consistent with NFC); `"Hello"` → `"[hello]"` (no palochka corruption); `"10"` → `"ЦӀуд"`, `"100"` → `"Виш"`; comma-separated multi-clause and OSV preserved; original `queryText` returned untouched.

### D. Lessons, Exercises, Grading & SRS
- **Server grading (`features/learning/grading.ts`, `lib/lezgi-utils.ts:isLezgiAnswerCorrect`)** and **SQL grading (`public.complete_lesson_verified` → `public.normalize_lezgi_answer` in migration `0006`):** Both apply NFC, context-aware palochka replacement ONLY after `[КкПпТтЦцЧч]`, canonical `U+04C0` (`Ӏ`), and punctuation stripping.
- **Safety:** Genuine minimal pairs (`вах` vs `вахъ`) remain distinct; digits (`10`, `100`) are never rewritten; XP/SRS server-side protections remain intact.
- **Residual nuance (FINDING-02):** Internal UI lookup maps in `features/learning/queries.ts:172,307`, `lesson-runner.tsx:114,119,449`, and `unit-header-banner.tsx:208,476` still call raw `.toLowerCase()` on Lezgi strings (producing `U+04CF` consistently on both sides of their own maps, so self-consistent internally, but inconsistent with `toCanonicalLezgiSearchForm` if ever compared across layers).

### E. AI Tutor (`features/ai/tutor-llm.ts`, `features/ai/actions.ts`)
- Original user `message` is preserved verbatim in conversation history and LLM prompts.
- `buildTutorGroundingContext()` normalizes only its internal search copies; Russian, English (`"Hello"`), and Azerbaijani (`"İlkin salam şəhər"`) inputs are NOT rewritten with Lezgi palochka characters.

### F. API & MCP (`app/api/v1/*`, `app/api/mcp/route.ts`, `features/mcp/server.ts`)
- REST `/api/v1/dictionary/search`, `/api/v1/translate`, `/api/v1/analyze`, `/api/v1/evaluate` and MCP tools (`search_lezgi_dictionary`, `translate_to_lezgi`, `translate_from_lezgi`, `analyze_lezgi_sentence`) share the exact same `features/ai/orchestrator.ts` backend and return identical hit counts and normalized forms across all 14 matrix cases (`dictBe === mcpHits` on `15 / 15` probes).

### G. Persistence, Database & Migration `0006` Compatibility
- Verified on real disposable **PostgreSQL 18.6 (`en_US.UTF-8`)**: migrations `0001`–`0006` apply cleanly in sequence with zero errors, zero data loss, and `CREATE OR REPLACE FUNCTION public.normalize_lezgi_answer(text)` is backward-compatible with `0005` (`complete_lesson_verified`).
- **Residual nuance (FINDING-03 — Azerbaijani Dotted `İ` `U+0130`):** JavaScript `.toLowerCase()` maps `İ` (`U+0130`) to `i + U+0307` (`"i\u0307lkin"`), whereas PostgreSQL `lower()` under `en_US.UTF-8` maps `İ` to plain `i` (`"ilkin"`). Must be explicitly handled with locale-aware casing (`toLocaleLowerCase('az')` / stripping `\u0307` after `i`) before Azerbaijani (`AZ ↔ LEZ`) search or grading is implemented.

---

## 2. Cross-Layer Consistency Matrix (14 Required Cases — Live Executed)

| # | Case | Raw Input | Frontend (`toCanonicalLezgiSearchForm`) | Backend (`inspectAndNormalizeLezgiText`) | ML (`normalizeMlText`) | SQL `0006` (`normalize_lezgi_answer`) | API / MCP Dict Hits | Consistent? |
|---|---|---|---|---|---|---|---|---|
| 1 | Lowercase Lezgi | `кӀвал` | `кӀвал` | `кӀвал` | `кӀвал` | `кӀвал` | `3` / `3` | **Yes** |
| 2 | Uppercase Lezgi | `КӀВАЛ` | `кӀвал` | `кӀвал` | `кӀвал` | `кӀвал` | `3` / `3` | **Yes** |
| 3 | Title Case | `КӀвал` | `кӀвал` | `кӀвал` | `кӀвал` | `кӀвал` | `3` / `3` | **Yes** |
| 4 | NFC input | `йиф` (NFC) | `йиф` | `йиф` | `йиф` | `йиф` | `3` / `3` | **Yes** |
| 5 | NFD input | `йиф` (NFD) | `йиф` | `йиф` | `йиф` | `йиф` | `3` / `3` | **Yes** |
| 6 | Canonical `U+04C0` | `чӀал` | `чӀал` | `чӀал` | `чӀал` | `чӀал` | `3` / `3` | **Yes** |
| 7 | Lookalike `U+04CF` | `чӏал` | `чӀал` | `чӀал` | `чӀал` | `чӀал` | `3` / `3` | **Yes** |
| 8 | Contextual `к1вал` | `к1вал` | `кӀвал` | `кӀвал` | `кӀвал` | `кӀвал` | `3` / `3` | **Yes** |
| 9 | English `Hello` | `Hello` | `hello` | `hello` | `hello` | `hello` | `0` / `0` | **Yes** |
| 10 | Azerbaijani | `İlkin salam şəhər` | `i̇lkin salam şəhər` (`U+0307`) | `i̇lkin salam şəhər` (`U+0307`) | `i̇lkin salam şəhər` (`U+0307`) | `ilkin salam şəhər` (no `U+0307`) | `0` / `0` | **Partial (FINDING-03: JS vs PG `İ`)** |
| 11 | Russian `ё` | `тёмная ночь` | `тёмная ночь` (RU lookup: `темная ночь`) | `темная ночь` | `темная ночь` | `тёмная ночь` | `1` / `1` | **Yes (via RU lookup)** |
| 12 | Numeric `10` / `100` | `10` / `100` | `10` / `100` | `10` / `100` | `10` / `100` | `10` / `100` | `3` / `3` | **Yes** |
| 13 | Mixed Cyr/Lat | `сaлам` (`a` `U+0061`) | `сaлам` | `сaлам` (`mixedScriptIssues: 1`) | `сaлам` | `сaлам` | `0` / `0` | **Yes** |
| 14 | Punct & spaces | `  Салам,   стха!  ` | `салам, стха!` | `салам стха` | `салам стха` | `салам стха` | `0` / `0` | **Partial (FINDING-01: FE keeps punct)** |

---

## 3. Summary of Findings & Prioritized Next Recommendations

1. **FINDING-01 (Low — FE punctuation stripping):** Strip punctuation in `dictionary-explorer.tsx`'s search query comparison (or reuse `normalizeLezgiInputForComparison`) so `"Салам!"` matches identically on frontend and API.
2. **FINDING-02 (Low — Internal UI `.toLowerCase()` maps):** Replace remaining raw `.toLowerCase()` calls on `lemma_lez` in `features/learning/queries.ts`, `lesson-runner.tsx`, and `unit-header-banner.tsx` with `toCanonicalLezgiSearchForm()`.
3. **FINDING-03 (Low/Future AZ — Azerbaijani `İ` `U+0130`):** When implementing Azerbaijani (`AZ ↔ LEZ`) search/grading, use locale-aware Azerbaijani lowercasing so JS (`i + U+0307`) and PostgreSQL (`i`) never diverge.
4. **Supabase PG 15 staging check:** Verify `0006_unicode_normalization_fix.sql` on Supabase's actual PG 15 image (`supabase db lint` + `normalize(..., NFC)`) alongside `0005` during staging deployment.
