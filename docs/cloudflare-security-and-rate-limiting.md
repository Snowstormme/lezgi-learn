# Cloudflare Infrastructure Security, API Abuse Protection & Strict AI Quota Architecture

## 1. Critical Architectural Distinction

| Concern | Mechanism | Consistency Guarantee | Where Used |
|---|---|---|---|
| **A. Best-Effort Public API Abuse Protection** | Cloudflare Workers Rate Limiting (`API_RATE_LIMITER`) + isolate-local fallback (`lib/distributed-rate-limit.ts`) | **Approximate & per-location (PoP)** — NOT globally linearizable | `/api/v1/*` (8 routes), `/api/mcp` |
| **B. Strict AI Usage Accounting** | Cloudflare **Durable Object** (`AI_QUOTA_DO`, `AiQuotaDurableObject` in `lib/strict-ai-quota.ts`) | **Globally linearizable atomic per-subject actor** across UTC day windows | `features/ai/actions.ts` (`chatWithAiTutorAction`) |

> **Why Workers KV Is NOT Used for Strict AI Quotas:** Cloudflare Workers KV is eventually consistent (~60s global propagation) and cannot execute atomic read-modify-write increments. Under parallel requests (`Promise.all`), KV permits race-condition bypasses. Durable Objects serialize every `/consume` and `/refund` per subject key atomically.

## 2. Current Deployment State (`wrangler.jsonc`)

- Currently configured bindings: `ASSETS`, `AI`.
- **Not yet provisioned in `wrangler.jsonc`:** `API_RATE_LIMITER` (Workers Rate Limiting) and `AI_QUOTA_DO` (Durable Object).
- Until those bindings are configured in Cloudflare and added to `wrangler.jsonc`, both modules degrade to single-isolate in-memory fallback (effective only within one warm isolate).

## 3. Strict AI Quota Guarantees & Honest Limitations (`features/ai/actions.ts`)

### Guarantees Implemented
1. **Verified Identity:** Authenticated users are keyed by server-verified Supabase `user:<authUser.id>`; guests are keyed by `guest-ip:<clientIp>` where `extractClientIp()` trusts ONLY `CF-Connecting-IP` in production (ignoring spoofed `X-Forwarded-For` / `X-Real-IP` unless `TRUST_PROXY_IP_HEADERS=1`).
2. **Pre-LLM Reservation (Parallel Request Protection):** Quota is reserved atomically **before** `generateHybridTutorReply()` runs, preventing parallel bursts from slipping past the `5/day` limit.
3. **Fail-Closed on Backend Outage:** When `AI_QUOTA_DO` is configured and throws or returns 5xx, `consumeStrictAiQuota()` returns `allowed: false, failClosed: true` — it **never** silently opens unlimited Workers AI usage.
4. **Idempotent Retries (No Double-Counting):** Requests carrying the same `requestId` are deduplicated within the UTC day window.
5. **Refund on Failed Upstream AI Call:** If `generateHybridTutorReply()` throws an unhandled exception before returning a reply, `refundStrictAiQuota()` releases the reserved slot.
6. **Cookie Manipulation Cannot Bypass:** `lezgi_ai_daily_quota` is written only as a non-authoritative UI hint; clearing or editing the cookie cannot grant extra quota.

### Honest Remaining Limitations
- **Before `AI_QUOTA_DO` is bound in Cloudflare:** The in-process fallback only enforces limits within a single V8 isolate (cold starts or PoP shifts reset it).
- **Authenticated-to-Guest Logout Split:** An authenticated user who exhausts `user:<id>` (`5/5`) and logs out becomes `guest-ip:<ip>` (separate bucket). Combining IP+user buckets would penalize shared NAT/school Wi-Fi networks; if stricter abuse prevention is needed, require authentication for AI Tutor or lower the guest IP cap.
- **New Sessions:** New browser sessions for the **same authenticated user** do NOT reset quota (`user:<id>` persists). New sessions for a guest on a **different IP** receive a fresh `guest-ip:<ip>` bucket.

## 4. Required External Cloudflare Configuration (Do Not Apply Without Approval)

1. Export `AiQuotaDurableObject` from the Worker entrypoint and add to `wrangler.jsonc`:
   ```jsonc
   "ratelimits": [
     {
       "name": "API_RATE_LIMITER",
       "namespace_id": "1001",
       "simple": { "limit": 60, "period": 60 }
     }
   ],
   "durable_objects": {
     "bindings": [
       {
         "name": "AI_QUOTA_DO",
         "class_name": "AiQuotaDurableObject"
       }
     ]
   },
   "migrations": [
     {
       "tag": "v1",
       "new_sqlite_classes": ["AiQuotaDurableObject"]
     }
   ]
   ```
2. Add a Cloudflare WAF Rate Limiting rule on `/api/*` as an edge defense-in-depth shield.
