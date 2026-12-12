# P4.0 — Lezgi Lexical Data Acquisition & Licensing Research

**Repository:** `Snowstormme/lezgi-learn`  
**Branch:** `feat/p4-ai-dictionary-expansion`  
**Date:** 2026-12-12  

This document evaluates candidate sources for expanding the Lezgi–Russian dictionary toward 10,000–30,000 unique lexical entries in the separate **AI — Новые слова** review section. No access controls, paywalls, CAPTCHAs, or Terms of Service restrictions were bypassed.

---

## Source Evaluation Matrix

| Source | Access Method | Available Data Types | Applicable License | Redistribution / Derivatives Permitted? | Estimated Obtainable Vocabulary | Technical Extraction Limitations | Decision |
|---|---|---|---|---|---|---|---|
| **Russian Wiktionary** (`ru.wiktionary.org`, `Категория:Лезгинский язык`) | Official MediaWiki REST/Action API (`w/api.php`) & Wikimedia XML dumps | Lemmas, POS, Russian translations, definitions, usage examples, synonyms, semantic categories, etymology | **CC BY-SA 4.0** (attribution + share-alike required) | **Yes** (with source URL attribution & CC BY-SA 4.0 notice) | **~1,355 pages** (`1,085` nouns, `43+` verbs, `144` adjectives, `10` adverbs, pronouns, numerals, phrases) | Wikitext templates vary across editors; some stub articles lack Russian glosses or examples; affixes and inflected forms (`Категория:Словоформы/lez`) must be filtered out | **APPROVED (Primary P4.0 Batch 1 source)** |
| **NorthEuraLex** (`github.com/lexibank/northeuralex`) | Official GitHub CLDF CSV downloads (`cldf/forms.csv`, `cldf/parameters.csv`) | Standardized concept wordlists for Lezgian (`lez`, Glottolog `lezg1247`), IPA, orthographic forms, Russian/English concept glosses | **CC BY 4.0** (verified via GitHub SPDX metadata) | **Yes** (with academic citation & attribution) | **~1,016 concepts** (core Swadesh-plus basic vocabulary) | Concept-level glosses are English/Russian semantic prompts rather than full dictionary definitions; high overlap with existing core 1,737-word dictionary | **APPROVED (Future Batch 2 enrichment / IPA cross-check)** |
| **Intercontinental Dictionary Series (IDS)** (`github.com/intercontinental-dictionary-series/ids`) | Official GitHub CLDF CSV downloads | ~1,310 semantic concepts for Lezgian (incl. Mikrakh dialect), forms, dialect metadata | **CC BY 4.0** (verified via GitHub SPDX metadata) | **Yes** (with attribution) | **~1,310 concepts** | Academic transcription conventions require careful mapping to standard Cyrillic Lezgi orthography; needs native-speaker review | **APPROVED (Future Batch 2/3)** |
| **English Wiktionary** (`en.wiktionary.org`, `Category:Lezgi lemmas`) | Official MediaWiki API & Kaikki.org JSONL dumps | Lemmas, English glosses, IPA, etymology | **CC BY-SA 4.0** | **Yes** (with attribution & share-alike) | **~362 lemmas** | Glosses are in English (not Russian), so Russian translation cannot be assumed without verified translation | **APPROVED (Supplementary / EN–LEZ future)** |
| **Wikidata** (`wikidata.org`) | Official SPARQL endpoint & MediaWiki API | Multilingual entity labels (`lez` + `ru`) and lexemes | **CC0 1.0** (Public Domain) | **Yes** | Variable (hundreds of proper nouns & modern/technical concepts) | Heavy skew toward proper nouns / Wikipedia article titles rather than general lexical lemmas | **APPROVED (Modern terminology supplement)** |
| **Tatoeba** (`tatoeba.org`) | Official bulk TSV exports | Parallel example sentences | **CC BY 2.0 FR** | **Yes** (with attribution) | Very small Lezgi sentence coverage | Sparse Lezgi coverage; useful only for supplementary example sentences | **APPROVED (Supplementary examples only)** |
| **Glosbe** (`glosbe.com/lez/ru`) | Public API **discontinued**; web UI only | Community-aggregated translations & translation memory snippets | **Mixed / Heterogeneous** (Wiktionary, Tatoeba, OPUS, plus user-submitted / proprietary entries); **ToS prohibit bulk scraping** | **No** (for bulk scraped datasets; per-entry provenance cannot be safely separated via scraping) | Unknown (UI-only) | Official API shut down; automated scraping violates ToS and risks mixing non-redistributable TMs | **REJECTED for automated extraction** |
| **Talibov & Gadzhiev (1966)** *Лезгинско-русский словарь* (~28,000 words) | Print / scanned PDFs | Comprehensive literary Lezgi–Russian dictionary | **Copyrighted** (under Russian Civil Code, author life + 70 years; NOT public domain) | **No** without explicit copyright holder / institute permission | ~28,000 entries | Copyright restriction prevents copying into the open repository without formal licensing | **REJECTED without explicit license** |

---

## Path Toward 10,000–30,000 Unique Entries

1. **Immediate (P4.0 — Batch 1):** Extract, clean, and deduplicate verified lexical lemmas from **Russian Wiktionary (CC BY-SA 4.0)** via the official MediaWiki API, preserving exact source URLs, original spellings, and license metadata.
2. **Near-Term (P4.1):** Integrate non-overlapping concepts from **NorthEuraLex (CC BY 4.0)**, **IDS (CC BY 4.0)**, and **Wikidata (CC0 1.0)** for modern terminology, plus cross-checked **English Wiktionary (CC BY-SA 4.0)** lemmas.
3. **Long-Term (10,000–30,000 entries):** Reaching 10,000–30,000 genuinely valid Lezgi entries cannot be done honestly via AI hallucination or unauthorized scraping. It requires:
   - Formal licensing / partnership with academic institutions (e.g., Dagestan Federal Research Center of RAS / Institute of Language, Literature and Art) for digitization of academic dictionaries.
   - Community lexicography workflow with native Lezgi speakers and dialect contributors (Kürin, Samur, Quba).
   - Open-licensed Lezgi corpora (Lezgi Wikipedia `lez.wikipedia.org`, CC BY-SA 4.0) for attested frequency-ranked lemma extraction followed by native-speaker glossing.
