# P3.0 — Lezgi NLP Quality & Linguistic Validation: Baseline Technical Audit

**Repository:** `Snowstormme/lezgi-learn`  
**Audit Branch:** `feat/p3-lezgi-nlp-quality-audit` (branched from `main` at `f38dcc9`)  
**Scope:** Read-only code, dataset, morphology, evaluation, and error analysis audit. No model was retrained and no linguistic data was altered or fabricated.

---

## 1. Translation Engine Architecture (Source-Code Audit)

Verified directly against `features/ai/ml-engine.ts` (`1,078` LOC), `features/ai/ml-text.ts`, `features/ai/orchestrator.ts`, and `content/ml/lezgi-mt-model.json`.

### Execution Pipeline (`runDatabaseMlTranslation(queryText, direction)`)
1. **Normalization & Tokenization (`ml-text.ts`):** Lowercases text, normalizes `ё → е` and palochka lookalikes (`1`, `I`, `l`, `|`, `І` → `Ӏ` / `ӏ`), strips punctuation for lookup. **No Russian or Lezgi lemmatizer is invoked.**
2. **Whole-Query Neural Dual-Encoder Retrieval (`ml-engine.ts:490–521`):**
   - Encodes query into a **56-dimensional Int8-quantized** TF-IDF subword embedding (`encodeQuery`).
   - Scores all `2,042` indexed corpus entries using `0.62 * crossSim + 0.38 * selfSim` to populate `nearestExamples` (top 3).
3. **Fast-Path Exact Resolution (`ml-engine.ts:524–628`):**
   - **Numerals (`1..1000`):** Deterministic vigesimal lookup (`lookupNumeralByQuery`, confidence `99`, `verified_exact_corpus`).
   - **Exact Phrase Map (`phraseMap`):** Normalized match up to 4 words (`confidence: 98`).
   - **Fuzzy Retrieval Threshold:** If top corpus neighbor has `combined >= 0.91` and `|len(q) - len(best)| <= 1`, returns that corpus target directly (`compositional_heuristic`).
4. **Multi-Clause Splitting (`ml-engine.ts:632–674`):**
   - Only triggers when `tokens.length >= 6` AND input contains `;` or `.` before the end. **Comma-separated clauses (`,`) are NOT split**, causing cross-clause verb scrambling.
5. **Compositional Statistical + Neural Subword Decoding (`ml-engine.ts:676–933`):**
   - Greedy contiguous phrase matching (`3-gram`, then `2-gram`).
   - Drops Russian "light prepositions" (`isLightRussianPreposition`) in `RU → LEZ` without generating the corresponding Lezgi spatial case suffix (e.g., `"от дома"` drops `"от"` and mis-maps `"дома"` to inessive `"кӀвале"`).
   - Candidate generation per token: exact dictionary (`emProb=0.98`) + **IBM Model 1 EM lexical table** (`1,542` RU keys, `720` LEZ keys) + **56-dim neural subword stem fallback** (gated by 3-char prefix overlap and `sim >= 0.62`).
   - **Unknown-word handling:** Tokens with no candidate `>= 0.62` are emitted literally in brackets (`[token]`) and appended to `unknownTokens`.
   - **Beam Search (`BEAM_WIDTH = 12`):** Scores candidate sequences using a target-side Bigram LM (`scoreSequenceWithLmAndPos`).
6. **Hardcoded Post-Decoding Grammar Rules (`ml-engine.ts:935–1036`):**
   - **`RU → LEZ`:** Rewrites 7 Russian subject pronouns (`я..они`) to ergative (`за..абуру`) or dative (`заз..абуруз`) if the output contains a verb from hardcoded sets `LEZ_ERGATIVE_VERBS` (`24` forms) or `LEZ_DATIVE_VERBS` (`9` forms); moves any verb in `LEZ_SOV_CLAUSE_VERBS` (`44` forms) to clause-final position; appends `-ни` for yes/no `?` questions.
   - **`LEZ → RU`:** Only fires when `segments[0]` is a known pronoun (`LEZ_PRONOUN_PERSON`) AND `segments[last]` is in hardcoded `LEZ_VERB_TO_RU_CONJUGATION` (`26` verb forms). **Does NOT generate Russian adjective gender/number agreement, Russian noun cases, past/future verb conjugations, or OSV handling.**
7. **Direction Support (`features/ai/orchestrator.ts`):**
   - Only `ru ↔ lez` is implemented. `az ↔ lez` and `en ↔ lez` return `supported: false` (`HTTP 422 UNSUPPORTED_DIRECTION`).

### Key Architectural Findings
- **Context awareness:** **None** beyond a local Bigram LM and 1-clause pronoun-verb check. No cross-sentence context, no disambiguation of polysemous words beyond static EM frequency, and no semantic sense tracking.
- **Grammatical structure preservation:** Works only on short, present-tense, single-clause A1–A2 templates matching the hardcoded 44-verb set. Breaks on past tense, future tense, comma-separated clauses, OSV word order, and Russian inflectional morphology.

---

## 2. Dataset & Provenance Audit (Exact Measured Counts)

Measured programmatically across `content/dictionary/*.json`, `content/phrasebook/core-phrases.json`, `content/courses/ru-lez/**`, `content/ml/lezgi-mt-model.json`, `content/ml/benchmarks/independent-test-set.json`, and `content/linguistic-review/lezgi-validation-dataset.json`.

### A. Dictionary & Course Content
| Metric | Exact Count | % / Notes |
|---|---|---|
| Total dictionary entries (`content/dictionary/*.json`) | **1,737** | `1,732` published, `2` draft, `2` pending_review, `1` archived |
| Unique Lezgi lemmas (`lemma_lez`, lowercased) | **1,736** | `1` duplicate lemma (`рахун` × 2) |
| Unique Russian glosses (`translation_ru`, lowercased) | **1,734** | `3` duplicate RU glosses (`гость`, `женщина`, `бабушка` × 2) |
| **Numerals** (`part_of_speech = "numeral"`) | **1,002** | **57.7%** of entire dictionary (`1..1000` vigesimal list) |
| **Multi-word phrases** (`part_of_speech = "phrase"`) | **372** | **21.4%** (mostly compositional adj+noun/animal pairs) |
| **Core open-class lemmas** (non-numeral, non-phrase) | **363** | **20.9%** (`160` noun, `52` animal, `50` adj, `37` pronoun, `29` verb, `21` adverb, `14` particle) |
| Dictionary usage examples (`word_examples`) | **314** | `310` unique Lezgi sentences, `310` unique Russian sentences |
| Phrasebook (`core-phrases.json`) | **40** | `100%` RU ↔ LEZ |
| Course structure | **11 units / 88 lessons / 528 exercises** | `100%` RU → LEZ |
| Missing Azerbaijani (`translation_az`) | **1,737 / 1,737** | **100% missing** |
| Missing English (`translation_en`) | **1,737 / 1,737** | **100% missing** |
| Missing Russian transcription (`transcription_ru`) | **119 / 1,737** | **6.85% missing** |
| Missing audio (`audio_path`) | **1,737 / 1,737** | **100% missing** |
| Entries with explicit source/provenance metadata (`source_id`) | **0 / 1,737** | **0.0%** |
| Entries with dialect metadata (`dialect_id`) | **0 / 1,737** | **0.0%** |
| Orthography issues (palochka `1`/`I`/`l` or mixed Latin/Cyrillic) | **0** | Clean canonical `Ӏ` (U+04C0) across all `1,737` words, `314` examples, `40` phrases |

### B. ML Model Training Index (`content/ml/lezgi-mt-model.json`)
- **Total indexed pairs:** `2,042` (`1,981` unique RU strings, `1,430` unique LEZ strings; `612` Russian-side variants map to shared Lezgi targets).
- **Source breakdown:** `1,528` dictionary (`74.8%`), `299` usage examples (`14.6%`), `198` lesson exercises (`9.7%`), `17` phrasebook (`0.8%`).
- **Natural vs. synthetic:** Almost the entire training corpus consists of single dictionary lemmas, generated numerals `1..1000`, and short pedagogical/compositional A1 sentences. **There is no natural multi-domain parallel text corpus** (news, literature, Wikipedia, dialogues, or transcribed speech).

### C. Provenance & Native-Speaker Verification Status
- **Reliable structured provenance (per-entry source + license):** **`0%`** of dictionary entries and model pairs carry per-entry source/license/reviewer IDs in JSON (the `sources`/`licenses`/`reviews` tables were only added in migration `0005` and are not yet populated).
- **Verified by native speakers (with reviewer attribution):** **`0%`** (`0 / 19` in `content/linguistic-review/lezgi-validation-dataset.json`; `independent-test-set.json` is explicitly flagged `nativeVerificationStatus: "pending_native_review"`).

---

## 3. Morphology & Grammar Engine Audit (`features/nlp/morphology-engine.ts`)

| Category | Current Coverage | Classification |
|---|---|---|
| **Pronouns** (`PRONOUN_PARADIGM`) | 6 persons (`зун`, `вун`, `ам`, `чун`, `куьн`, `абур`) × 5 core cases (absolutive, ergative, dative, genitive, postessive) | **Supported by reliable references** (Haspelmath 1993; Talibov & Gadzhiev) + corpus; pending formal native sign-off |
| **Verb Paradigms** (`ATTESTED_VERB_FORMS`) | Explicit table of present imperfective (`-зава`/`-зва`), negative (`-ч`), interrogative (`-ни`), select aorist (`-на`) and future (`-да`) forms for core course verbs | **Supported by corpus** (literary Kyurin); narrow lexical coverage (~29 verbs) |
| **Case & Agreement Diagnostics** | Ergative subject (`ERGATIVE_SUBJECT_REQUIRED`), dative experiencer (`DATIVE_SUBJECT_REQUIRED`), absolutive intransitive (`ABSOLUTIVE_SUBJECT_REQUIRED`), numeral singular agreement | **Supported by references** for single-clause pronoun subjects; **does not check noun-phrase subjects** |
| **Word Order & Multi-Clause** | Preserves valid OSV (`Вун заз кӀанзава`, `Ам за кӀелзава`), splits on `,`/`;`/`.`, preserves punctuation | **Fixed in P1** — no longer corrupts valid OSV or multi-clause sentences in `analyzeLezgiSentence` |
| **Noun Suffix Stripping** | Strips `-ди`, `-диз`, `-дин`, `-да`, `-дай`, `-е`, `-ар`/`-яр`/`-ер`, etc. against dictionary stems | **Heuristic assumption (`heuristic_unverified`)** — over-generalizes irregular oblique stems (e.g. `кӀвал` → `кӀвалди` vs literary `кӀвали`) |
| **Unicode & Palochka** (`lib/lezgi-orthography.ts`) | Canonicalizes `Ӏ` (U+04C0), catches multiple substitutions per token (`к1ич1` → `кӀичӀ`) and Latin/Cyrillic homoglyphs | **Supported by standard literary orthography** |
| **Dialect Variation** | Quba, Samur/Akhty, and other dialects | **Unknown / Unmodeled** — returned as `unknown_token` without silent rewriting |

**Important Distortion Warning:** While `analyzeLezgiSentence` was hardened in P1 to stop corrupting valid OSV sentences, **`runDatabaseMlTranslation` (`ml-engine.ts`) still corrupts valid OSV and comma-separated multi-clause sentences during `LEZ → RU` translation** (see Section 5).

---

## 4. Translation Evaluation Audit (`features/ai/ml-metrics.ts`, `scripts/evaluate-ml-model.ts`)

### Metric Capabilities & Limitations
- **BLEU-4** (case/punctuation-preserving, exponential zero-count smoothing): Measures 1–4 gram surface overlap. Cannot verify semantic equivalence, Lezgi case correctness, or acceptable synonyms (`филин` vs `сова`). Unreliable on small `n = 20–40` sets.
- **chrF++** (`whitespace=True`, equivalent to `sacrebleu -m chrf --chrf-word-order 2 --chrf-whitespace`): Better suited to morphologically rich Lezgi than BLEU, but still penalizes valid synonyms and cannot detect subtle ergative/dative case errors if only 1–2 chars differ.
- **Exact Match & Token F1:** Useful for regression tracking on deterministic templates; overly harsh on valid morphological paraphrases.
- **OOV Rate:** Measures vocabulary blindness (`[token]` brackets) accurately, but `0%` OOV does NOT imply correct grammar.
- **Retrieval Recall@1 / Recall@3:** Document-grouped Train (`1,844`) / Dev (`92`, gallery `1,936`) / Test (`93`, gallery `1,937`) with bidirectional exact + near-duplicate leakage audit (`0` leaks). Measures dual-encoder embedding quality, **NOT generative translation quality**.

### 6-Direction Evaluation Matrix (Measured via `npm run ml:eval`)

| Direction | Dataset & Size | BLEU-4 | chrF++ | Exact Match | Token F1 | OOV Rate | Status |
|---|---|---|---|---|---|---|---|
| **Russian → Lezgi** | `independent-test-set.json` (`n = 40`, synthetic compositional, `pending_native_review`) | `92.65` | `97.78` | `95.0%` | `97.8%` | `0.7%` | **Evaluated (synthetic smoke set only — NOT open-domain proof)** |
| **Lezgi → Russian** | `independent-test-set.json` (`n = 20`, synthetic compositional, `pending_native_review`) | `23.87` | `60.36` | `0.0%` | `48.3%` | `0.0%` | **Evaluated (weak — fails RU morphology & agreement)** |
| **Azerbaijani → Lezgi** | `n = 0` | — | — | — | — | — | **NOT EVALUATED** (unsupported) |
| **Lezgi → Azerbaijani** | `n = 0` | — | — | — | — | — | **NOT EVALUATED** (unsupported) |
| **English → Lezgi** | `n = 0` | — | — | — | — | — | **NOT EVALUATED** (unsupported) |
| **Lezgi → English** | `n = 0` | — | — | — | — | — | **NOT EVALUATED** (unsupported) |

*Held-out retrieval (56-dim dual-encoder, zero leakage):* Dev (`n = 92`): `Recall@1 = 83.7%`, `Recall@3 = 88.0%`; Test (`n = 93`): `Recall@1 = 78.5%`, `Recall@3 = 86.0%`.

---

## 5. Error Analysis (Real Examples from Benchmark & Stress Probes)

All examples below were executed directly through `runDatabaseMlTranslation` (no unverified Lezgi corrections invented):

| Error Class | Direction | Real Input | Actual Output | Why It Is Wrong / Uncertain |
|---|---|---|---|---|
| **Morphological (RU Agreement)** | `LEZ → RU` | `гъвечӀи уьрдег` | `Маленький утка` | Emits masculine adjective `"Маленький"` with feminine noun `"утка"` (ungrammatical Russian; accounts for most of the 14/20 `LEZ → RU` misses). |
| **Morphological (RU Number/Gender)** | `LEZ → RU` | `цӀийи гафар` | `Новый слова` | Singular masculine `"Новый"` with plural `"слова"`. |
| **Morphological (RU Inflection OOV)** | `RU → LEZ` | `я не вижу тёмную ночь` | `Заз [темную] йиф аквазвач` | Feminine accusative `"тёмную"` is OOV because there is no Russian lemmatizer and only citation form `"тёмный"` is indexed. |
| **Word-Order / OSV Inversion** | `LEZ → RU` | `Вун заз кӀанзава` | `Ты хочешь я` | Catastrophic semantic inversion: `ml-engine.ts:1003` assumes `segments[0]` (`вун`) is the subject instead of recognizing dative experiencer `заз`. |
| **Multi-Clause Scrambling** | `LEZ → RU` | `Зун кӀвале ава, за фу незва.` | `Я ем дома есть я хлеб.` | Comma is not split by `ml-engine.ts:632`; clause-2 verb `незва` is yanked into clause-1 position 2. |
| **Semantic / Homonym Error** | `RU → LEZ` | `Я хочу есть хлеб, но у меня нет воды` | `Заз ава фу [но] захъ авач яд кӀанзава` | Homonym `"есть"` ("to eat") mistranslated as existential `"ава"` ("there is"); `"но"` is OOV; `"кӀанзава"` moved across both clauses. |
| **Semantic / Lexical Choice** | `RU → LEZ` | `холодные дни` | `Къайи йикъар` (ref: `Мекьи йикъар`) | Confuses tactile cold (`къайи`) with weather/ambient cold (`мекьи`) — requires native-speaker verification of contextual usage. |
| **Tense/Aspect Loss** | `LEZ → RU` | `За ктаб кӀелна.` | `Я книгу читать.` | Aorist `кӀелна` is absent from `LEZ_VERB_TO_RU_CONJUGATION`, falling back to infinitive `"читать"` and un-reordered SOV. |
| **Unknown Vocabulary (OOV)** | `RU → LEZ` | `Она дала мне ключ от дома` | `Ам [дала] заз [ключ] кӀвале` | Past-tense verb `"дала"` and common noun `"ключ"` are OOV; subject `"Ам"` stays absolutive instead of ergative; `"от дома"` drops `"от"` and becomes inessive `"кӀвале"`. |
| **Dialect-Related** | `LEZ → RU` | Non-Kyurin regional forms | `[token]` (`unknown_token`) | Quba/Samur/Akhty variants are unmodeled and cannot be translated or analyzed. |
| **Orthographic** | Both | `к1ич1` | Normalized to `кӀичӀ` | Palochka normalization works cleanly; residual risk is only in unvalidated user-contributed text outside literary orthography. |
