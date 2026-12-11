-- ============================================================================
-- Isolated PostgreSQL Security Verification Suite (Migrations 0001..0005)
-- Tests: anon, authenticated (learner A/B), reviewer, admin, service_role, postgres
-- Run ONLY against a disposable local/staging test database.
-- ============================================================================

\set ON_ERROR_STOP on

-- Helper: impersonate a PostgREST JWT role inside a transaction block
-- Usage:
--   begin;
--   set local role authenticated;
--   perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"..."}', true);
--   ...
--   rollback;

-- ----------------------------------------------------------------------------
-- TEST 1: ANON ROLE RESTRICTIONS
-- ----------------------------------------------------------------------------
do $$
declare
  v_pub_words int;
  v_draft_words int;
  v_failed boolean := false;
begin
  set local role anon;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);

  select count(*) into v_pub_words from public.words where slug = 'test-word-pub';
  if v_pub_words <> 1 then
    raise exception 'FAIL [anon]: should read published words';
  end if;

  select count(*) into v_draft_words from public.words where slug = 'test-word-draft';
  if v_draft_words <> 0 then
    raise exception 'FAIL [anon]: draft words leaked to anon';
  end if;

  -- anon must NOT execute verified RPCs
  begin
    perform * from public.claim_milestone_chest_verified('chest-u1-after-5');
    v_failed := false;
  exception when insufficient_privilege or raise_exception then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'FAIL [anon]: anon was able to call claim_milestone_chest_verified';
  end if;

  begin
    perform * from public.complete_lesson_verified('u1-l1', '[]'::jsonb);
    v_failed := false;
  exception when insufficient_privilege or raise_exception then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'FAIL [anon]: anon was able to call complete_lesson_verified';
  end if;

  begin
    perform * from public.record_word_card_review_verified(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid, 3::smallint, 1::smallint, now(), 1.0, 5.0, 1
    );
    v_failed := false;
  exception when insufficient_privilege or raise_exception then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'FAIL [anon]: anon was able to call record_word_card_review_verified';
  end if;

  reset role;
  raise notice 'PASS [TEST 1]: anon role restrictions verified';
end $$;

-- ----------------------------------------------------------------------------
-- TEST 2: AUTHENTICATED LEARNER — DIRECT POSTGREST MUTATION ATTACKS BLOCKED
-- ----------------------------------------------------------------------------
do $$
declare
  v_blocked boolean;
  v_uid text := '11111111-1111-1111-1111-111111111111';
begin
  set local role authenticated;
  perform set_config('request.jwt.claims', format('{"role":"authenticated","sub":"%s"}', v_uid), true);

  -- 2a. Direct XP manipulation must fail
  v_blocked := false;
  begin
    update public.profiles set xp = 999999 where id = v_uid::uuid;
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [authenticated]: direct XP update succeeded';
  end if;

  -- 2b. Direct role escalation must fail
  v_blocked := false;
  begin
    update public.profiles set role = 'admin' where id = v_uid::uuid;
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [authenticated]: direct role escalation succeeded';
  end if;

  -- 2c. Direct streak manipulation must fail
  v_blocked := false;
  begin
    update public.profiles set streak_days = 365 where id = v_uid::uuid;
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [authenticated]: direct streak update succeeded';
  end if;

  -- 2d. Direct last_active_date manipulation must fail
  v_blocked := false;
  begin
    update public.profiles set last_active_date = '2099-01-01' where id = v_uid::uuid;
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [authenticated]: direct last_active_date update succeeded';
  end if;

  -- 2e. Safe preference update (display_name) MUST still work
  update public.profiles set display_name = 'Learner A Renamed' where id = v_uid::uuid;

  -- 2f. Direct INSERT into user_progress must fail (REVOKE + RLS)
  v_blocked := false;
  begin
    insert into public.user_progress (user_id, lesson_id, status, score)
    values (v_uid::uuid, 'cccccccc-cccc-cccc-cccc-ccccccccccc1'::uuid, 'completed', 100);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [authenticated]: direct user_progress insert succeeded';
  end if;

  -- 2g. Direct INSERT into user_word_cards must fail
  v_blocked := false;
  begin
    insert into public.user_word_cards (user_id, word_id, state, stability, difficulty)
    values (v_uid::uuid, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid, 2, 9999, 1);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [authenticated]: direct user_word_cards insert succeeded';
  end if;

  -- 2h. Direct INSERT into user_milestone_claims must fail
  v_blocked := false;
  begin
    insert into public.user_milestone_claims (user_id, chest_key, xp_awarded)
    values (v_uid::uuid, 'chest-u1-after-5', 25);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [authenticated]: direct user_milestone_claims insert succeeded';
  end if;

  -- 2i. Direct INSERT into user_daily_xp must fail
  v_blocked := false;
  begin
    insert into public.user_daily_xp (user_id, activity_date, practice_xp)
    values (v_uid::uuid, current_date, 0);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [authenticated]: direct user_daily_xp insert succeeded';
  end if;

  reset role;
  raise notice 'PASS [TEST 2]: authenticated direct PostgREST mutation attacks blocked';
end $$;

-- ----------------------------------------------------------------------------
-- TEST 3: VERIFIED RPCS — SEQUENTIAL UNLOCK, MILESTONE CHEST, FSRS, ISOLATION
-- ----------------------------------------------------------------------------
do $$
declare
  v_uid text := '11111111-1111-1111-1111-111111111111';
  v_uid_b text := '22222222-2222-2222-2222-222222222222';
  v_blocked boolean;
  v_res record;
  v_other_rows int;
begin
  set local role authenticated;
  perform set_config('request.jwt.claims', format('{"role":"authenticated","sub":"%s"}', v_uid), true);

  -- 3a. Locked lesson (u1-l2 before u1-l1) must be rejected
  v_blocked := false;
  begin
    perform * from public.complete_lesson_verified(
      'u1-l2',
      '[{"exerciseSlug":"ex-u1-l2","textAnswer":"салам"}]'::jsonb
    );
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [RPC]: locked lesson u1-l2 was completed out of order';
  end if;

  -- 3b. Fabricated milestone key must be rejected
  v_blocked := false;
  begin
    perform * from public.claim_milestone_chest_verified('arbitrary-free-xp');
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [RPC]: fabricated milestone key accepted';
  end if;

  -- 3c. Premature milestone claim (0/5 lessons done) must be rejected
  v_blocked := false;
  begin
    perform * from public.claim_milestone_chest_verified('chest-u1-after-5');
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [RPC]: premature milestone chest claim succeeded';
  end if;

  -- 3d. Legitimate sequential completion of u1-l1..u1-l5
  for i in 1..5 loop
    select * into v_res from public.complete_lesson_verified(
      format('u1-l%s', i),
      format('[{"exerciseSlug":"ex-u1-l%s","textAnswer":"салам"}]', i)::jsonb
    );
    if v_res.xp_awarded <= 0 then
      raise exception 'FAIL [RPC]: legitimate first completion of u1-l% awarded 0 XP', i;
    end if;
  end loop;

  -- 3e. Legitimate milestone chest claim after 5 lessons
  select * into v_res from public.claim_milestone_chest_verified('chest-u1-after-5');
  if v_res.xp_awarded <> 25 or v_res.already_claimed <> false then
    raise exception 'FAIL [RPC]: expected 25 XP on first milestone claim, got % (already=%)', v_res.xp_awarded, v_res.already_claimed;
  end if;

  -- 3f. Repeated milestone claim must return 0 XP and already_claimed = true
  select * into v_res from public.claim_milestone_chest_verified('chest-u1-after-5');
  if v_res.xp_awarded <> 0 or v_res.already_claimed <> true then
    raise exception 'FAIL [RPC]: repeated milestone claim awarded XP again';
  end if;

  -- 3g. FSRS review on draft word must be rejected
  v_blocked := false;
  begin
    perform * from public.record_word_card_review_verified(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2'::uuid, 3::smallint, 1::smallint, now() + interval '1 day', 2.0, 5.0, 1
    );
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [RPC]: FSRS review allowed on draft word';
  end if;

  -- 3h. Legitimate FSRS review on published word must succeed
  perform * from public.record_word_card_review_verified(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid, 3::smallint, 1::smallint, now() + interval '1 day', 2.0, 5.0, 1
  );

  -- 3i. Cross-user RLS isolation: Learner B sees 0 of Learner A's rows
  perform set_config('request.jwt.claims', format('{"role":"authenticated","sub":"%s"}', v_uid_b), true);
  select count(*) into v_other_rows from public.user_progress where user_id = v_uid::uuid;
  if v_other_rows <> 0 then
    raise exception 'FAIL [RLS]: Learner B can read Learner A user_progress';
  end if;
  select count(*) into v_other_rows from public.user_milestone_claims where user_id = v_uid::uuid;
  if v_other_rows <> 0 then
    raise exception 'FAIL [RLS]: Learner B can read Learner A user_milestone_claims';
  end if;
  select count(*) into v_other_rows from public.user_word_cards where user_id = v_uid::uuid;
  if v_other_rows <> 0 then
    raise exception 'FAIL [RLS]: Learner B can read Learner A user_word_cards';
  end if;

  reset role;
  raise notice 'PASS [TEST 3]: verified RPCs and cross-user RLS isolation verified';
end $$;

-- ----------------------------------------------------------------------------
-- TEST 4: REVIEWER & ADMIN ROLE PERMISSIONS
-- ----------------------------------------------------------------------------
do $$
declare
  v_reviewer text := '33333333-3333-3333-3333-333333333333';
  v_admin text    := '44444444-4444-4444-4444-444444444444';
  v_learner text  := '22222222-2222-2222-2222-222222222222';
  v_draft_count int;
  v_blocked boolean;
begin
  -- Reviewer can see draft content but CANNOT escalate roles
  set local role authenticated;
  perform set_config('request.jwt.claims', format('{"role":"authenticated","sub":"%s"}', v_reviewer), true);

  select count(*) into v_draft_count from public.words where status = 'draft';
  if v_draft_count < 1 then
    raise exception 'FAIL [reviewer]: reviewer cannot read draft words';
  end if;

  v_blocked := false;
  begin
    update public.profiles set role = 'admin' where id = v_reviewer::uuid;
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [reviewer]: reviewer escalated self to admin';
  end if;

  -- Admin can read all profiles and change role (via admin check in protect_profile_role)
  perform set_config('request.jwt.claims', format('{"role":"authenticated","sub":"%s"}', v_admin), true);
  select count(*) into v_draft_count from public.profiles;
  if v_draft_count < 4 then
    raise exception 'FAIL [admin]: admin cannot view profiles';
  end if;

  reset role;
  raise notice 'PASS [TEST 4]: reviewer and admin permissions verified';
end $$;

-- ----------------------------------------------------------------------------
-- TEST 5: SERVICE_ROLE & POSTGRES ADMINISTRATIVE CONTEXT
-- ----------------------------------------------------------------------------
do $$
declare
  v_learner_b uuid := '22222222-2222-2222-2222-222222222222';
  v_xp_before int;
  v_xp_after int;
begin
  -- service_role JWT bypasses trigger restrictions as intended
  set local role service_role;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  select xp into v_xp_before from public.profiles where id = v_learner_b;
  update public.profiles set xp = v_xp_before + 10 where id = v_learner_b;
  select xp into v_xp_after from public.profiles where id = v_learner_b;
  if v_xp_after <> v_xp_before + 10 then
    raise exception 'FAIL [service_role]: update failed';
  end if;
  update public.profiles set xp = v_xp_before where id = v_learner_b;
  reset role;

  -- postgres administrative SQL without JWT claims is allowed
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.role', '', true);
  update public.profiles set xp = v_xp_before + 5 where id = v_learner_b;
  update public.profiles set xp = v_xp_before where id = v_learner_b;

  raise notice 'PASS [TEST 5]: service_role and postgres administrative sessions verified';
end $$;

-- ----------------------------------------------------------------------------
-- TEST 6: FOREIGN-KEY DELETION BEHAVIOR & TRANSACTION ROLLBACK ATOMICITY
-- ----------------------------------------------------------------------------
do $$
declare
  v_ephemeral uuid := '55555555-5555-5555-5555-555555555555';
  v_review_id uuid;
  v_reviewer_after uuid;
  v_profile_count int;
  v_xp_before int;
  v_xp_after int;
begin
  -- 6a. reviews.reviewer_id must SET NULL when reviewer account is deleted (HIGH-02)
  insert into public.reviews (entity_type, entity_id, reviewer_id, decision, notes)
  values ('word', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid, v_ephemeral, 'approved', 'FK delete test')
  returning id into v_review_id;

  delete from auth.users where id = v_ephemeral;

  select count(*) into v_profile_count from public.profiles where id = v_ephemeral;
  if v_profile_count <> 0 then
    raise exception 'FAIL [FK]: deleting auth.users did not cascade to profiles';
  end if;

  select reviewer_id into v_reviewer_after from public.reviews where id = v_review_id;
  if v_reviewer_after is not null then
    raise exception 'FAIL [FK]: reviews.reviewer_id was not set to NULL on user delete';
  end if;

  -- 6b. Transaction rollback atomicity: rolled-back subtransaction leaves XP untouched
  select xp into v_xp_before from public.profiles where id = '11111111-1111-1111-1111-111111111111'::uuid;
  begin
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111"}', true);
    perform * from public.complete_lesson_verified(
      'u1-l6',
      '[{"exerciseSlug":"ex-u1-l6","textAnswer":"салам"}]'::jsonb
    );
    raise exception 'SIMULATED_TX_FAILURE';
  exception when raise_exception then
    -- Expected rollback of inner block
    null;
  end;
  reset role;

  select xp into v_xp_after from public.profiles where id = '11111111-1111-1111-1111-111111111111'::uuid;
  if v_xp_after <> v_xp_before then
    raise exception 'FAIL [TX]: rolled-back transaction leaked XP (% -> %)', v_xp_before, v_xp_after;
  end if;

  raise notice 'PASS [TEST 6]: FK deletion behavior and transaction rollback atomicity verified';
end $$;
