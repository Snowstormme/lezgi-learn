-- ============================================================================
-- Deterministic fixtures for isolated PostgreSQL security verification
-- ============================================================================

-- 1. Test users (triggers public.handle_new_user -> public.profiles)
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'learner_a@test.local', '{"display_name":"Learner A"}'::jsonb),
  ('22222222-2222-2222-2222-222222222222', 'learner_b@test.local', '{"display_name":"Learner B"}'::jsonb),
  ('33333333-3333-3333-3333-333333333333', 'reviewer@test.local',  '{"display_name":"Reviewer"}'::jsonb),
  ('44444444-4444-4444-4444-444444444444', 'admin@test.local',     '{"display_name":"Admin"}'::jsonb),
  ('55555555-5555-5555-5555-555555555555', 'ephemeral@test.local', '{"display_name":"To Delete"}'::jsonb)
on conflict (id) do nothing;

-- Promote reviewer and admin as postgres superuser (tests administrative SQL path)
update public.profiles set role = 'reviewer' where id = '33333333-3333-3333-3333-333333333333';
update public.profiles set role = 'admin'    where id = '44444444-4444-4444-4444-444444444444';

-- 2. Published and draft words
insert into public.words (id, slug, lemma_lez, translation_ru, status) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'test-word-pub',   'салам', 'привет', 'published'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'test-word-draft', 'черновик', 'черновик', 'draft')
on conflict (id) do nothing;

-- 3. Published Unit 1 with 6 regular lessons (to test milestone chest-u1-after-5 & sequential unlock)
insert into public.units (id, slug, order_index, title_ru, status) values
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1', 'unit-1-test', 1, 'Тестовый модуль 1', 'published'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'unit-2-draft', 2, 'Черновой модуль 2', 'draft')
on conflict (id) do nothing;

insert into public.lessons (id, slug, unit_id, order_index, title_ru, status) values
  ('cccccccc-cccc-cccc-cccc-ccccccccccc1', 'u1-l1', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1', 1, 'Урок 1', 'published'),
  ('cccccccc-cccc-cccc-cccc-ccccccccccc2', 'u1-l2', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1', 2, 'Урок 2', 'published'),
  ('cccccccc-cccc-cccc-cccc-ccccccccccc3', 'u1-l3', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1', 3, 'Урок 3', 'published'),
  ('cccccccc-cccc-cccc-cccc-ccccccccccc4', 'u1-l4', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1', 4, 'Урок 4', 'published'),
  ('cccccccc-cccc-cccc-cccc-ccccccccccc5', 'u1-l5', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1', 5, 'Урок 5', 'published'),
  ('cccccccc-cccc-cccc-cccc-ccccccccccc6', 'u1-l6', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1', 6, 'Урок 6', 'published')
on conflict (id) do nothing;

-- 4. One deterministic word_input exercise per lesson in Unit 1
insert into public.exercises (id, slug, lesson_id, order_index, type, word_id, prompt_ru, payload, status) values
  ('dddddddd-dddd-dddd-dddd-ddddddddddd1', 'ex-u1-l1', 'cccccccc-cccc-cccc-cccc-ccccccccccc1', 1, 'word_input', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Напишите привет', '{"accepted_answers":["салам"]}'::jsonb, 'published'),
  ('dddddddd-dddd-dddd-dddd-ddddddddddd2', 'ex-u1-l2', 'cccccccc-cccc-cccc-cccc-ccccccccccc2', 1, 'word_input', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Напишите привет', '{"accepted_answers":["салам"]}'::jsonb, 'published'),
  ('dddddddd-dddd-dddd-dddd-ddddddddddd3', 'ex-u1-l3', 'cccccccc-cccc-cccc-cccc-ccccccccccc3', 1, 'word_input', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Напишите привет', '{"accepted_answers":["салам"]}'::jsonb, 'published'),
  ('dddddddd-dddd-dddd-dddd-ddddddddddd4', 'ex-u1-l4', 'cccccccc-cccc-cccc-cccc-ccccccccccc4', 1, 'word_input', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Напишите привет', '{"accepted_answers":["салам"]}'::jsonb, 'published'),
  ('dddddddd-dddd-dddd-dddd-ddddddddddd5', 'ex-u1-l5', 'cccccccc-cccc-cccc-cccc-ccccccccccc5', 1, 'word_input', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Напишите привет', '{"accepted_answers":["салам"]}'::jsonb, 'published'),
  ('dddddddd-dddd-dddd-dddd-ddddddddddd6', 'ex-u1-l6', 'cccccccc-cccc-cccc-cccc-ccccccccccc6', 1, 'word_input', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Напишите привет', '{"accepted_answers":["салам"]}'::jsonb, 'published')
on conflict (id) do nothing;
