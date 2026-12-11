#!/usr/bin/env bash
set -euo pipefail

# Concurrency test: spawns 8 parallel psql sessions attempting to claim the same
# milestone chest simultaneously for Learner B, and verifies that ONLY ONE awards
# +25 XP (row-level locking + unique constraint).

PG_URL="${PG_TEST_URL:-postgresql://postgres:lezgi_test_password@127.0.0.1:55432/lezgi_test}"
LEARNER_B="22222222-2222-2222-2222-222222222222"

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

XP_BEFORE=$(psql "$PG_URL" -tAc "select xp from public.profiles where id = '${LEARNER_B}';")
echo "[concurrency] Learner B XP before 8 parallel chest claims: ${XP_BEFORE}"

PIDS=()
for i in $(seq 1 8); do
  psql "$PG_URL" -v ON_ERROR_STOP=1 -tAc "
    begin;
    set local role authenticated;
    select set_config('request.jwt.claims', '{\"role\":\"authenticated\",\"sub\":\"${LEARNER_B}\"}', true);
    select xp_awarded, already_claimed from public.claim_milestone_chest_verified('chest-u1-after-5');
    commit;
  " >/tmp/lezgi-conc-${i}.out 2>&1 &
  PIDS+=($!)
done

for pid in "${PIDS[@]}"; do
  wait "$pid" || true
done

XP_AFTER=$(psql "$PG_URL" -tAc "select xp from public.profiles where id = '${LEARNER_B}';")
CLAIM_COUNT=$(psql "$PG_URL" -tAc "select count(*) from public.user_milestone_claims where user_id = '${LEARNER_B}' and chest_key = 'chest-u1-after-5';")
XP_DELTA=$((XP_AFTER - XP_BEFORE))

echo "[concurrency] Learner B XP after 8 parallel claims: ${XP_AFTER} (delta=${XP_DELTA}, claims=${CLAIM_COUNT})"
rm -f /tmp/lezgi-conc-*.out

if [[ "$CLAIM_COUNT" != "1" ]] || [[ "$XP_DELTA" != "25" ]]; then
  echo "FAIL [concurrency]: Expected claims=1 and xp_delta=25, got claims=${CLAIM_COUNT}, xp_delta=${XP_DELTA}"
  exit 1
fi

echo "PASS [concurrency]: 8 parallel milestone claims awarded exactly +25 XP once."
