#!/usr/bin/env bash
set -euo pipefail

# Populated-database upgrade simulation on an isolated disposable PostgreSQL instance:
#   1. Applies pre-existing migrations 0001..0004
#   2. Seeds representative existing user data (profiles, XP, streaks, progress, word cards, reports, suggestions)
#   3. Applies 0005_multilingual_nlp_platform.sql on top of the populated DB
#   4. Verifies 100% data preservation, new RLS/trigger protections, and seamless continuation of learning
# Never touches production or any existing database.

export PATH="/Library/PostgreSQL/18/bin:/opt/homebrew/opt/libpq/bin:/opt/homebrew/bin:$PATH"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

if ! command -v initdb >/dev/null 2>&1 || ! command -v pg_ctl >/dev/null 2>&1 || ! command -v psql >/dev/null 2>&1; then
  echo "ERROR: Local PostgreSQL binaries (initdb, pg_ctl, psql) are required to run this simulation."
  exit 1
fi

TMPDIR_PG=$(mktemp -d /tmp/lezgi-pg-populated.XXXXXX)
mkdir -p "$TMPDIR_PG/sock"
PG_URL="postgresql://postgres@127.0.0.1:55433/lezgi_populated_test"

cleanup() {
  pg_ctl -D "$TMPDIR_PG/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$TMPDIR_PG"
}
trap cleanup EXIT

echo "[populated-test] Starting disposable PostgreSQL cluster in $TMPDIR_PG..."
initdb -D "$TMPDIR_PG/data" -U postgres --auth=trust --no-locale --encoding=UTF8 >/dev/null
pg_ctl -D "$TMPDIR_PG/data" -l "$TMPDIR_PG/pg.log" -o "-h 127.0.0.1 -p 55433 -k $TMPDIR_PG/sock" start >/dev/null
createdb -h 127.0.0.1 -p 55433 -U postgres lezgi_populated_test

echo "[populated-test] PostgreSQL version: $(psql "$PG_URL" -tAc 'SELECT version();')"

echo "[populated-test] Applying Supabase shims + pre-existing migrations 0001..0004..."
psql "$PG_URL" -v ON_ERROR_STOP=1 -q -f "${SCRIPT_DIR}/bootstrap-supabase-shims.sql"
for m in \
  "${REPO_ROOT}/supabase/migrations/0001_initial_v0.sql" \
  "${REPO_ROOT}/supabase/migrations/0002_stage4_srs_translator.sql" \
  "${REPO_ROOT}/supabase/migrations/0003_profile_pinned_medal.sql" \
  "${REPO_ROOT}/supabase/migrations/0004_profile_avatar.sql"
do
  psql "$PG_URL" -v ON_ERROR_STOP=1 -q -f "$m" 2>/dev/null
done

echo "[populated-test] Seeding representative pre-migration user & content data (as service_role, matching pre-0005 behavior)..."
psql "$PG_URL" -v ON_ERROR_STOP=1 -q \
  -c "SET request.jwt.claim.role = 'service_role';" \
  -f "${SCRIPT_DIR}/seed-fixtures.sql"
psql "$PG_URL" -v ON_ERROR_STOP=1 -q <<'SQL'
-- Give existing Learner A realistic pre-0005 XP, streak, avatar, pinned medal, progress, FSRS card, report, suggestion
update public.profiles
set xp = 340,
    streak_days = 12,
    last_active_date = '2026-12-11',
    avatar_id = 'wolf',
    pinned_medal_id = 'streak_7'
where id = '11111111-1111-1111-1111-111111111111';

insert into public.user_progress (user_id, lesson_id, status, score, attempts_count, completed_at) values
  ('11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-ccccccccccc1', 'completed', 90,  1, '2026-12-09T10:00:00Z'),
  ('11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-ccccccccccc2', 'completed', 100, 2, '2026-12-10T10:00:00Z'),
  ('11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-ccccccccccc3', 'completed', 85,  1, '2026-12-11T10:00:00Z');

insert into public.user_word_cards (user_id, word_id, state, due, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, last_review)
values (
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  2,
  '2026-12-15T10:00:00Z',
  8.5,
  4.2,
  3,
  5,
  4,
  1,
  '2026-12-10T10:00:00Z'
);

insert into public.content_reports (reporter_id, entity_type, entity_id, comment, report_status, resolved_by)
values (
  '11111111-1111-1111-1111-111111111111',
  'word',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  'Проверка опечатки до миграции',
  'resolved',
  '33333333-3333-3333-3333-333333333333'
);

insert into public.content_suggestions (suggested_by, source_ru, suggested_lez, status, reviewer_id)
values (
  '11111111-1111-1111-1111-111111111111',
  'Добрый вечер',
  'Няни хийир',
  'published',
  '33333333-3333-3333-3333-333333333333'
);
SQL

echo "[populated-test] Applying 0005_multilingual_nlp_platform.sql on top of populated DB..."
psql "$PG_URL" -v ON_ERROR_STOP=1 -q -f "${REPO_ROOT}/supabase/migrations/0005_multilingual_nlp_platform.sql" 2>/dev/null

echo "[populated-test] Verifying existing data preservation & post-migration behavior..."
psql "$PG_URL" -v ON_ERROR_STOP=1 <<'SQL'
do $$
declare
  v_uid uuid := '11111111-1111-1111-1111-111111111111';
  v_prof public.profiles%rowtype;
  v_prog_count int;
  v_card public.user_word_cards%rowtype;
  v_reports int;
  v_suggestions int;
  v_blocked boolean;
  v_res record;
  v_xp_after int;
begin
  -- 1. Existing profile preserved verbatim
  select * into v_prof from public.profiles where id = v_uid;
  if v_prof.xp <> 340 or v_prof.streak_days <> 12 or v_prof.last_active_date <> '2026-12-11'::date
     or v_prof.avatar_id <> 'wolf' or v_prof.pinned_medal_id <> 'streak_7' then
    raise exception 'FAIL: Pre-existing profile data altered by 0005: %', v_prof;
  end if;

  -- 2. Existing progress preserved verbatim
  select count(*) into v_prog_count from public.user_progress where user_id = v_uid and status = 'completed';
  if v_prog_count <> 3 then
    raise exception 'FAIL: Expected 3 preserved progress rows, got %', v_prog_count;
  end if;

  -- 3. Existing FSRS word card preserved verbatim
  select * into v_card from public.user_word_cards where user_id = v_uid and word_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1';
  if v_card.reps <> 4 or v_card.lapses <> 1 or abs(v_card.stability - 8.5) > 0.001 then
    raise exception 'FAIL: Pre-existing FSRS card altered by 0005: %', v_card;
  end if;

  -- 4. Existing reviewer records preserved
  select count(*) into v_reports from public.content_reports where resolved_by = '33333333-3333-3333-3333-333333333333';
  select count(*) into v_suggestions from public.content_suggestions where reviewer_id = '33333333-3333-3333-3333-333333333333';
  if v_reports <> 1 or v_suggestions <> 1 then
    raise exception 'FAIL: Reviewer moderation records lost (reports=%, suggestions=%)', v_reports, v_suggestions;
  end if;

  -- 5. Existing user now protected from direct tampering but can seamlessly continue learning
  set local role authenticated;
  perform set_config('request.jwt.claims', format('{"role":"authenticated","sub":"%s"}', v_uid), true);

  -- Safe profile preferences still editable
  update public.profiles set avatar_id = 'eagle', pinned_medal_id = 'first_lesson' where id = v_uid;

  -- Direct XP tampering now blocked
  v_blocked := false;
  begin
    update public.profiles set xp = 99999 where id = v_uid;
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: Existing user bypassed XP trigger post-0005';
  end if;

  -- Seamless continuation: completing next sequential lesson u1-l4 builds on existing 340 XP
  select * into v_res from public.complete_lesson_verified(
    'u1-l4',
    '[{"exerciseSlug":"ex-u1-l4","textAnswer":"салам"}]'::jsonb
  );
  if v_res.xp_awarded <> 15 then
    raise exception 'FAIL: Expected +15 XP on u1-l4 continuation, got %', v_res.xp_awarded;
  end if;

  select xp into v_xp_after from public.profiles where id = v_uid;
  if v_xp_after <> 355 then
    raise exception 'FAIL: Expected cumulative XP 355 (340+15), got %', v_xp_after;
  end if;

  reset role;
  raise notice 'PASS [POPULATED UPGRADE]: Existing profiles, XP (340->355), streaks, progress, FSRS cards, and reviewer records survived 0005 intact.';
end $$;
SQL

echo "[populated-test] POPULATED DATABASE UPGRADE SIMULATION PASSED."
