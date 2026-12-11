# Native-Speaker Linguistic Validation Workflow

> **Current Status:** `0` entries in `content/linguistic-review/lezgi-validation-dataset.json` are currently `verified_by_native_speaker`. All entries remain `supported_by_corpus`, `heuristic_unverified`, or `unknown` until reviewed by qualified native Lezgi speakers / linguists.

## 1. Validation Status Definitions

| Status | Meaning |
|---|---|
| `verified_by_native_speaker` | Explicitly reviewed, approved (or corrected), and signed (`reviewedBy` + `reviewedAt`) by a native Lezgi speaker or Dagestani linguist. |
| `supported_by_corpus` | Attested in the project's existing literary Lezgi dictionary/course corpus, but not yet independently audited by a native reviewer in this workflow. |
| `heuristic_unverified` | Produced by algorithmic suffix stripping or heuristic rules; may over-generalize irregular stems. Never present as verified truth. |
| `unknown` | Unattested or unsupported phenomenon (e.g. regional dialect variations). |

## 2. How a Native Reviewer Reviews Entries

1. Open `content/linguistic-review/lezgi-validation-dataset.json` on a review branch (e.g. `review/native-lezgi-batch-1`).
2. For each entry:
   - Read `sourceExample`, `translationRu`, `currentImplementation`, and `expectedAnalysis`.
   - Set `reviewerDecision` to one of: `"approved"`, `"corrected"`, or `"rejected"`.
   - If `"corrected"` or `"rejected"`, provide the exact literary Lezgi correction in `reviewerCorrection` and explain why in `reviewerNotes`.
   - Promote `validationStatus` to `"verified_by_native_speaker"` **only** when you have verified the form/rule directly.
   - Fill in `reviewedBy` (reviewer identifier/name) and `reviewedAt` (ISO-8601 date, e.g. `"2026-12-15"`).
3. Run the automated validation test suite to confirm JSON integrity and zero broken rules:
   ```bash
   npm test
   ```
4. Open a pull request. Code maintainers then update `features/nlp/morphology-engine.ts` to match approved corrections and add regression tests for each corrected entry.

## 3. Rules Against Fabrication

- Never change `validationStatus` to `verified_by_native_speaker` without a real human reviewer (`reviewedBy` + `reviewedAt`).
- Never silently rewrite unknown or dialectal Lezgi words into invented forms to make tests pass.
- When a rule is disputed across dialects (Kyurin/literary vs. Samur/Akhty vs. Quba), record the dialect explicitly in `reviewerNotes` rather than deleting valid regional forms.
