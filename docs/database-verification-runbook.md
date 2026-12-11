# Isolated PostgreSQL & Supabase Verification Runbook

> **Status:** **VERIFIED on real isolated PostgreSQL 18.6** (`/Library/PostgreSQL/18/bin`, ephemeral `/tmp` cluster on `127.0.0.1:55432`) via `bash tests/db/run-pg-tests.sh`. All 5 migrations (`0001`–`0005`), all 6 role/RLS/RPC/FK/rollback test blocks (`tests/db/security-verification.sql`), and all 3 8-way concurrency suites (`tests/db/run-concurrency-test.sh`) passed with exit code `0`. Note: `supabase db lint` (Supabase CLI) has not yet been run against the full Supabase stack.

## 1. Prerequisites Installation (macOS)

```bash
# Install PostgreSQL client (psql) and Supabase CLI
brew install libpq supabase/tap/supabase
brew link --force libpq

# Install Docker Desktop (or Colima for lightweight CLI Docker)
brew install --cask docker
# OR: brew install colima docker docker-compose && colima start
```

Verify installation:

```bash
docker --version && psql --version && supabase --version
```

## 2. Running the Isolated PostgreSQL Security Suite

This starts a disposable `postgres:15-alpine` container on `127.0.0.1:55432` (tmpfs only, zero persistent volumes, completely isolated from production/staging), applies Supabase role/auth shims, runs migrations `0001` through `0005`, executes all role/RLS/RPC/FK/rollback assertions, runs the 8-way concurrency test, and destroys the container on exit:

```bash
bash tests/db/run-pg-tests.sh
```

### What Is Verified
- **Roles covered:** `anon`, `authenticated` (Learner A & Learner B), `reviewer`, `admin`, `service_role`, `postgres`.
- **Direct PostgREST mutation attacks blocked:** `profiles.xp`, `profiles.role`, `profiles.streak_days`, `profiles.last_active_date`, `user_progress`, `user_word_cards`, `user_milestone_claims`, `user_daily_xp`.
- **Verified RPC enforcement:** `claim_milestone_chest_verified`, `complete_lesson_verified`, `record_word_card_review_verified` (rejects anon, locked lessons, fabricated chest keys, premature claims, repeated claims, draft words).
- **Concurrency:** 8 parallel `psql` connections claiming `chest-u1-after-5` award exactly `+25 XP` once (`count = 1`).
- **Foreign-key & rollback safety:** `auth.users` delete cascades to `profiles` and sets `reviews.reviewer_id = NULL`; rolled-back transactions leave XP unchanged.

## 3. Running Supabase CLI Lint (Optional, Full Supabase Stack)

```bash
supabase start
supabase db reset
supabase db lint
supabase stop
```

## 4. Security Observation on Transaction-Local GUC (`app.trusted_profile_mutation`)

In `supabase/migrations/0005_multilingual_nlp_platform.sql` (`protect_profile_role()`), trusted RPCs set `set_config('app.trusted_profile_mutation', '1', true)`.
- **Over PostgREST HTTP:** Safe — PostgREST does not expose arbitrary `SET LOCAL` statements to `anon` or `authenticated` callers.
- **Over direct SQL sessions:** Custom PostgreSQL GUCs (`app.*`) are `USERSET`, meaning a role with direct SQL console access could run `SET LOCAL app.trusted_profile_mutation = '1'`. Never grant direct SQL access to untrusted `authenticated` credentials; keep PostgREST as the sole client boundary.

## 5. Staging Rollback Checklist (Before Any Staging Apply)

1. Take a full logical backup (`pg_dump` or Supabase Point-in-Time snapshot) before applying `0005_multilingual_nlp_platform.sql`.
2. Never run `0005` against production without first passing `tests/db/run-pg-tests.sh` and `supabase db lint` on staging.
3. Because `0005` adds 17 new tables and replaces `protect_profile_role()` + revokes direct DML on `user_progress`/`user_word_cards`, rolling back requires dropping the 17 new tables (losing any data written to them post-migration) and restoring the `0001`/`0002` policies and grants from backup.
