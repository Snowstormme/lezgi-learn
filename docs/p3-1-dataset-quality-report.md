# P3.1 — Dataset Quality & Translation Baseline Repair Report

**Branch:** `feat/p3-lezgi-dataset-quality` (branched from `main` at `f38dcc9`)  
**Scope:** Backward-compatible provenance schema, duplicate & transcription audit, 100-entry native-speaker review dataset, and 3 structural repairs in `features/ai/ml-engine.ts`. No neural model was trained, no database migration was changed, and no linguistic data or native reviews were fabricated.

---

## 1. Schema Changes (`content/schema.ts`)
- Added controlled enums:
  - `linguisticValidationStatusSchema`: `'unknown' | 'heuristic_unverified' | 'supported_by_corpus' | 'pending_native_review' | 'verified_by_native_speaker'`
  - `dialectIdSchema`: `'unknown' | 'kyurin_literary' | 'samur_akhty' | 'quba' | 'other'`
- Added optional, nullable provenance fields (`sourceId`, `sourceReference`, `license`, `dialectId`, `validationStatus`, `reviewerReference`, `validationNotes`) to `wordSeedSchema`, `wordExampleSeedSchema`, and `verifiedPhraseSeedSchema`, plus optional `translation_en` on `wordSeedSchema`.
- Enforced a schema-level `.refine()` guard rejecting `validationStatus: 'verified_by_native_speaker'` unless a non-empty `reviewerReference` is provided.
- **Backward compatibility:** Existing JSON files with zero provenance fields continue to load unchanged; unknown provenance remains explicitly unset/unknown (never inferred).

## 2. Dataset Changes & Duplicate Resolution
- **Total dataset entries modified:** **`1`** (`content/dictionary/04-language-politeness.json` → slug `v-rahun`).
- **Duplicate Lezgi lemma (`рахун` — `1` resolved):**
  - `raxun` (`рахун`, `"говорить / разговаривать"`, `transcription_ru: "раху́н"`, `1` usage example, `3` exercise references) is the canonical published entry.
  - `v-rahun` (`рахун`, `"говорить"`, `0` exercise references, `0` examples) was confirmed as a genuine duplicate. It was **archived** (`status: "archived"`, `verified: false`) rather than deleted, preserving slug history while removing it from published/ML indexing.
- **Duplicate Russian glosses (`гость`, `женщина`, `бабушка` — `0` deleted, `3` verified as distinct Lezgi synonyms):**
  - `мугьман` (`muhman`) vs `къунагъ` (`qunagh`) — distinct Lezgi synonyms for `"гость"`.
  - `дишегьли` (`dishegli`) vs `паб` (`pab`) — distinct Lezgi words (`woman` vs `woman/wife`).
  - `баде` (`bade`) vs `чӀехи диде` (`chexi-dide`) — distinct noun vs compound phrase for `"бабушка"`.
  - All 6 entries were preserved as `published` and added to the native-speaker review dataset for semantic nuance confirmation.

## 3. Transcription Coverage Audit
- **Before P3.1:** `119 / 1,737` dictionary entries missing `transcription_ru`.
- **Recovered from existing verified entry:** **`1`** (`v-rahun` ← `"раху́н"` copied verbatim from canonical `raxun`).
- **Still missing (explicitly unverified):** **`118`** (`100` nouns, `9` verbs, `9` phrases). Per strict policy, **0** phonetic transcriptions were invented.

## 4. Native-Speaker Review Dataset Growth
- Expanded `content/linguistic-review/lezgi-validation-dataset.json` from **`19` → `100`** prioritized entries (`schemaVersion: 1.2.0`), strictly drawn from real dictionary lemmas, verbs, pronouns, particles/postpositions, ambiguous synonym pairs, phrasebook entries, and usage examples.
- Every entry includes `id`, `category`, `sourceExample`, `translationRu`, `context`, `dialect`, `sourceRef`, `reviewerQuestions`, `validationStatus`, and `reviewerDecision: "pending"`.
- **Actual native-speaker reviewed count:** **`0 / 100`** (`98` `supported_by_corpus`, `1` `heuristic_unverified`, `1` `unknown`).

## 5. Translation-Engine Repairs (`features/ai/ml-engine.ts`)
1. **Comma-separated clause splitting:** Extended multi-clause splitting to `,`, `;`, and `.` when each clause has `>= 2` tokens, preserving exact punctuation and preventing cross-clause verb scrambling (e.g. `"Зун кӀвале ава, за фу незва."` → `"Я дома есть, я ем хлеб."` instead of `"Я ем дома есть я хлеб."`).
2. **Case-aware `LEZ → RU` OSV handling:** Replaced the blind `segments[0]` subject assumption with grammatical case checking (`LEZ_PRONOUN_CASE` against verb-governed `absolutive`/`ergative`/`dative`). Now decodes `"Вун заз кӀанзава"` → `"Я хочу тебя"` (was `"Ты хочешь я"`) and `"Ам за кӀелзава"` → `"Я читаю его"` (was `"Он читает я"`), while leaving unresolved structures conservatively un-inverted.
3. **Conservative Russian inflectional lookup (`lookupConservativeRussianLemma`):** Runs **only** as an OOV fallback (when neither exact `phraseMap` nor IBM Model 1 EM has a match), requires stem length `>= 3` (adjectives) / `>= 4` (nouns), accepts **only** a single unambiguous citation lemma existing verbatim in `phraseMap`, never alters original input, and keeps true OOV tokens (`[квантовый] [компьютер]`) honestly marked.

## 6. Before / After ML Evaluation (`npm run ml:eval`)

`content/ml/benchmarks/independent-test-set.json` was left **completely untouched**.

| Metric | Before P3.1 | After P3.1 | Note |
|---|---|---|---|
| **RU → LEZ (`n=40`, synthetic compositional)** | BLEU-4 `92.65`, chrF++ `97.78`, Exact `95.0%`, TokF1 `97.8%`, OOV `0.7%` | BLEU-4 `92.65`, chrF++ `97.78`, Exact `95.0%`, TokF1 `97.8%`, OOV `0.7%` | Zero regression on synthetic smoke set |
| **LEZ → RU (`n=20`, synthetic compositional)** | BLEU-4 `23.87`, chrF++ `60.36`, Exact `0.0%`, TokF1 `48.3%`, OOV `0.0%` | BLEU-4 `23.87`, chrF++ `60.36`, Exact `0.0%`, TokF1 `48.3%`, OOV `0.0%` | Russian adj/noun gender agreement still unimplemented (tracked for P3.2+) |
| **Held-out Retrieval Dev (`n=92`, gallery `1936`)** | Recall@1 `83.7%`, Recall@3 `88.0%`, leaks `0` | Recall@1 `83.7%`, Recall@3 `88.0%`, leaks `0` | Unchanged (model not retrained) |
| **Held-out Retrieval Test (`n=93`, gallery `1937`)** | Recall@1 `78.5%`, Recall@3 `86.0%`, leaks `0` | Recall@1 `78.5%`, Recall@3 `86.0%`, leaks `0` | Unchanged (model not retrained) |
| **Targeted Stress Probes (Real-world structures)** | OSV inverted (`Ты хочешь я`), comma clause scrambled (`Я ем дома есть я хлеб.`), inflected `большую книгу` OOV | OSV fixed (`Я хочу тебя`, `Я читаю его`), comma clause preserved (`Я дома есть, я ем хлеб.`), `большую книгу` → `ЧӀехи ктаб` | Verified by regression tests in `tests/p3-1-dataset-and-baseline.test.ts` |

*Note:* Synthetic compositional metrics (`n=40`/`n=20`) do not establish open-domain translation quality.

## 7. Remaining Linguistic Uncertainty & Blockers
- `0 / 100` entries in `lezgi-validation-dataset.json` have been reviewed by native Lezgi speakers.
- `118` dictionary entries still lack verified `transcription_ru`.
- `100%` of dictionary entries still lack Azerbaijani (`translation_az`), English (`translation_en`), audio (`audio_path`), and per-entry source/license provenance.
- `LEZ → RU` still lacks Russian adjective/noun gender & number agreement and past/future verb conjugation.
