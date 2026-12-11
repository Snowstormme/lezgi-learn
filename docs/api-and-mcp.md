# Lezgi Learn — Public REST API (`v1`) & MCP Server Documentation

All Public API routes and MCP tools share **one unified backend orchestrator** (`features/ai/orchestrator.ts`) backed by the same verified dictionary, Unicode orthography normalizer, morphology engine, and ML model. There is **no duplicate database copy** for MCP.

---

## 1. Public REST API (`/api/v1/*`)

- **Versioning**: `X-API-Version: 1.0.0` header and `"apiVersion": "v1"` JSON field on every response.
- **Rate Limiting**: Sliding-window per-IP rate limiting with `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `Retry-After` headers (`HTTP 429` when exceeded).
- **Envelope**:
  - Success: `{ "ok": true, "apiVersion": "v1", "data": ... }`
  - Error: `{ "ok": false, "apiVersion": "v1", "error": { "code": "...", "message": "..." } }`

| Endpoint | Method | Purpose | Request Schema |
| --- | --- | --- | --- |
| `/api/v1/translate` | `POST` | Translate `ru↔lez` (explicit `422` for unsupported `az`/`en` directions until verified corpora exist) | `{ "text": string, "sourceLang": "ru"\|"lez"\|"az"\|"en", "targetLang": "ru"\|"lez"\|"az"\|"en" }` |
| `/api/v1/analyze` | `POST` | Token-level morphological, case, verb TAM, orthography & IPA phonetic analysis | `{ "text": string }` |
| `/api/v1/correct` | `POST` | Detect Palochka (`Ӏ`), mixed script, Ergative/Dative case & numeral errors and suggest fixes | `{ "text": string }` |
| `/api/v1/generate` | `POST` | Generate verified exercises strictly from the published corpus (never fabricates words) | `{ "topic"?: string, "level"?: "A1"\|"A2"\|"B1"\|"B2", "count"?: 1..10, "type"?: "translate_to_lez"\|"translate_to_ru"\|"fill_case_or_form" }` |
| `/api/v1/dictionary/search` | `GET` | Search dictionary by lemma, Russian gloss, POS, or starting Lezgi digraph | Query params: `?q=к1вал&pos=noun&letter=кӀ&limit=20` |
| `/api/v1/grammar/explain` | `POST` | Retrieve verified course grammar tips + optional morphological analysis | `{ "query": string }` |
| `/api/v1/phonetics` | `POST` | Grapheme-aware 45-letter phonetic & IPA breakdown (prioritizing 12 Lezgi digraphs) | `{ "text": string }` |
| `/api/v1/evaluate` | `POST` | Evaluate learner answer with orthography tolerance + morphological error diagnostics | `{ "expectedAnswer": string, "submittedAnswer": string, "acceptedVariants"?: string[] }` |

---

## 2. Model Context Protocol (MCP) Server

Exposes **8 tools** over **JSON-RPC 2.0** (`protocolVersion: "2025-03-26"`):

1. `translate_to_lezgi`
2. `translate_from_lezgi`
3. `analyze_lezgi_sentence`
4. `search_lezgi_dictionary`
5. `explain_lezgi_grammar`
6. `correct_lezgi_text`
7. `generate_lezgi_exercise`
8. `evaluate_lezgi_answer`

### Connecting via Streamable HTTP (Claude / ChatGPT / Remote Clients)

- **Endpoint**: `POST /api/mcp` (and `GET /api/mcp` for discovery metadata)
- Example `tools/list`:
  ```bash
  curl -X POST https://lezgi-learn.notsnowstorm.workers.dev/api/mcp \
    -H "Content-Type: application/json" \
    -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
  ```

### Connecting via Local `stdio` (Claude Desktop / Cursor)

```json
{
  "mcpServers": {
    "lezgi-learn": {
      "command": "npm",
      "args": ["run", "--silent", "mcp:stdio"],
      "cwd": "/path/to/lezgi-learn"
    }
  }
}
```
