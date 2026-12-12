# P3.5 — Cross-Layer Normalization Consistency Remediation Report

**Branch:** `feat/p3-5-normalization-consistency-fixes` (based on `feat/p3-4-text-normalization-integration-audit` at `2168665`; `main` untouched at `f38dcc9`)  
**Scope:** Resolved all three residual findings (`FINDING-01`, `FINDING-02`, `FINDING-03`) from `docs/p3-4-text-normalization-integration-audit.md` with zero dictionary content edits and zero weakening of answer/XP/SRS protections.

---

## 1. Resolution of Findings

### FINDING-01 — Frontend Punctuation Inconsistency
- **Root Cause:** `toCanonicalLezgiSearchForm()` preserved punctuation (`"салам, стха!"`), whereas backend `inspectAndNormalizeLezgiText().searchForm`, ML `normalizeMlText()`, and SQL `normalize_lezgi_answer()` stripped punctuation (`"салам стха"`).
- **Fix:** Added explicit `normalizeLezgiForSearch(input)` in `lib/lezgi-utils.ts` (NFC + context-aware canonical `U+04C0` palochka + lookup punctuation stripping + whitespace collapsing) and wired it into `features/dictionary/components/dictionary-explorer.tsx`. Display text (`word.lemma_lez`, `ex.sentence_lez`) and sentence-level translation punctuation remain untouched.

### FINDING-02 — Internal Learning UI Normalization Drift
- **Root Cause:** Raw `.toLowerCase()` calls on Lezgi lemmas in `features/learning/queries.ts`, `features/learning/components/lesson-runner.tsx`, and `features/learning/components/unit-header-banner.tsx` caused JavaScript `U+04C0 → U+04CF` palochka drift in internal lookup maps.
- **Fix:** Replaced Lezgi lookup key construction and lookup reads in all three files with `normalizeLezgiForSearch()` / `toCanonicalLezgiSearchForm()`. Russian option fallbacks (`opt.toLowerCase().trim()`) were preserved untouched. Verified `0` `U+04CF` keys in `getPublishedLessonDetail().word_transcriptions`.

### FINDING-03 — Azerbaijani Dotted `İ` (`U+0130`) & Dotless `I`/`ı` (`U+0049`/`U+0131`)
- **Root Cause:** ECMAScript `.toLowerCase()` maps `İ` (`U+0130`) to `i + U+0307` (`"i\u0307lkin"`), whereas PostgreSQL `en_US.UTF-8` `lower()` maps `İ` to plain `i` (`"ilkin"`).
- **Fix:** Added an explicit, language-scoped `normalizeAzerbaijaniForLookup(input)` in `lib/lezgi-utils.ts` (never applied globally to Lezgi, Russian, or English):
  - Applies NFC first.
  - Maps `İ` (`U+0130`) → `i` (`U+0069`, zero `U+0307` leakage) and `I` (`U+0049`) → `ı` (`U+0131`).
  - Preserves `i`, `ı`, `ə`, `ş`, `ç`, `ğ`, `ö`, `ü` and never mutates the caller's original string.
- **JS vs. Database Documentation:** When future PostgreSQL Azerbaijani lookup indexes are added, use an explicit ICU Azerbaijani collation (`"az-x-icu"`) or explicit `replace(lower(replace(normalize(val, NFC), 'I', 'ı')), 'İ', 'i')` so SQL matches `normalizeAzerbaijaniForLookup()` identically. Full `AZ ↔ LEZ` translation remains unsupported pending corpus collection.

---

## 2. Before / After Examples

| Case | Before P3.5 | After P3.5 |
|---|---|---|
| FE dictionary search `"Салам!"` | 0 matches (kept `!`) | Matches `"Салам"` (parity with `/api/v1/dictionary/search`) |
| `normalizeLezgiForSearch("  Салам,   стха!  ")` | N/A (`"салам, стха!"` via `toCanonicalLezgiSearchForm`) | `"салам стха"` (identical to BE, ML, SQL) |
| `word_transcriptions` keys for `КӀвал` | `"к\u04CFвал"` (`U+04CF` drift) | `"к\u04C0вал"` (canonical `U+04C0`) |
| `normalizeAzerbaijaniForLookup("İlkin IŞIQ")` | JS `.toLowerCase()` → `"i\u0307lkin işiq"` (`U+0307` leak, wrong `I`) | `"ilkin ışıq"` (clean dotted/dotless `i`/`ı`, zero `U+0307`) |

---

## 3. Files Changed (7 total)
- `lib/lezgi-utils.ts` — added `normalizeLezgiForSearch()` and `normalizeAzerbaijaniForLookup()`.
- `features/dictionary/components/dictionary-explorer.tsx` — switched Lezgi search matching to `normalizeLezgiForSearch()`.
- `features/learning/queries.ts` — replaced raw `.toLowerCase()` on Lezgi lemma maps with `normalizeLezgiForSearch()` / `toCanonicalLezgiSearchForm()`.
- `features/learning/components/lesson-runner.tsx` — replaced raw `.toLowerCase()` on Lezgi hint & image maps with `toCanonicalLezgiSearchForm()`.
- `features/learning/components/unit-header-banner.tsx` — replaced raw `.toLowerCase()` on Lezgi word counting & transcription comparison with `toCanonicalLezgiSearchForm()`.
- `tests/p3-5-normalization-consistency.test.ts` *(new — 4 comprehensive regression tests)*.
- `docs/p3-5-normalization-consistency-report.md` *(this report)*.

---

## 4. Verification Results

| Check | Command | Exit Code | Result |
|---|---|---|---|
| Unit & Regression Tests | `npm test` | `0` | **25/25 test files, 127/127 tests passed** (incl. 4 new P3.5 tests) |
| TypeScript Check | `npm run typecheck` | `0` | Clean (`0` errors) |
| ESLint | `npm run lint` | `0` | Clean (`0` errors; 1 pre-existing warning in `ProfilePreview.tsx`) |
| Content Validation | `npm run content:validate` | `0` | Valid (1,737 words, 11 units, 88 lessons, 528 exercises, 40 phrases) |
| ML Evaluation | `npm run ml:eval` | `0` | Zero leakage; `RU→LEZ` BLEU-4 `92.65` / chrF++ `97.78`; `LEZ→RU` BLEU-4 `23.87` / chrF++ `60.36` |
| Production Build | `npm run build` | `0` | Compiled & generated 16 static pages cleanly |
| Real PostgreSQL 18.6 Suite | `bash tests/db/run-pg-tests.sh` | `0` | Migrations `0001`–`0006` OK, `PASS [0006]`, `TEST 1`–`6` PASS, Concurrency A/B/C PASS |

---

## 5. Remaining Limitations
- Full `AZ ↔ LEZ` and `EN ↔ LEZ` translation remain unsupported until verified parallel corpora exist.
- Migration `0006_unicode_normalization_fix.sql` is verified on real local PostgreSQL 18.6 (`en_US.UTF-8`), and still awaits `supabase db lint` on Supabase's PG 15 staging image before production apply.
- Native-speaker review remains at `0 / 100` in `content/linguistic-review/lezgi-validation-dataset.json`.
