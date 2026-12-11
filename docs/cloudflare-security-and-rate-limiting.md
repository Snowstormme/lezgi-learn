# Cloudflare Infrastructure Security & Distributed Rate-Limiting Architecture

## 1. Current Deployment Inspection (`wrangler.jsonc` & `open-next.config.ts`)

- **Runtime:** Cloudflare Workers via `@opennextjs/cloudflare` (`main: ".open-next/worker.js"`, `compatibility_date: "2026-01-01"`, `compatibility_flags: ["nodejs_compat"]`).
- **Active Bindings:**
  - `ASSETS` (`.open-next/assets`) — static assets.
  - `AI` — Cloudflare Workers AI binding (used by `features/ai/tutor-llm.ts`).
- **Missing Distributed State Bindings:** Neither Cloudflare Rate Limiting (`ratelimits`), KV (`kv_namespaces`), nor Durable Objects are currently configured in `wrangler.jsonc`.

## 2. Security Evaluation

### A. Trusted Proxy Headers & IP Extraction (`lib/rate-limit.ts`)
- Behind Cloudflare Workers, `CF-Connecting-IP` is injected by Cloudflare's edge and cannot be spoofed by end clients.
- `extractClientIp()` prioritizes `cf-connecting-ip` first, then validates IPv4/IPv6 syntax strictly (`VALID_IP_RE`, max 45 chars) before falling back to `x-forwarded-for` / `x-real-ip` for non-Cloudflare environments.
- **Residual risk:** If the app is ever deployed behind an untrusted reverse proxy outside Cloudflare, `x-forwarded-for` first-hop can be spoofed by clients. Only trust `cf-connecting-ip` in Cloudflare production.

### B. Cloudflare Workers Isolate Behavior
- Cloudflare Workers run across dozens of PoPs and recycle V8 isolates unpredictably.
- The current in-memory `Map` in `lib/rate-limit.ts` (capped at `MAX_BUCKETS = 2000`) **only protects within a single warm isolate**.
- An attacker rotating across PoPs, waiting for cold starts, or sending distributed bursts resets the in-memory bucket.

### C. AI Daily Quota Enforcement (`features/ai/actions.ts`)
- `DAILY_AI_MESSAGE_LIMIT = 5` is currently enforced by:
  1. HttpOnly cookie `lezgi_ai_daily_quota` (trivial to clear by the client).
  2. Isolate-local `checkRateLimit("ai-daily:YYYY-MM-DD:<ip>", 5, 24h)` (resets on isolate recycle / PoP shift).
- **Exploitability:** Clearing cookies + triggering a new isolate allows >5 AI Tutor calls/day, consuming Workers AI neuron quota.
- **Note on Authenticated Users:** Logged-in users should be keyed by `user.id` (not just IP) inside a durable store (Cloudflare KV or a Supabase Postgres daily counter RPC) so NAT/shared Wi-Fi users don't collide and cookie clearing cannot reset quotas.

### D. Public API Abuse & Resource Exhaustion (`/api/v1/*`, `/api/mcp`)
- Mitigated at the request layer in P1 (`16 KB` body cap, `MAX_JSON_DEPTH = 10`, `MAX_JSON_NODES = 300`, `Content-Type` check, cached dictionary normalization).
- Still needs edge/distributed rate limiting so sustained multi-PoP floods cannot exhaust Workers CPU time.

## 3. Low-Cost Distributed Rate-Limiting Proposal

No paid third-party Redis/Upstash service is needed. Use **two native Cloudflare primitives** (implemented via adapter in `lib/distributed-rate-limit.ts`):

| Use Case | Recommended Primitive | Cost | Consistency |
|---|---|---|---|
| Burst protection on `/api/v1/*` and `/api/mcp` (e.g. 60 req/60s per IP) | **Cloudflare Workers Rate Limiting Binding** (`ratelimits`) | Included on Free & Paid Workers plans (\$0 extra) | Sub-millisecond per-PoP + regional |
| Daily AI Tutor quota (`5 messages/day` per user/IP) | **Cloudflare KV** (with 24h TTL) or **Supabase Postgres RPC** | KV Free tier: 100k reads / 1k writes/day (\$0); Paid Workers \$5/mo includes 10M reads / 1M writes | KV: eventual (~60s); Postgres RPC: strict ACID |

## 4. Required External Cloudflare Configuration (When Ready to Enable)

`wrangler.jsonc` was **not modified** in this task per strict rules (no production config changes without approval). To enable distributed rate limiting on staging/production:

1. Create a KV namespace for daily AI quotas:
   ```bash
   npx wrangler kv namespace create AI_QUOTA_KV
   ```
2. Add the bindings to `wrangler.jsonc`:
   ```jsonc
   "ratelimits": [
     {
       "name": "API_RATE_LIMITER",
       "namespace_id": "1001",
       "simple": { "limit": 60, "period": 60 }
     }
   ],
   "kv_namespaces": [
     {
       "binding": "AI_QUOTA_KV",
       "id": "<REPLACE_WITH_KV_NAMESPACE_ID>"
     }
   ]
   ```
3. Code integration is **already wired** via `resolveCloudflareRateLimitBindings()` + `checkDistributedRateLimit()` (`lib/distributed-rate-limit.ts`) inside `lib/api-v1.ts` (all 8 `/api/v1/*` routes), `app/api/mcp/route.ts`, and `features/ai/actions.ts` (keyed by authenticated `user:<id>` or `ip:<ip>`). Once the bindings above are provisioned in Cloudflare and added to `wrangler.jsonc`, distributed enforcement activates automatically without further code changes. Until then, isolate-local memory fallback remains active.
4. Add a Cloudflare WAF Rate Limiting rule on `/api/*` in the Cloudflare Dashboard as a defense-in-depth edge shield before requests even invoke the Worker.
