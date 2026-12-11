# Lezgi Learn — ML / NLP Architecture, Model Card & NMT Research

## 1. Current Production Baseline (`lezgi-mt-db-1.0`)

| Property | Value |
| --- | --- |
| **Model ID** | `lezgi-mt-db-1.0` |
| **Architecture** | 56-dim Subword Dual-Encoder (Int8 quantized, Symmetric InfoNCE) + IBM Model 1 EM + Target Bigram LM + Verified SOV/SVO Case Governance |
| **Supported Directions** | `ru → lez`, `lez → ru` |
| **Unsupported Directions** | `az ↔ lez`, `en ↔ lez` (explicitly blocked until verified corpora exist; never faked) |
| **Artifact** | `content/ml/lezgi-mt-model.json` (~1.48 MB, runs locally & on Cloudflare Workers with zero external API cost) |
| **Training Corpus** | 1,732 published course dictionary items + 314 examples + 40 core phrasebook pairs + 88 lessons (`2,404` unique pairs) |

### Evaluation Methodology & Leakage Fix (P0)

Previously, `scripts/train-ml-model.ts` reported `top1Accuracy = 94.7%` evaluated directly on `indexedCorpus` (the exact training corpus — **in-sample memorization**).

`npm run ml:eval` (`scripts/evaluate-ml-model.ts`) now enforces strict **zero-leakage evaluation**:

1. **Document-Grouped Held-Out Retrieval Split (56-dim, Full Gallery)**:
   - **Train (`n = 1,844`)**: dictionary + examples + phrasebook.
   - **Dev (`n = 92`) & Test (`n = 93`)**: unseen multi-word lesson sentences strictly disjoint on exact AND bidirectional RU/LEZ near-duplicates (`Jaccard < 0.85`, `nearDuplicateCount = 0`), retrieved against the **full gallery (`1,936` / `1,937` candidates)**.
   - **Actual Measured Results**: Dev Recall@1 = **83.7%** (Recall@3 = **88.0%**); Test Recall@1 = **78.5%** (Recall@3 = **86.0%**).
2. **Independent Compositional Smoke Set (`content/ml/benchmarks/independent-test-set.json`)**:
   - **Evaluation Protocol**: Case- and punctuation-sensitive surface tokenization (`tokenizeEvalSurface`), SacreBLEU `exp`-equivalent BLEU-4 (no zero-count `1.0` fabrication on short phrases), Popović (2017) chrF++ (`nc=6, nw=2, beta=2, whitespace=True` — SacreBLEU `--chrf-word-order 2 --chrf-whitespace` equivalent). Documented difference vs Python `sacrebleu`: lightweight Unicode punctuation splitting rather than Perl/13a regex table.
   - Verified `0` exact pair matches and `0` bidirectional near-duplicates (`Jaccard >= 0.85`) against the training index.
   - **`ru → lez` (`n = 40`)**: BLEU-4 = **92.65**, chrF++ = **97.78**, Exact Match = **95.0%**, Token F1 = **97.8%**, OOV = **0.7%**.
   - **`lez → ru` (`n = 20`)**: BLEU-4 = **23.87**, chrF++ = **60.36**, Exact Match = **0.0%** (case-sensitive + Russian gender/case inflection gaps), Token F1 = **48.3%**, OOV = **0.0%**.
   - **Important Limitation (`pending_native_review`)**: This small, self-authored compositional dataset (`n=40` / `n=20`) has **not** been validated by native Lezgi speakers and **must not** be presented as evidence of production open-domain translation quality.

### Known Baseline Limitations

- Limited to curriculum vocabulary (`1,732` published items); open-domain news/literature has high OOV.
- `lez → ru` lacks full Russian target-side adjective gender/case inflection (`"Маленький утка"`, `"Сладкий яблоко"`).
- No `az ↔ lez` or `en ↔ lez` parallel corpora yet (`0` published AZ/EN translations in the JSON bundle).
- Confidence scores for compositional decoding are empirical heuristics (capped at `<= 86%` RU→LEZ and `<= 78%` LEZ→RU), **not** calibrated statistical probabilities.

---

## 2. Survey of Existing Lezgi Neural Machine Translation Models & Licenses

| Resource | Base Model | Languages | License & Production Suitability |
| --- | --- | --- | --- |
| `facebook/nllb-200-distilled-600M` | Meta NLLB-200 | 200 langs (**Lezgi NOT included natively**) | **`CC-BY-NC-4.0`** — strictly **non-commercial / research only**. Cannot be used in commercial production. |
| `AlidarAsvarov/nllb-200-600M-lez-rus-azj` (Asvarov & Grabovoy, arXiv:2410.05472) | NLLB-200 600M | `lez ↔ rus ↔ azj` | Repo scripts carry MIT, **but weights inherit NLLB-200 `CC-BY-NC-4.0` non-commercial restriction**. Great for academic benchmarking only. |
| `leks-forever/nllb-200-distilled-600M` | NLLB-200 600M | `lez ↔ rus` | Inherits NLLB-200 **`CC-BY-NC-4.0`** non-commercial license. |
| `AlidarAsvarov/lezgi-rus-azer-corpus` | Dataset | `lez / rus / azj` | Contains Bible, Quran, *Qusar* encyclopedia, *Lezgi Gazet* — requires explicit per-source copyright audit before commercial/open redistribution. |
| `facebook/mbart-large-50-many-to-many-mmt` | mBART-50 (610M) | 50 langs incl. `ru`, `en`, `az` | **MIT License** — commercial-friendly base for fine-tuning with custom Lezgi language token (`lez_CYRL`) & palochka-safe SentencePiece extension. |
| `google/madlad400-3b-mt` / `google/mt5-base` | T5 / MADLAD-400 | 400+ / 101 langs | **Apache-2.0 License** — commercial-friendly base; check Cyrillic + Palochka (`Ӏ` U+04C0) tokenizer fertility before training. |

### Critical License Rule

> Do **not** deploy NLLB-200 fine-tunes (`CC-BY-NC-4.0`) in commercial production. Use NLLB-200 fine-tunes strictly as **academic research benchmarks**, and train Lezgi Learn's own production neural model on a permissive **MIT / Apache-2.0** pretrained backbone (`mBART-50`, `mT5`, or `MADLAD-400`).

---

## 3. Blueprint for Own Neural Translation Model (`lezgi-nmt-v2`)

1. **Tokenizer Audit (Mandatory Before Fine-Tuning)**:
   - Verify that Palochka `Ӏ` (`U+04C0`) is **never** mapped to `<unk>` in SentencePiece (`mBART-50` / `mT5`).
   - Add explicit language tags (`<lez_Cyrl>`, `<ru_Cyrl>`, `<az_Latn>`, `<en_Latn>`) and extend SentencePiece vocabulary with high-frequency Lezgi digraphs (`кӀ`, `пӀ`, `тӀ`, `цӀ`, `чӀ`, `гъ`, `гь`, `къ`, `кь`, `уь`, `хъ`, `хь`) and productive case/verb suffixes (`-зва`, `-зава`, `-диз`, `-лара`).
2. **Dataset Pipeline & Split Governance**:
   - Export strictly from PostgreSQL `sentences` + `sentence_translations` where `status = 'published'` AND `licenses.commercial_allowed = true`.
   - Split by **document/source ID** (`80% train / 10% val / 10% test`), running `checkSplitLeakage()` to reject exact & near-duplicate (`Jaccard >= 0.85`) leakage.
   - Maintain a frozen, native-speaker-verified **Gold Test Set** (`>= 500` sentences per direction) never exposed to training.
3. **Reproducible Training & Registry**:
   - Track every run in `content/ml/registry.json` with dataset SHA-256, seed, hyperparameters, BLEU-4, chrF++, and human adequacy/fluency scores (1–5 scale by native reviewers).
   - Export quantized Int8 ONNX / CTranslate2 weights for low-cost inference behind `/api/v1/translate`.
4. **Speech Technology Roadmap (ASR & TTS)**:
   - Schema foundation (`public.audio_assets` + `public.pronunciation`) is prepared in migration `0005_multilingual_nlp_platform.sql` to store dialect-tagged, license-cleared native recordings for future Whisper/MMS ASR fine-tuning and VITS/Piper TTS training.
