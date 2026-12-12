# P3 — Lezgi Translation Quality & NLP Development Roadmap

**Baseline:** `docs/p3-nlp-baseline-audit.md` (`feat/p3-lezgi-nlp-quality-audit`)  
**Principle:** Never trade linguistic accuracy for inflated synthetic metrics. Every milestone below has explicit, auditable acceptance criteria.

---

## 1. Strategic Architecture: Two-Stage Hybrid → Neural Path

The current 56-dim dual-encoder + IBM Model 1 + 44-verb rule engine (`lezgi-mt-db-1.0`) is an A1/A2 pedagogical baseline — it cannot scale to open-domain translation. Rather than training a foundation model from scratch (infeasible with `<2,100` pairs), Lezgi Learn should follow a **two-stage architecture**:

1. **Stage A (Immediate, Zero GPU — P3.1–P3.2): Fix Compositional & Morphological Foundations + Build Real Data.**
   - Eliminate catastrophic bugs in the current baseline (comma clause splitting, OSV role-aware `LEZ → RU` decoding, Russian lemmatization for inflected adjectives/nouns/verbs, honest OOV & uncertainty reporting).
   - Build a **provenance-tracked, native-reviewed multilingual corpus** (RU/LEZ/AZ/EN) and a real multi-domain benchmark (`n >= 500` per direction).
2. **Stage B (Neural NMT — P3.3–P3.5): Fine-Tune an Open Multilingual Pretrained Model.**
   - **Candidate Models & License Check (Mandatory Before Training):**
     - **NLLB-200-distilled-600M / 1.3B** (`facebook/nllb-200-distilled-600M`): Strong low-resource multilingual encoder-decoder; **WARNING — licensed under `CC-BY-NC-4.0` (non-commercial only)**. Acceptable for research/non-commercial open education, **incompatible** if commercial API monetization is planned.
     - **mBART-50 / M2M-100 (`MIT`) or Gemma / Qwen2.5 (`Apache-2.0` / permissive)**: Commercial-friendly alternatives; require tokenizer fertility testing on Cyrillic + Lezgi `Ӏ` (U+04C0) digraphs (`кӀ`, `пӀ`, `тӀ`, `цӀ`, `чӀ`, `гъ`, `къ`, `хъ`, `уь`).
   - **Hybrid Production Architecture (Target):**
     - **Tier 1 (Verified Exact / Glossary / Numerals):** Deterministic lookup from verified PostgreSQL/JSON corpus (`verified_by_native_speaker`).
     - **Tier 2 (Neural Translation Model):** Fine-tuned multilingual NMT model (with LoRA/full fine-tune) served via dedicated inference endpoint, grounded by verified glossary constraints.
     - **Tier 3 (Morphology & Orthography Verifier):** Independent `morphology-engine.ts` + `lezgi-orthography.ts` post-check that flags palochka errors, ergative/dative mismatches, and unverified outputs before returning to the learner or AI Tutor.

---

## 2. Prioritized Roadmap (P3.1 → P3.5)

### P3.1 — Linguistic Data Integrity, Provenance & Baseline Structural Fixes (Next Phase)
- **Dataset & Provenance:**
  - Add per-entry `sourceRef`, `license`, `dialect`, and `validationStatus` schema support to `content/schema.ts` (backward-compatible optional fields) and backfill provenance on existing dictionary/example/phrasebook records.
  - Resolve the `1` duplicate Lezgi lemma (`рахун`), `3` duplicate RU glosses (`гость`, `женщина`, `бабушка`), and `119` missing `transcription_ru` fields.
  - Expand `content/linguistic-review/lezgi-validation-dataset.json` from `19` to `100` prioritized linguistic items (irregular noun oblique stems, top 50 verbs across present/aorist/future/negation, OSV, and spatial cases) for native-speaker review.
- **Baseline Engine Structural Fixes (No Fake Data):**
  - Split comma-separated clauses cleanly in `ml-engine.ts` so clause-2 verbs never scramble clause-1.
  - Fix OSV subject/object identification in `LEZ → RU` (check grammatical case — ergative/dative agent vs absolutive patient — instead of assuming `segments[0]` is always the subject).
  - Add lightweight Russian stem/lemma fallback (e.g. adjective gender/case endings `-ую/-ые/-ая/-ое` → `-ый`) so inflected Russian queries (`тёмную ночь`) match verified dictionary lemmas without OOV.
- **Acceptance Criteria:**
  - Zero regression on existing `102+` unit tests; new regression tests for OSV (`Вун заз кӀанзава`), comma-separated multi-clause (`Зун кӀвале ава, за фу незва.`), and inflected Russian adjectives.
  - `100%` of dictionary entries carry explicit `validationStatus` (none falsely labeled `verified_by_native_speaker`).

### P3.2 — Native-Speaker Validation Program & Real Benchmark Creation
- **Native-Speaker Workflow:**
  - Recruit 2–3 native Lezgi speakers (ideally Kyurin literary + Samur/Quba dialect awareness) using `docs/linguistic-review-workflow.md` and the `reviews` table from migration `0005`.
  - Establish double-review agreement (inter-annotator agreement) for benchmark items.
- **Independent Multi-Domain Benchmark (`v2`):**
  - Replace the 40+20 synthetic smoke set with **naturally occurring, native-reviewed sentences** across 5 domains: everyday conversation, family/daily life, news/informational, literary/folklore, and morphological stress tests.
  - Target minimum size: **`n >= 250` per direction** (`RU → LEZ`, `LEZ → RU`) for v2, scaling to `n >= 500` before neural model release.
  - Strict document/source-level deduplication and zero-leakage CI gate.

### P3.3 — Corpus Scaling & Multilingual Alignment (RU / LEZ / AZ / EN)
- **Open-Licensed Parallel Corpus Collection (Minimum Viable Neural Scale):**
  - Target **15,000–30,000+ clean, license-verified RU ↔ LEZ parallel sentences** (literary texts in public domain, open-licensed dictionaries/grammars, community-contributed & native-reviewed sentences, carefully filtered Lezgi Wikipedia / Tatoeba / open parallel resources with verified licenses).
  - Begin structured **Azerbaijani (`translation_az`)** and **English (`translation_en`)** lexicon + parallel sentence seeding (prioritizing the `363` core open-class lemmas and `40` core phrases first, then scaling via verified translators).
- **Acceptance Criteria:**
  - Every corpus batch stored with `source`, `license`, `dialect`, `script`, and `validationStatus`.
  - Zero unverified synthetic/LLM back-translations mixed into `verified` splits without explicit `synthetic_unverified` tagging.

### P3.4 — Tokenizer Audit & First Neural Translation Fine-Tune (GPU Required)
- **Pre-Training Gate (MUST pass before spending GPU compute):**
  1. Native-reviewed benchmark `v2` (`n >= 250` per direction) locked and versioned.
  2. `>= 10,000` license-verified, deduplicated RU ↔ LEZ parallel sentences (split by document into Train/Dev/Test with `0` leakage).
  3. Tokenizer fertility & `Ӏ` (U+04C0) round-trip test completed on candidate pretrained models (`NLLB-200`, `M2M-100`, `Qwen2.5`).
  4. Commercial vs non-commercial license decision approved by project owner.
- **Experimentation & Comparison:**
  - Fine-tune first neural baseline; evaluate on `v2` benchmark alongside `lezgi-mt-db-1.0` using BLEU-4, chrF++, OOV, and **blind human adequacy/fluency scoring (1–5 scale)** by native speakers.
  - Register model card, dataset hash, and eval metrics in `content/ml/registry.json`.

### P3.5 — Morphology Generator, Grounded AI Tutor & Speech Preparation
- Upgrade `morphology-engine.ts` with a verified oblique-stem noun declension lexicon (replacing heuristic suffix stripping for attested nouns) and full tense/aspect verb paradigm tables.
- Constrain AI Tutor (`tutor-llm.ts`) to cite verified dictionary/grammar IDs and surface explicit uncertainty when a form is `heuristic_unverified` or `unknown`.
- Prepare audio asset pipeline (`audio_assets` table from migration `0005`) for native-speaker recordings of the `363` core lemmas and `40` core phrases as the foundation for future ASR/TTS.
