#!/usr/bin/env bash
set -euo pipefail

# Concurrency test suite against real PostgreSQL:
#   1. 8 parallel sessions claiming the same milestone chest -> exact +25 XP once
#   2. 8 parallel sessions completing the same unlocked lesson (u1-l6) -> no duplicate XP
#   3. 8 parallel sessions doing first-time SRS review on the same word -> 1 row, clean serialization

PG_URL="${PG_TEST_URL:-postgresql://postgres:lezgi_test_password@127.0.0.1:55432/lezgi_test}"
LEARNER_B="22222222-2222-2222-2222-222222222222"
PUB_WORD="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1"

echo "[concurrency] Preparing Learner B with 5 completed lessons in Unit 1..."
psql "$PG_URL" -v ON_ERROR_STOP=1 -q <<SQL
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"${LEARNER_B}"}', true);
select * from public.complete_lesson_verified('u1-l1', '[{"exerciseSlug":"ex-u1-l1","textAnswer":"салам"}]'::jsonb);
select * from public.complete_lesson_verified('u1-l2', '[{"exerciseSlug":"ex-u1-l2","textAnswer":"салам"}]'::jsonb);
select * from public.complete_lesson_verified('u1-l3', '[{"exerciseSlug":"ex-u1-l3","textAnswer":"салам"}]'::jsonb);
select * from public.complete_lesson_verified('u1-l4', '[{"exerciseSlug":"ex-u1-l4","textAnswer":"салам"}]'::jsonb);
select * from public.complete_lesson_verified('u1-l5', '[{"exerciseSlug":"ex-u1-l5","textAnswer":"салам"}]'::jsonb);
commit;
SQL

# --- TEST A: 8-way parallel milestone chest claim ---
XP_BEFORE=$(psql "$PG_URL" -tAc "select xp from public.profiles where id = '${LEARNER_B}';")
echo "[concurrency] Test A: Learner B XP before 8 parallel chest claims: ${XP_BEFORE}"

PIDS=()
for i in $(seq 1 8); do
  psql "$PG_URL" -v ON_ERROR_STOP=1 -tAc "
    begin;
    set local role authenticated;
    select set_config('request.jwt.claims', '{\"role\":\"authenticated\",\"sub\":\"${LEARNER_B}\"}', true);
    select xp_awarded, already_claimed from public.claim_milestone_chest_verified('chest-u1-after-5');
    commit;
  " >/tmp/lezgi-conc-chest-${i}.out 2>&1 &
  PIDS+=($!)
done
for pid in "${PIDS[@]}"; do wait "$pid" || true; done

XP_AFTER=$(psql "$PG_URL" -tAc "select xp from public.profiles where id = '${LEARNER_B}';")
CLAIM_COUNT=$(psql "$PG_URL" -tAc "select count(*) from public.user_milestone_claims where user_id = '${LEARNER_B}' and chest_key = 'chest-u1-after-5';")
XP_DELTA=$((XP_AFTER - XP_BEFORE))
rm -f /tmp/lezgi-conc-chest-*.out

echo "[concurrency] Test A result: delta=${XP_DELTA}, claims=${CLAIM_COUNT}"
if [[ "$CLAIM_COUNT" != "1" ]] || [[ "$XP_DELTA" != "25" ]]; then
  echo "FAIL [concurrency A]: Expected claims=1 and xp_delta=25, got claims=${CLAIM_COUNT}, xp_delta=${XP_DELTA}"
  exit 1
fi
echo "PASS [concurrency A]: 8 parallel milestone claims awarded exactly +25 XP once."

# --- TEST B: 8-way parallel lesson completion (u1-l6) ---
XP_BEFORE_L6=$(psql "$PG_URL" -tAc "select xp from public.profiles where id = '${LEARNER_B}';")
echo "[concurrency] Test B: Learner B XP before 8 parallel u1-l6 completions: ${XP_BEFORE_L6}"

PIDS=()
for i in $(seq 1 8); do
  psql "$PG_URL" -v ON_ERROR_STOP=1 -tAc "
    begin;
    set local role authenticated;
    select set_config('request.jwt.claims', '{\"role\":\"authenticated\",\"sub\":\"${LEARNER_B}\"}', true);
    select xp_awarded, verified_score from public.complete_lesson_verified('u1-l6', '[{\"exerciseSlug\":\"ex-u1-l6\",\"textAnswer\":\"салам\"}]'::jsonb);
    commit;
  " >/tmp/lezgi-conc-l6-${i}.out 2>&1 &
  PIDS+=($!)
done
for pid in "${PIDS[@]}"; do wait "$pid" || true; done

XP_AFTER_L6=$(psql "$PG_URL" -tAc "select xp from public.profiles where id = '${LEARNER_B}';")
L6_ROWS=$(psql "$PG_URL" -tAc "select count(*) from public.user_progress where user_id = '${LEARNER_B}' and lesson_id = 'cccccccc-cccc-cccc-cccc-ccccccccccc6';")
XP_DELTA_L6=$((XP_AFTER_L6 - XP_BEFORE_L6))
rm -f /tmp/lezgi-conc-l6-*.out

echo "[concurrency] Test B result: delta=${XP_DELTA_L6}, progress_rows=${L6_ROWS}"
if [[ "$L6_ROWS" != "1" ]] || [[ "$XP_DELTA_L6" != "15" ]]; then
  echo "FAIL [concurrency B]: Expected progress_rows=1 and xp_delta=15 (single first-completion reward), got rows=${L6_ROWS}, xp_delta=${XP_DELTA_L6}"
  exit 1
fi
echo "PASS [concurrency B]: 8 parallel u1-l6 completions awarded exact first-completion XP (+15) once."

# --- TEST C: 8-way parallel first-time SRS review (record_word_card_review_verified) ---
echo "[concurrency] Test C: 8 parallel first-time SRS reviews on published word..."
PIDS=()
FAILS=0
for i in $(seq 1 8); do
  psql "$PG_URL" -v ON_ERROR_STOP=1 -tAc "
    begin;
    set local role authenticated;
    select set_config('request.jwt.claims', '{\"role\":\"authenticated\",\"sub\":\"${LEARNER_B}\"}', true);
    select reps from public.record_word_card_review_verified('${PUB_WORD}'::uuid, 3::smallint, 1::smallint, now() + interval '1 day', 2.0, 5.0, 1);
    commit;
  " >/tmp/lezgi-conc-srs-${i}.out 2>&1 &
  PIDS+=($!)
done
for pid in "${PIDS[@]}"; do
  if ! wait "$pid"; then
    FAILS=$((FAILS + 1))
  fi
done

SRS_ROWS=$(psql "$PG_URL" -tAc "select count(*) from public.user_word_cards where user_id = '${LEARNER_B}' and word_id = '${PUB_WORD}';")
SRS_REPS=$(psql "$PG_URL" -tAc "select reps from public.user_word_cards where user_id = '${LEARNER_B}' and word_id = '${PUB_WORD}';")
RATE_LIMITED_COUNT=$(grep -l "RATE_LIMITED: Card was reviewed too recently." /tmp/lezgi-conc-srs-*.out 2>/dev/null | wc -l | tr -d ' ')
UNEXPECTED_ERRORS=$((FAILS - RATE_LIMITED_COUNT))
if [[ "$UNEXPECTED_ERRORS" -gt 0 ]]; then
  echo "[concurrency] Test C unexpected errors (count=${UNEXPECTED_ERRORS}):"
  cat /tmp/lezgi-conc-srs-*.out || true
fi
rm -f /tmp/lezgi-conc-srs-*.out

echo "[concurrency] Test C result: card_rows=${SRS_ROWS}, reps=${SRS_REPS}, rate_limited=${RATE_LIMITED_COUNT}, unexpected_errors=${UNEXPECTED_ERRORS}"
if [[ "$SRS_ROWS" != "1" ]] || [[ "$SRS_REPS" != "1" ]] || [[ "$RATE_LIMITED_COUNT" != "7" ]] || [[ "$UNEXPECTED_ERRORS" != "0" ]]; then
  echo "FAIL [concurrency C]: Expected card_rows=1, reps=1, rate_limited=7, unexpected_errors=0"
  exit 1
fi
echo "PASS [concurrency C]: 8 parallel first-time SRS reviews serialized cleanly (1 committed, 7 RATE_LIMITED, 0 constraint errors)."
