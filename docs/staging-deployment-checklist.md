# Staging Deployment Checklist — Lezgi Learn (`feat/nlp-platform-audit-v1`)

> **Safety Rule:** Never include secret values in git or documentation. Configure secrets exclusively via Cloudflare Workers Secrets (`wrangler secret put`) and Supabase Project Settings.

## 1. Required Environment Variables (Names Only)
- `NEXT_PUBLIC_SUPABASE_URL` — Staging Supabase project URL
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Staging Supabase anon/publishable key
- `NEXT_PUBLIC_APP_URL` — Staging public origin (e.g. `https://staging.lezgilearn.org`)
- `SUPABASE_SERVICE_ROLE_KEY` *(secret, server-only / seed scripts only — never expose to client)*
- `TRUST_PROXY_IP_HEADERS` *(leave unset on Cloudflare so ONLY `CF-Connecting-IP` is trusted)*

## 2. Required Supabase Migrations (In Exact Order)
1. `supabase/migrations/0001_initial_v0.sql`
2. `supabase/migrations/0002_stage4_srs_translator.sql`
3. `supabase/migrations/0003_profile_pinned_medal.sql`
4. `supabase/migrations/0004_profile_avatar.sql`
5. `supabase/migrations/0005_multilingual_nlp_platform.sql` *(new in this branch)*

## 3. Required Cloudflare Bindings (`wrangler.jsonc` for Staging)
- `"main": "cloudflare-worker.ts"` (re-exports OpenNext handler + `AiQuotaDurableObject`)
- `"assets"`: `{ "directory": ".open-next/assets", "binding": "ASSETS" }`
- `"ai"`: `{ "binding": "AI" }`
- `"ratelimits"`: `API_RATE_LIMITER` (`limit: 60`, `period: 60` — best-effort per-PoP API/MCP burst protection)
- `"durable_objects"`: `AI_QUOTA_DO` → `class_name: "AiQuotaDurableObject"` + `"migrations": [{ "tag": "v1", "new_sqlite_classes": ["AiQuotaDurableObject"] }]`

## 4. Pre-Deployment Backup Requirements
1. Take a Supabase Point-in-Time Recovery (PITR) checkpoint or logical `pg_dump --format=custom` backup of staging before applying `0005`.
2. Run `supabase db lint` on staging after applying `0005`.

## 5. Exact Deployment Order
1. **Backup** staging Supabase DB.
2. **Apply `0005_multilingual_nlp_platform.sql`** inside a single transaction (`psql --single-transaction -v ON_ERROR_STOP=1`).
3. **Run post-migration SQL checks** (row counts, `role_table_grants` = `0` direct DML on protected tables, `pg_proc` `SECURITY DEFINER` + `search_path=''`).
4. **Build & deploy staging Cloudflare Worker** (`npm run cf:build` + staging wrangler deploy).

## 6. Post-Deployment Smoke Tests
- **Auth & Profile:** Sign in as learner → update `display_name` / `avatar_id` (must succeed); verify direct PostgREST `PATCH /rest/v1/profiles` with `{"xp":99999}` returns `400/403` error.
- **Learning & Milestones:** Complete Unit 1 Lesson 1 → verify XP increments via `complete_lesson_verified`; attempt locked Lesson 3 → verify rejection.
- **SRS Review:** Submit a published word review → verify persistence via `record_word_card_review_verified`.
- **AI Tutor Strict Quota:** Send `5` messages as authenticated user → `6th` returns `RATE_LIMITED`; clear cookies in new browser session → still `RATE_LIMITED`.
- **REST API & MCP:** Send `> 16 KB` POST to `/api/v1/translate` → `413`; send `POST /api/mcp` `initialize` + `tools/list` → `200`; send `GET /api/mcp` with `Accept: text/event-stream` → `405`.

## 7. Rollback & Recovery Procedure
- `0005_multilingual_nlp_platform.sql` is **not safely auto-reversible** without data loss on newly created tables.
- If a critical issue occurs post-migration:
  1. Roll back the Cloudflare Worker deployment to the previous version.
  2. Restore the pre-migration Supabase PITR / `pg_dump` snapshot.
  3. Verify row counts on `profiles`, `user_progress`, `user_word_cards`, and `words`.
