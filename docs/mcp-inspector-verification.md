# External MCP Interoperability & Inspector Verification Procedure

> **Verification Status:** Verified locally with official **`@modelcontextprotocol/inspector@2.13.0`** (`--cli`) against BOTH **stdio** (`scripts/mcp-stdio.ts`) and **Streamable HTTP** (`http://127.0.0.1:3199/api/mcp` via `next start`) for `tools/list`, `tools/call` (`analyze_lezgi_sentence`), and `GET Accept: text/event-stream` (`405 Method Not Allowed`). Desktop GUI clients (Claude Desktop / Cursor) have not been tested against a deployed remote HTTPS endpoint yet.

## 1. Specification Summary (`MCP 2025-03-26`)

| Capability | Streamable HTTP (`POST/GET/OPTIONS /api/mcp`) | Stdio (`npm run mcp:stdio`) |
|---|---|---|
| Protocol Version | `2025-03-26` | `2025-03-26` |
| `initialize` handshake | Returns `serverInfo`, `protocolVersion`, `capabilities.tools` (`200 OK`) | Same over newline-delimited JSON-RPC |
| `notifications/initialized` | Returns `202 Accepted` with empty body | Consumed silently (no response emitted) |
| Generic notifications (no `id`) | Returns `202 Accepted` with empty body | Consumed silently |
| `tools/list` | Returns 8 tools with JSON Schema `inputSchema` | Same |
| `tools/call` | Executes unified orchestrator tool; sanitized Zod errors (`-32602`) | Same |
| Invalid `params` (scalar) | JSON-RPC `-32602` (`400 Bad Request`) | JSON-RPC `-32602` |
| `params: null` / omitted | Accepted for parameterless methods (`initialize`, `tools/list`, `ping`) | Same |
| Unsupported method | JSON-RPC `-32601` (`400 Bad Request`) | JSON-RPC `-32601` |
| JSON-RPC batches | Supported (`1..20` items); empty `[]` returns `-32600` | Same |
| `GET /api/mcp` (`Accept: text/event-stream`) | Returns `405 Method Not Allowed` with `Allow: POST, OPTIONS` (stateless, no SSE stream) | N/A |
| `GET /api/mcp` (JSON/default) | Returns discovery metadata (`200 OK`, `sseSupported: false`) | N/A |
| CORS & Session Headers | `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Headers: Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version` on ALL statuses (including `400`, `405`, `413`, `415`, `429`, `500`) | N/A |
| Session Model | Stateless (no server-side session state required) | Single-process stdio stream |
| Payload Bounds | `16 KB` max body (`413`), `Content-Type: application/json` (`415`), max depth `10`, max nodes `300` (`400`) | Validated per JSON line |

## 2. Testing with Official MCP Inspector — Stdio Transport

```bash
# Launch MCP Inspector connected directly to the local stdio server
npx @modelcontextprotocol/inspector npm run mcp:stdio
```

Verify in the Inspector UI:
1. Click **Connect** → confirm `initialize` succeeds with `protocolVersion: "2025-03-26"` and `lezgi-learn-mcp`.
2. Open **Tools** tab → confirm all 8 tools load:
   - `translate_to_lezgi`
   - `translate_from_lezgi`
   - `analyze_lezgi_sentence`
   - `search_lezgi_dictionary`
   - `explain_lezgi_grammar`
   - `correct_lezgi_text`
   - `generate_lezgi_exercise`
   - `evaluate_lezgi_answer`
3. Execute `analyze_lezgi_sentence` with `{"text":"Вун заз кӀанзава"}` → confirm structured JSON result with no mutation of valid OSV.
4. Execute `translate_to_lezgi` with invalid input `{"text":""}` → confirm clean `-32602` error without stack trace.

## 3. Testing with Official MCP Inspector — Streamable HTTP Transport

Start the local Next.js server in terminal 1:

```bash
npm run dev
```

Launch MCP Inspector in terminal 2:

```bash
npx @modelcontextprotocol/inspector
```

In the Inspector UI:
1. Select Transport Type: **Streamable HTTP**.
2. URL: `http://127.0.0.1:3000/api/mcp`.
3. Click **Connect** → verify:
   - `POST /api/mcp` `initialize` returns `200 OK`.
   - `POST /api/mcp` `notifications/initialized` returns `202 Accepted`.
   - If Inspector probes `GET /api/mcp` with `Accept: text/event-stream`, server responds `405 Method Not Allowed` cleanly without hanging.
4. List and invoke all 8 tools.

## 4. Reproducible `curl` Smoke Commands (Against Local `npm run dev`)

```bash
# 1. Initialize
curl -i -X POST http://127.0.0.1:3000/api/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'

# 2. Notification (must return HTTP 202 with empty body)
curl -i -X POST http://127.0.0.1:3000/api/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'

# 3. SSE probe (must return HTTP 405 Method Not Allowed)
curl -i -X GET http://127.0.0.1:3000/api/mcp \
  -H "Accept: text/event-stream"

# 4. Tools list
curl -i -X POST http://127.0.0.1:3000/api/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":null}'
```
