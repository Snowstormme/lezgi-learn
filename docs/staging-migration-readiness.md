# Supabase Compatibility, Staging Migration & Rollback Readiness Guide

## 1. Environment Compatibility Matrix

| Environment | Status | Notes |
|---|---|---|
| **Local PostgreSQL 18.6** (`/Library/PostgreSQL/18/bin`, isolated `/tmp` cluster) | **Verified** | `0001`–`0005` applied cleanly; `security-verification.sql`, 3x 8-way concurrency tests, and `test-populated-upgrade.sh` all passed (exit `0`). |
| **Target Supabase PostgreSQL (PG 15+)** | **Not yet executed locally** | `supabase` CLI and Docker are not installed on this host, so `supabase start && supabase db lint` has **not** been executed. |

### Static PG 15+ / Supabase Compatibility Check (`0001`–`0005`)
- Extensions required: `pgcrypto` (pre-installed on all Supabase projects; `create extension if not exists "pgcrypto"`).
- SQL features used: `gen_random_uuid()`, `set search_path = ''`, `jsonb_array_elements ... with ordinality`, `regexp_match()`, `on conflict (...) do nothing`, `security definer`, RLS policies — all standard PostgreSQL 15+ features supported on Supabase.
- **Important Supabase nuance to verify on staging:** Supabase runs `auth.uid()` inside the `auth` schema owned by `supabase_auth_admin` and executes migrations as `postgres`. Verify `supabase db lint` on staging to confirm zero `search_path` or role-ownership warnings on Supabase's exact PG 15 image.

---

## 2. Migration Safety Audit (`0001`–`0005`)

| Migration | Destructive Ops? | Table Recreation? | Locking / Data-Loss Risk | Existing-User Compatibility |
|---|---|---|---|---|
| `0001_initial_v0.sql` | None | None (`if not exists`) | Baseline schema | N/A |
| `0002_stage4_srs_translator.sql` | None | None | Additive 4 tables + RLS | Compatible |
| `0003_profile_pinned_medal.sql` | None | None | Nullable `ADD COLUMN` (instant metadata op) | Compatible |
| `0004_profile_avatar.sql` | None | None | Nullable `ADD COLUMN` (instant metadata op) | Compatible |
| `0005_multilingual_nlp_platform.sql` | **Revokes direct client DML** on `user_progress`, `user_word_cards`, `user_milestone_claims`, `user_daily_xp` and drops client `INSERT`/`UPDATE` RLS policies on `user_progress`/`user_word_cards` | None | Adds 17 new tables + 5 nullable columns on `public.words` (instant metadata-only `ADD COLUMN`); `CREATE INDEX` without `CONCURRENTLY` takes brief `SHARE` lock on `<2,000`-row `words` table (negligible). Zero data loss on existing rows (verified by `tests/db/test-populated-upgrade.sh`). | **Requires coordinated app deploy:** App code (`features/learning/actions.ts`, `srs-actions.ts`) MUST be deployed at or before applying `0005` because `0005` revokes direct client inserts into `user_progress`/`user_word_cards` and routes all writes through the 3 `SECURITY DEFINER` RPCs. |

---

## 3. Rollback & Recovery Procedure

### Reversibility Classification
- **`0003` & `0004`:** Safely reversible via `ALTER TABLE public.profiles DROP COLUMN ...` (only drops preference columns).
- **`0005_multilingual_nlp_platform.sql`:** **NOT safely auto-reversible without data loss.** Dropping the 17 new tables (`lexemes`, `senses`, `user_milestone_claims`, `user_daily_xp`, etc.) permanently deletes any rows written after the migration. **Backup restoration (Supabase Point-in-Time Recovery or `pg_dump`) is mandatory.**

### Pre-Migration & Partial-Failure Recovery Steps
1. **Before staging/production apply:** Create a Supabase PITR checkpoint / logical backup (`pg_dump --format=custom`).
2. **Apply inside a single transaction** (`psql --single-transaction -v ON_ERROR_STOP=1 -f supabase/migrations/0005_multilingual_nlp_platform.sql`): if any statement fails mid-file, PostgreSQL rolls back the entire migration atomically with zero partial schema state.
3. **If a rollback is required after commit:** Restore the pre-migration snapshot via Supabase Dashboard / PITR, then redeploy the previous application version.

### Post-Migration Validation Queries (Run Immediately After Staging Apply)
```sql
-- 1. Confirm zero row loss on core user tables
SELECT
  (SELECT count(*) FROM public.profiles) AS profiles,
  (SELECT count(*) FROM public.user_progress) AS progress,
  (SELECT count(*) FROM public.user_word_cards) AS word_cards,
  (SELECT count(*) FROM public.words) AS words;

-- 2. Confirm direct client DML revocations on protected tables
SELECT table_name, privilege_type
FROM information_schema.role_table_grants
WHERE grantee IN ('anon', 'authenticated')
  AND table_name IN ('user_progress', 'user_word_cards', 'user_milestone_claims', 'user_daily_xp')
  AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE');
-- Expected: 0 rows

-- 3. Confirm all 3 verified SECURITY DEFINER RPCs exist with search_path=''
SELECT proname, prosecdef, proconfig
FROM pg_proc
WHERE proname IN (
  'claim_milestone_chest_verified',
  'complete_lesson_verified',
  'record_word_card_review_verified',
  'protect_profile_role'
);
```

---

## 4. Cloudflare OpenNext & Durable Object Deployment Checklist

Before deploying `feat/nlp-platform-audit-v1` to Cloudflare Workers staging/production:
1. **Custom OpenNext Worker Wrapper:** Create a thin `cloudflare-worker.ts` re-exporting `default` from `./.open-next/worker.js` AND `export { AiQuotaDurableObject } from './lib/strict-ai-quota'`, and point `wrangler.jsonc` `"main"` to it.
2. **Provision Bindings in `wrangler.jsonc`:** Add `ratelimits` (`API_RATE_LIMITER`) for best-effort public API/MCP protection and `durable_objects` (`AI_QUOTA_DO` + `migrations` `new_sqlite_classes: ["AiQuotaDurableObject"]`) for strict linearizable AI quotas.
3. **Coordinated Order:** Apply `0005_multilingual_nlp_platform.sql` to staging Supabase FIRST, validate with the post-migration SQL checks above, then deploy the staging Cloudflare Worker.
