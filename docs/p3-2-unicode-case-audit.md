# P3.2 — Unicode, Case Sensitivity & Lexical Collision Audit

**Branch:** `feat/p3-2-unicode-case-audit` (branched from `feat/p3-lezgi-dataset-quality` at `031ad8c`; `main` untouched at `f38dcc9`)  
**Mode:** Read-only audit + automated regression tests (no dictionary edits, no production code rewrites).  
**Machine-Readable Report:** `content/audits/p3-2-lexical-collision-report.json`

---

## 1. Confirmed Technical Defects (Verified by Execution)

| ID | Severity | File & Line | Confirmed Defect | Reproducible Evidence |
|---|---|---|---|---|
| **BUG-01** | **High** | `features/ai/ml-text.ts:6–18` (`normalizeMlText`) | **Missing `.normalize('NFC')`.** Decomposed Unicode (NFD, common on macOS/iOS keyboards) breaks Cyrillic `й` (`и U+0438 + ̆ U+0306`) and `ё` (`е U+0435 + ̈ U+0308`). | `runDatabaseMlTranslation("йиф".normalize("NFD"), "lez_to_ru")` returns **`"[йиф]"` (OOV failure)** instead of `"Ночь"`. `normalizeMlText("тёмная".normalize("NFD"))` leaves `U+0308` intact instead of mapping `ё → е`. |
| **BUG-02** | **High** | `features/ai/ml-text.ts:10` (`normalizeMlText`) | **Global Latin `I`/`l` corruption.** `.replace(/[IІl\|ӏ]/g, PALOCHKA)` replaces Latin `I` and `l` even outside Cyrillic ejective contexts. | `normalizeMlText("Hello")` → **`"heӀӀo"`**. Will corrupt English and Azerbaijani inputs once `EN↔LEZ` and `AZ↔LEZ` are enabled. |
| **BUG-03** | **Medium** | `lib/lezgi-utils.ts:44`, `supabase/migrations/0005_multilingual_nlp_platform.sql:554`, `features/ai/ml-text.ts:13`, `lib/lezgi-orthography.ts:120` | **Cross-layer Palochka casing drift (`U+04C0` vs `U+04CF`).** In JS, `'КӀвал'.toLowerCase()` turns `Ӏ` (`U+04C0`) into `ӏ` (`U+04CF`). `normalizeMlText` and `inspectAndNormalizeLezgiText.searchForm` output `U+04C0`, while `normalizeLezgiInputForComparison`, SQL `normalize_lezgi_answer`, and naive `.toLowerCase()` UI maps (`lesson-runner.tsx:114,119`, `learning/queries.ts:172,307`) output `U+04CF`. | Strict `===` comparisons between `searchForm` (`U+04C0`) and naive `.toLowerCase()` (`U+04CF`) fail silently. |
| **BUG-04** | **Medium** | `lib/lezgi-utils.ts:40`, `supabase/migrations/0005_multilingual_nlp_platform.sql:553` | **Over-broad digit/Latin replacement.** Both replace `[1Iil\|Іі]` globally rather than only after Lezgi ejective consonants `[КкПпТтЦцЧч]`. | Numeric `"1"` in `"10"` becomes `"ӏ0"` during comparison normalization. |
| **BUG-05** | **Medium** | `features/dictionary/components/dictionary-explorer.tsx:88` | **Frontend vs. Backend search inconsistency.** Client-side dictionary filtering uses `word.lemma_lez.toLowerCase().includes(rawLowerQuery)` without NFC or palochka normalization, unlike backend `searchDictionaryUnified` (`/api/v1/dictionary/search`). | Searching `"к1вал"` or NFD `"йиф"` works on `/api/v1/dictionary/search` (`3` hits for `к1вал`), while naive `.toLowerCase().includes()` misses non-canonical input. |
| **BUG-06** | **Low** | `content/schema.ts:21–24` (`lezgiTextSchema`) | **Silent mutation on Zod parse.** `lezgiTextSchema` applies `.transform((val) => normalizeLezgiOrthography(val))` directly to stored `lemma_lez` / `sentence_lez` instead of preserving untouched raw input alongside a separate normalized search form. | Any non-canonical spelling in source JSON is silently rewritten during load rather than flagged separately. |

---

## 2. Normalizer Consistency Matrix

| Component / File | NFC? | Palochka Output | Scope of `1`/`I`/`l` Replacement | `ё → е`? | Mutates Raw? |
|---|---|---|---|---|---|
| `lib/lezgi-orthography.ts` (`inspectAndNormalizeLezgiText`) | **Yes** | `U+04C0` (`Ӏ`) | Context-aware (`[КкПпТтЦцЧч]` only) | No (preserves `ё`) | **No** (`raw` preserved) |
| `features/ai/ml-text.ts` (`normalizeMlText`) | **NO (BUG-01)** | `U+04C0` (`Ӏ`) | **Global for `I`/`l` (BUG-02)**, context-aware for `1` | Yes | No |
| `lib/lezgi-utils.ts` (`normalizeLezgiOrthography`) | **Yes** | `U+04C0` (`Ӏ`) | Context-aware (`[КкПпТтЦцЧч]` only) | No | Yes (when used in `content/schema.ts` transform) |
| `lib/lezgi-utils.ts` (`normalizeLezgiInputForComparison`) | **Yes** | **`U+04CF` (`ӏ`)** | **Global (BUG-04)** | No | No |
| SQL `0005` (`public.normalize_lezgi_answer`) | **NO** | **`U+04CF` (`ӏ`)** | **Global (BUG-04)** | No | No |
| `features/dictionary/components/dictionary-explorer.tsx:88` | **NO** | **`U+04CF` (`ӏ`)** | None | No | No |

---

## 3. Capitalization, Mixed-Script, Minimal Pairs & Collision Findings

### A. Capitalization Consistency
- Tested `lowercase`, `UPPERCASE`, and `Title Case` across real dictionary lemmas and sentences (`кӀвал`, `йиф`, `чӀехи`, `Вун заз кӀанзава`, `привет`, `тёмная ночь`): **`6 / 6` consistent** in `runDatabaseMlTranslation` (zero case-induced translation divergence on NFC inputs).

### B. Mixed Cyrillic / Latin Lookalikes
- `к1вал`, `кIвал`, `кlвал`: properly detected as palochka substitutions by `inspectAndNormalizeLezgiText` and matched in `searchDictionaryUnified` (`3` hits each).
- `сaлам` (Latin `a` `U+0061` inside Cyrillic `салам`): properly flagged as `mixedScriptIssues` (`1` issue) by `inspectAndNormalizeLezgiText`, returns `0` dictionary hits (does not silently conflate Latin `a` with Cyrillic `а`).

### C. Minimal Pairs (`105` Found, `0` Collisions)
- Programmatic scan across all published single-word non-numeral Lezgi lemmas found **`105` genuine 1-character minimal pairs**, including modifier-letter contrast **`вах` (`U+0432 U+0430 U+0445`, "сестра") vs `вахъ` (`U+0432 U+0430 U+0445 U+044A`, "у тебя")**.
- **Collisions among distinct minimal pairs:** **`0 / 105`** across all normalizers. No distinct Lezgi words are erroneously merged by normalization.

### D. Dictionary Collisions After Normalization
1. **Lezgi-side collisions (`1` total):**
   - Normalized key `рахун` (`U+0440 U+0430 U+0445 U+0443 U+043D`): `raxun` (`published`) vs `v-rahun` (`archived` in P3.1) in `content/dictionary/04-language-politeness.json`. **Classification:** Resolved duplicate (`v-rahun` already archived).
2. **Russian-side lookup collisions (`3` total — Linguistic Disambiguation, NOT Technical Bugs):**
   - `гость`: `muhman` (`мугьман`) vs `qunagh` (`къунагъ`) — `01-greetings-people.json`, `05-hospitality-farewell.json`.
   - `женщина`: `dishegli` (`дишегьли`) vs `pab` (`паб`) — `01-greetings-people.json`.
   - `бабушка`: `bade` (`баде`) vs `chexi-dide` (`чӀехи диде`) — `01-greetings-people.json`, `05-hospitality-farewell.json`.
   - **Classification:** Distinct Lezgi synonyms requiring native-speaker nuance notes (NOT to be merged).

---

## 4. Linguistic Questions Requiring Native-Speaker Review
- Exact semantic/register distinction between `мугьман` vs `къунагъ`, `дишегьли` vs `паб`, and `баде` vs `чӀехи диде`.
- Whether `ё` vs `е` ever marks a meaningful distinction in Russian loanwords inside Lezgi text or Russian glosses.
- Whether non-Kyurin dialect spellings ever use palochka after consonants outside `[КкПпТтЦцЧч]`.

---

## 5. Recommended Implementation Changes for P3.3
1. **Fix BUG-01 & BUG-02 (`features/ai/ml-text.ts`):** Add `.normalize('NFC')` at the top of `normalizeMlText()` and restrict `I`/`l`/`1` palochka replacement strictly to Cyrillic ejective contexts `([КкПпТтЦцЧч])[1Iil|Іі\u04CF]` so English/Azerbaijani text is never corrupted.
2. **Fix BUG-03 & BUG-04 (Unify Palochka Normalization):** Standardize all TypeScript search/comparison helpers (`lib/lezgi-utils.ts`, `dictionary-explorer.tsx`, `lesson-runner.tsx`, `learning/queries.ts`) to use a single shared `toCanonicalLezgiSearchForm()` returning NFC + canonical `U+04C0` (`Ӏ`) with context-aware palochka replacement only.
3. **Fix BUG-05 (`dictionary-explorer.tsx`):** Use the shared search normalizer in client-side dictionary filtering so frontend and `/api/v1/dictionary/search` behave identically on `к1вал` and NFD macOS input.
4. **Fix BUG-06 (`content/schema.ts`):** Separate raw stored validation (warn/reject non-NFC or non-canonical palochka in CI lint) from silent mutation during runtime loading.
