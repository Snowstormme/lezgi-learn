-- ============================================================================
-- Lezgi Learn — Migration 0005: Unified Multilingual NLP Database & Security
-- Target: Supabase PostgreSQL 15+
-- Fully additive & backwards-compatible: preserves all v0–v4 tables and data.
-- Supports: Lezgi (lez), Russian (ru), Azerbaijani (az), English (en),
--           provenance, licenses, dialects, morphology, speech assets,
--           structured native-speaker/linguist peer review, and hardened
--           server-authoritative RPC mutations for learning progress, XP,
--           milestones, and FSRS reviews.
-- ============================================================================

-- ============================================================================
-- 0. HARDEN SHARED TRIGGER & RLS HELPER FUNCTIONS (SAFE search_path = '')
-- ============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.is_reviewer_or_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role in ('reviewer', 'admin')
  );
$$;

-- ============================================================================
-- 1. CORE REFERENCE TABLES: languages, dialects, licenses, sources
-- ============================================================================

create table if not exists public.languages (
  code text primary key check (code ~ '^[a-z]{2,3}$'),
  iso639_3 text not null unique,
  name_en text not null,
  name_ru text not null,
  name_native text not null,
  default_script text not null default 'Cyrl',
  is_target boolean not null default false,
  created_at timestamptz not null default now()
);

insert into public.languages (code, iso639_3, name_en, name_ru, name_native, default_script, is_target)
values
  ('lez', 'lez', 'Lezgi', 'Лезгинский', 'Лезги чӀал', 'Cyrl', true),
  ('ru',  'rus', 'Russian', 'Русский', 'Русский', 'Cyrl', false),
  ('az',  'aze', 'Azerbaijani', 'Азербайджанский', 'Azərbaycan dili', 'Latn', false),
  ('en',  'eng', 'English', 'Английский', 'English', 'Latn', false)
on conflict (code) do nothing;

create table if not exists public.dialects (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  language_code text not null references public.languages(code) on delete restrict,
  name_ru text not null,
  name_en text not null,
  region_note text,
  is_literary_standard boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_dialects_language_code on public.dialects(language_code);

insert into public.dialects (slug, language_code, name_ru, name_en, region_note, is_literary_standard)
values
  ('lez-literary-kyur', 'lez', 'Литературный (кюринская основа)', 'Literary Lezgi (Kyur base)', 'Южный Дагестан (Гюнейский говор)', true),
  ('lez-samur', 'lez', 'Самурское наречие', 'Samur dialect group', 'Долина реки Самур (Ахтынский, Докузпаринский р-ны)', false),
  ('lez-quba', 'lez', 'Кубинское наречие', 'Quba dialect group', 'Северный Азербайджан (Гусарский, Губинский р-ны)', false)
on conflict (slug) do nothing;

create table if not exists public.licenses (
  id uuid primary key default gen_random_uuid(),
  spdx_code text not null unique,
  name text not null,
  url text,
  commercial_allowed boolean not null default false,
  share_alike boolean not null default false,
  attribution_required boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);

insert into public.licenses (spdx_code, name, url, commercial_allowed, share_alike, attribution_required, notes)
values
  ('CC-BY-4.0', 'Creative Commons Attribution 4.0', 'https://creativecommons.org/licenses/by/4.0/', true, false, true, 'Permissive open data license suitable for ML training and commercial use with attribution.'),
  ('CC-BY-SA-4.0', 'Creative Commons Attribution-ShareAlike 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/', true, true, true, 'Requires derivative works to use the same license.'),
  ('CC0-1.0', 'Creative Commons Zero 1.0 Public Domain', 'https://creativecommons.org/publicdomain/zero/1.0/', true, false, false, 'Public domain dedication.'),
  ('MIT', 'MIT License', 'https://opensource.org/licenses/MIT', true, false, true, 'Permissive open-source software/data license.'),
  ('REFERENCE-ONLY', 'Academic Reference / Non-Redistributable', null, false, false, true, 'Consulted for linguistic verification only; copyrighted text must not be redistributed verbatim.')
on conflict (spdx_code) do nothing;

create table if not exists public.sources (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  authors text,
  publication_year smallint check (publication_year is null or (publication_year >= 1800 and publication_year <= 2100)),
  source_type text not null check (source_type in ('dictionary', 'grammar', 'textbook', 'native_contribution', 'corpus', 'community', 'synthetic_draft')),
  url text,
  license_id uuid references public.licenses(id) on delete set null,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_sources_license_id on public.sources(license_id);

-- ============================================================================
-- 2. UNIFIED LEXICON: lexemes, senses, word_forms, translations
-- ============================================================================

create table if not exists public.lexemes (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  legacy_word_id uuid unique references public.words(id) on delete set null,
  language_code text not null default 'lez' references public.languages(code) on delete restrict,
  raw_form text not null,
  canonical_form text not null,
  normalized_search_form text not null,
  root text,
  part_of_speech text,
  script text not null default 'Cyrl',
  dialect_id uuid references public.dialects(id) on delete set null,
  source_id uuid references public.sources(id) on delete set null,
  status public.content_status not null default 'draft',
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_lexemes_lang_status on public.lexemes(language_code, status);
create index if not exists idx_lexemes_norm_search on public.lexemes(normalized_search_form);
create index if not exists idx_lexemes_dialect_id on public.lexemes(dialect_id);
create index if not exists idx_lexemes_source_id on public.lexemes(source_id);
create index if not exists idx_lexemes_reviewed_by on public.lexemes(reviewed_by);

drop trigger if exists trg_lexemes_updated_at on public.lexemes;
create trigger trg_lexemes_updated_at
before update on public.lexemes
for each row execute function public.set_updated_at();

create table if not exists public.senses (
  id uuid primary key default gen_random_uuid(),
  lexeme_id uuid not null references public.lexemes(id) on delete cascade,
  sense_order smallint not null default 1 check (sense_order > 0),
  definition_ru text,
  definition_az text,
  definition_en text,
  domain_tag text,
  register text default 'neutral' check (register in ('neutral', 'formal', 'colloquial', 'archaic', 'dialectal')),
  cefr_level text check (cefr_level is null or cefr_level in ('A1', 'A2', 'B1', 'B2')),
  status public.content_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (lexeme_id, sense_order)
);

create index if not exists idx_senses_lexeme_id on public.senses(lexeme_id);
create index if not exists idx_senses_cefr_status on public.senses(cefr_level, status);

drop trigger if exists trg_senses_updated_at on public.senses;
create trigger trg_senses_updated_at
before update on public.senses
for each row execute function public.set_updated_at();

create table if not exists public.word_forms (
  id uuid primary key default gen_random_uuid(),
  lexeme_id uuid not null references public.lexemes(id) on delete cascade,
  raw_form text not null,
  canonical_form text not null,
  normalized_search_form text not null,
  grammatical_features jsonb not null default '{}'::jsonb,
  dialect_id uuid references public.dialects(id) on delete set null,
  source_id uuid references public.sources(id) on delete set null,
  status public.content_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_word_forms_lexeme_id on public.word_forms(lexeme_id);
create index if not exists idx_word_forms_norm_search on public.word_forms(normalized_search_form);
create index if not exists idx_word_forms_dialect_id on public.word_forms(dialect_id);
create index if not exists idx_word_forms_source_id on public.word_forms(source_id);

drop trigger if exists trg_word_forms_updated_at on public.word_forms;
create trigger trg_word_forms_updated_at
before update on public.word_forms
for each row execute function public.set_updated_at();

create table if not exists public.translations (
  id uuid primary key default gen_random_uuid(),
  sense_id uuid not null references public.senses(id) on delete cascade,
  language_code text not null references public.languages(code) on delete restrict,
  translation_text text not null,
  normalized_text text not null,
  is_primary boolean not null default false,
  source_id uuid references public.sources(id) on delete set null,
  status public.content_status not null default 'draft',
  reviewed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_translations_sense_lang on public.translations(sense_id, language_code);
create index if not exists idx_translations_lang_norm on public.translations(language_code, normalized_text);
create index if not exists idx_translations_source_id on public.translations(source_id);
create index if not exists idx_translations_reviewed_by on public.translations(reviewed_by);
create unique index if not exists idx_translations_one_primary_per_sense_lang
  on public.translations(sense_id, language_code)
  where is_primary = true;
create unique index if not exists idx_translations_unique_sense_lang_norm
  on public.translations(sense_id, language_code, normalized_text);

drop trigger if exists trg_translations_updated_at on public.translations;
create trigger trg_translations_updated_at
before update on public.translations
for each row execute function public.set_updated_at();

-- ============================================================================
-- 3. PARALLEL CORPUS, GRAMMAR, MORPHOLOGY, PRONUNCIATION, AUDIO & REVIEWS
-- ============================================================================

create table if not exists public.sentences (
  id uuid primary key default gen_random_uuid(),
  language_code text not null references public.languages(code) on delete restrict,
  raw_text text not null,
  canonical_text text not null,
  normalized_search_text text not null,
  script text not null default 'Cyrl',
  dialect_id uuid references public.dialects(id) on delete set null,
  source_id uuid references public.sources(id) on delete set null,
  license_id uuid references public.licenses(id) on delete set null,
  cefr_level text check (cefr_level is null or cefr_level in ('A1', 'A2', 'B1', 'B2')),
  split_bucket text not null default 'unassigned' check (split_bucket in ('train', 'val', 'test', 'unassigned')),
  status public.content_status not null default 'draft',
  change_history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_sentences_lang_status on public.sentences(language_code, status);
create index if not exists idx_sentences_split_bucket on public.sentences(split_bucket, status);
create index if not exists idx_sentences_norm on public.sentences(normalized_search_text);
create index if not exists idx_sentences_dialect_id on public.sentences(dialect_id);
create index if not exists idx_sentences_source_id on public.sentences(source_id);
create index if not exists idx_sentences_license_id on public.sentences(license_id);

drop trigger if exists trg_sentences_updated_at on public.sentences;
create trigger trg_sentences_updated_at
before update on public.sentences
for each row execute function public.set_updated_at();

create table if not exists public.sentence_translations (
  id uuid primary key default gen_random_uuid(),
  source_sentence_id uuid not null references public.sentences(id) on delete cascade,
  target_sentence_id uuid not null references public.sentences(id) on delete cascade,
  alignment_type text not null default 'human_native' check (alignment_type in ('human_native', 'human_linguist', 'course_verified', 'synthetic_unverified')),
  source_id uuid references public.sources(id) on delete set null,
  status public.content_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (source_sentence_id <> target_sentence_id),
  unique (source_sentence_id, target_sentence_id)
);

create index if not exists idx_sent_trans_source on public.sentence_translations(source_sentence_id);
create index if not exists idx_sent_trans_target on public.sentence_translations(target_sentence_id);
create index if not exists idx_sent_trans_source_ref on public.sentence_translations(source_id);

drop trigger if exists trg_sentence_translations_updated_at on public.sentence_translations;
create trigger trg_sentence_translations_updated_at
before update on public.sentence_translations
for each row execute function public.set_updated_at();

create table if not exists public.grammar_rules (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  cefr_level text not null default 'A1' check (cefr_level in ('A1', 'A2', 'B1', 'B2')),
  category text not null,
  title_ru text not null,
  title_az text,
  title_en text,
  explanation_ru text not null,
  explanation_az text,
  explanation_en text,
  pattern_metadata jsonb not null default '{}'::jsonb,
  source_id uuid references public.sources(id) on delete set null,
  status public.content_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_grammar_rules_level_status on public.grammar_rules(cefr_level, status);
create index if not exists idx_grammar_rules_source_id on public.grammar_rules(source_id);

drop trigger if exists trg_grammar_rules_updated_at on public.grammar_rules;
create trigger trg_grammar_rules_updated_at
before update on public.grammar_rules
for each row execute function public.set_updated_at();

create table if not exists public.morphological_annotations (
  id uuid primary key default gen_random_uuid(),
  sentence_id uuid not null references public.sentences(id) on delete cascade,
  token_index integer not null check (token_index >= 0),
  surface_token text not null,
  lexeme_id uuid references public.lexemes(id) on delete set null,
  word_form_id uuid references public.word_forms(id) on delete set null,
  part_of_speech text,
  features jsonb not null default '{}'::jsonb,
  annotator_type text not null default 'rule_engine' check (annotator_type in ('rule_engine', 'linguist', 'native_speaker')),
  status public.content_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (sentence_id, token_index)
);

create index if not exists idx_morph_annot_sentence on public.morphological_annotations(sentence_id);
create index if not exists idx_morph_annot_lexeme on public.morphological_annotations(lexeme_id);
create index if not exists idx_morph_annot_word_form on public.morphological_annotations(word_form_id);

drop trigger if exists trg_morphological_annotations_updated_at on public.morphological_annotations;
create trigger trg_morphological_annotations_updated_at
before update on public.morphological_annotations
for each row execute function public.set_updated_at();

create table if not exists public.pronunciation (
  id uuid primary key default gen_random_uuid(),
  lexeme_id uuid references public.lexemes(id) on delete cascade,
  word_form_id uuid references public.word_forms(id) on delete cascade,
  ipa text not null,
  transcription_ru text,
  transcription_az text,
  transcription_en text,
  dialect_id uuid references public.dialects(id) on delete set null,
  source_id uuid references public.sources(id) on delete set null,
  status public.content_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (lexeme_id is not null or word_form_id is not null)
);

create index if not exists idx_pronunciation_lexeme on public.pronunciation(lexeme_id);
create index if not exists idx_pronunciation_word_form on public.pronunciation(word_form_id);
create index if not exists idx_pronunciation_dialect on public.pronunciation(dialect_id);
create index if not exists idx_pronunciation_source on public.pronunciation(source_id);

drop trigger if exists trg_pronunciation_updated_at on public.pronunciation;
create trigger trg_pronunciation_updated_at
before update on public.pronunciation
for each row execute function public.set_updated_at();

-- Fixed HIGH-02: use ON DELETE CASCADE on parent FKs so deleting a lexeme or sentence
-- never violates the non-null ownership CHECK constraint.
create table if not exists public.audio_assets (
  id uuid primary key default gen_random_uuid(),
  lexeme_id uuid references public.lexemes(id) on delete cascade,
  sentence_id uuid references public.sentences(id) on delete cascade,
  storage_path text not null unique,
  speaker_label text,
  speaker_gender text check (speaker_gender is null or speaker_gender in ('male', 'female', 'unspecified')),
  dialect_id uuid references public.dialects(id) on delete set null,
  duration_ms integer check (duration_ms is null or duration_ms > 0),
  sample_rate_hz integer check (sample_rate_hz is null or sample_rate_hz > 0),
  recording_type text not null default 'native_human' check (recording_type in ('native_human', 'tts_synthetic')),
  license_id uuid references public.licenses(id) on delete set null,
  source_id uuid references public.sources(id) on delete set null,
  status public.content_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (lexeme_id is not null or sentence_id is not null)
);

create index if not exists idx_audio_assets_lexeme on public.audio_assets(lexeme_id);
create index if not exists idx_audio_assets_sentence on public.audio_assets(sentence_id);
create index if not exists idx_audio_assets_dialect on public.audio_assets(dialect_id);
create index if not exists idx_audio_assets_license on public.audio_assets(license_id);
create index if not exists idx_audio_assets_source on public.audio_assets(source_id);

drop trigger if exists trg_audio_assets_updated_at on public.audio_assets;
create trigger trg_audio_assets_updated_at
before update on public.audio_assets
for each row execute function public.set_updated_at();

-- Fixed HIGH-02: nullable reviewer_id with ON DELETE SET NULL so deleting a reviewer
-- from auth.users -> profiles never fails with FK restrict violation.
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('lexeme', 'sense', 'word_form', 'translation', 'sentence', 'sentence_translation', 'grammar_rule', 'pronunciation', 'audio_asset', 'word')),
  entity_id uuid not null,
  reviewer_id uuid references public.profiles(id) on delete set null,
  decision text not null check (decision in ('approved', 'needs_revision', 'rejected', 'native_check_requested')),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_reviews_entity on public.reviews(entity_type, entity_id);
create index if not exists idx_reviews_reviewer on public.reviews(reviewer_id);

-- ============================================================================
-- 4. BACKWARDS-COMPATIBLE ADDITIVE EXTENSIONS & GAMIFICATION INTEGRITY TABLES
-- ============================================================================

alter table public.words
  add column if not exists translation_en text,
  add column if not exists cefr_level text check (cefr_level is null or cefr_level in ('A1', 'A2', 'B1', 'B2')),
  add column if not exists normalized_search_lez text,
  add column if not exists source_id uuid references public.sources(id) on delete set null,
  add column if not exists dialect_id uuid references public.dialects(id) on delete set null;

create index if not exists idx_words_source_id on public.words(source_id);
create index if not exists idx_words_dialect_id on public.words(dialect_id);
create index if not exists idx_words_cefr_level on public.words(cefr_level);
create index if not exists idx_words_normalized_search_lez on public.words(normalized_search_lez);

-- Canonical milestone claims (strictly written by claim_milestone_chest_verified RPC)
-- Canonical key format: chest-u{unitOrder}-after-{requiredCount} (e.g. chest-u1-after-5 .. chest-u11-after-5)
create table if not exists public.user_milestone_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  unit_id uuid references public.units(id) on delete cascade,
  chest_key text not null check (chest_key ~ '^chest-u[1-9][0-9]*-after-[1-9][0-9]*$'),
  xp_awarded integer not null default 25 check (xp_awarded = 25),
  claimed_at timestamptz not null default now(),
  unique (user_id, chest_key)
);

create index if not exists idx_user_milestone_claims_user on public.user_milestone_claims(user_id);
create index if not exists idx_user_milestone_claims_unit on public.user_milestone_claims(unit_id);

-- Server-side daily XP ledger enforcing replay practice XP limits across all isolates
create table if not exists public.user_daily_xp (
  user_id uuid not null references public.profiles(id) on delete cascade,
  activity_date date not null,
  practice_xp integer not null default 0 check (practice_xp >= 0 and practice_xp <= 50),
  total_xp integer not null default 0 check (total_xp >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, activity_date)
);

drop trigger if exists trg_user_daily_xp_updated_at on public.user_daily_xp;
create trigger trg_user_daily_xp_updated_at
before update on public.user_daily_xp
for each row execute function public.set_updated_at();

-- ============================================================================
-- 5. HARDENED PROFILE INTEGRITY TRIGGER (FIXES CRITICAL-02 & HIGH-02)
-- ============================================================================
-- Blocks ALL direct authenticated PostgREST modifications to role, xp, streak_days,
-- and last_active_date. Permits:
--   1. Administrative SQL roles (postgres, supabase_admin)
--   2. service_role JWTs
--   3. Transaction-local trusted mutations set exclusively inside SECURITY DEFINER RPCs
--   4. Authenticated users updating safe preference fields (display_name, avatar_id,
--      pinned_medal_id, interface_locale)
--   5. Admins updating role
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  jwt_role text;
  claims_json text;
  trusted_mutation text;
  is_admin boolean := false;
begin
  -- Resolve PostgREST JWT role across both legacy and modern PostgREST GUCs first
  jwt_role := nullif(current_setting('request.jwt.claim.role', true), '');
  if jwt_role is null then
    claims_json := nullif(current_setting('request.jwt.claims', true), '');
    if claims_json is not null then
      jwt_role := claims_json::jsonb ->> 'role';
    end if;
  end if;

  -- Allow DBA / migration / Supabase SQL Editor administrative sessions ONLY when
  -- session_user (not SECURITY DEFINER current_user) is an admin role and no JWT is active.
  if session_user in ('postgres', 'supabase_admin') and jwt_role is null then
    return new;
  end if;

  -- Allow trusted server-side SECURITY DEFINER RPCs (transaction-local GUC)
  trusted_mutation := current_setting('app.trusted_profile_mutation', true);
  if trusted_mutation = '1' then
    return new;
  end if;

  if jwt_role = 'service_role' then
    return new;
  end if;

  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  ) into is_admin;

  if new.role is distinct from old.role then
    if not is_admin then
      raise exception 'Changing profile role is forbidden.';
    end if;
  end if;

  if not is_admin then
    if new.xp is distinct from old.xp then
      raise exception 'Direct XP modification is forbidden.';
    end if;

    if new.streak_days is distinct from old.streak_days then
      raise exception 'Direct streak modification is forbidden.';
    end if;

    if new.last_active_date is distinct from old.last_active_date then
      raise exception 'Direct last_active_date modification is forbidden.';
    end if;
  end if;

  return new;
end;
$$;

-- ============================================================================
-- 6. SERVER-AUTHORITATIVE SECURITY DEFINER RPCS (CRITICAL-01, CRITICAL-02, HIGH-01)
-- ============================================================================

create or replace function public.normalize_lezgi_answer(p_input text)
returns text
language sql
immutable
set search_path = ''
as $$
  select trim(
    regexp_replace(
      regexp_replace(
        lower(
          regexp_replace(
            coalesce(p_input, ''),
            '[1Iil|ІіӀӏ]',
            'ӏ',
            'g'
          )
        ),
        '[.,!?;:"''«»()\[\]]',
        '',
        'g'
      ),
      '\s+',
      ' ',
      'g'
    )
  );
$$;

create or replace function public.compute_next_streak_server(
  p_current_streak integer,
  p_last_active date,
  p_today date
)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_last_active is null then
    return 1;
  end if;
  if p_last_active >= p_today then
    return greatest(1, coalesce(p_current_streak, 0));
  end if;
  if p_last_active = (p_today - 1) then
    return greatest(1, coalesce(p_current_streak, 0)) + 1;
  end if;
  return 1;
end;
$$;

-- 6.1. Atomic, server-verified milestone chest claim (CRITICAL-01 & CRITICAL-02)
create or replace function public.claim_milestone_chest_verified(
  p_chest_key text
)
returns table (
  xp_awarded integer,
  already_claimed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_match text[];
  v_unit_order integer;
  v_required_count integer;
  v_unit_id uuid;
  v_regular_lessons_count integer;
  v_completed_in_unit integer;
  v_claim_id uuid;
  v_profile public.profiles%rowtype;
  v_today date := (now() at time zone 'UTC')::date;
  v_next_streak integer;
  v_reward constant integer := 25;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: Authentication required.';
  end if;

  if p_chest_key is null or p_chest_key !~ '^chest-u([1-9][0-9]{0,2})-after-([1-9][0-9]{0,2})$' then
    raise exception 'VALIDATION_ERROR: Invalid milestone chest key format.';
  end if;

  v_match := regexp_match(p_chest_key, '^chest-u([1-9][0-9]{0,2})-after-([1-9][0-9]{0,2})$');
  v_unit_order := v_match[1]::integer;
  v_required_count := v_match[2]::integer;

  -- Milestones exist strictly every 5 regular lessons inside a unit with >= 6 regular lessons
  if v_required_count <> 5 then
    raise exception 'VALIDATION_ERROR: Unsupported milestone threshold.';
  end if;

  select u.id
    into v_unit_id
  from public.units u
  where u.order_index = v_unit_order
    and u.status = 'published';

  if v_unit_id is null then
    raise exception 'VALIDATION_ERROR: Unknown course unit for milestone chest.';
  end if;

  select count(*)
    into v_regular_lessons_count
  from public.lessons l
  where l.unit_id = v_unit_id
    and l.status = 'published'
    and l.slug not like '%exam%';

  if v_regular_lessons_count <= v_required_count then
    raise exception 'VALIDATION_ERROR: Unit does not contain this milestone chest.';
  end if;

  -- Serialize concurrent claims and XP updates for this user
  select *
    into v_profile
  from public.profiles
  where id = v_uid
  for update;

  if not found then
    raise exception 'NOT_FOUND: User profile not found.';
  end if;

  -- Verify user completed the required first N regular lessons in THIS specific unit
  select count(*)
    into v_completed_in_unit
  from public.user_progress up
  join public.lessons l on l.id = up.lesson_id
  where up.user_id = v_uid
    and up.status = 'completed'
    and l.unit_id = v_unit_id
    and l.status = 'published'
    and l.order_index between 1 and v_required_count;

  if v_completed_in_unit < v_required_count then
    raise exception 'PREREQUISITE_NOT_MET: Complete the first % lessons in this unit first.', v_required_count;
  end if;

  -- Insert-once atomic claim
  insert into public.user_milestone_claims (user_id, unit_id, chest_key, xp_awarded)
  values (v_uid, v_unit_id, p_chest_key, v_reward)
  on conflict (user_id, chest_key) do nothing
  returning id into v_claim_id;

  if v_claim_id is null then
    return query select 0, true;
    return;
  end if;

  v_next_streak := public.compute_next_streak_server(
    v_profile.streak_days,
    v_profile.last_active_date,
    v_today
  );

  perform set_config('app.trusted_profile_mutation', '1', true);

  update public.profiles
  set xp = xp + v_reward,
      streak_days = v_next_streak,
      last_active_date = greatest(coalesce(last_active_date, v_today), v_today)
  where id = v_uid;

  perform set_config('app.trusted_profile_mutation', '0', true);

  insert into public.user_daily_xp (user_id, activity_date, practice_xp, total_xp)
  values (v_uid, v_today, 0, v_reward)
  on conflict (user_id, activity_date) do update
    set total_xp = public.user_daily_xp.total_xp + v_reward;

  return query select v_reward, false;
end;
$$;

-- 6.2. Atomic, server-graded, sequentially unlocked lesson completion (CRITICAL-02 & HIGH-01)
create or replace function public.complete_lesson_verified(
  p_lesson_slug text,
  p_submissions jsonb
)
returns table (
  xp_awarded integer,
  best_score integer,
  verified_score integer,
  daily_practice_xp_used integer,
  mistake_word_ids uuid[]
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_lesson record;
  v_prev_lesson_id uuid;
  v_profile public.profiles%rowtype;
  v_existing public.user_progress%rowtype;
  v_has_existing boolean := false;
  v_is_first boolean;
  v_within_cooldown boolean := false;
  v_today date := (now() at time zone 'UTC')::date;
  v_daily_practice_cap constant integer := 50;
  v_current_practice_xp integer := 0;
  v_next_practice_xp integer := 0;
  v_xp_earned integer := 0;
  v_raw_replay_xp integer := 0;
  v_total_exercises integer := 0;
  v_clean_count integer := 0;
  v_score integer := 0;
  v_best_score integer := 0;
  v_next_streak integer;
  v_ex record;
  v_sub jsonb;
  v_is_correct boolean;
  v_had_mistake boolean;
  v_expected_pair_count integer;
  v_matched_pair_count integer;
  v_distinct_left_count integer;
  v_mistake_word_ids uuid[] := '{}'::uuid[];
  v_all_word_ids uuid[] := '{}'::uuid[];
  v_wid uuid;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: Authentication required.';
  end if;

  if p_lesson_slug is null or length(trim(p_lesson_slug)) < 2 then
    raise exception 'VALIDATION_ERROR: Invalid lesson slug.';
  end if;

  if p_submissions is null
     or jsonb_typeof(p_submissions) <> 'array'
     or jsonb_array_length(p_submissions) < 1
     or jsonb_array_length(p_submissions) > 40 then
    raise exception 'VALIDATION_ERROR: Verified exercise submissions are required.';
  end if;

  select l.id, l.slug, l.unit_id, l.order_index, u.order_index as unit_order_index
    into v_lesson
  from public.lessons l
  join public.units u on u.id = l.unit_id
  where l.slug = p_lesson_slug
    and l.status = 'published'
    and u.status = 'published';

  if not found then
    raise exception 'NOT_FOUND: Published lesson not found.';
  end if;

  -- Lock profile row first to serialize concurrent completion requests
  select *
    into v_profile
  from public.profiles
  where id = v_uid
  for update;

  if not found then
    raise exception 'NOT_FOUND: User profile not found.';
  end if;

  -- Enforce sequential lesson unlocking server-side
  select l_prev.id
    into v_prev_lesson_id
  from public.lessons l_prev
  join public.units u_prev on u_prev.id = l_prev.unit_id
  where l_prev.status = 'published'
    and u_prev.status = 'published'
    and (
      u_prev.order_index < v_lesson.unit_order_index
      or (u_prev.order_index = v_lesson.unit_order_index and l_prev.order_index < v_lesson.order_index)
    )
  order by u_prev.order_index desc, l_prev.order_index desc
  limit 1;

  if v_prev_lesson_id is not null then
    if not exists (
      select 1
      from public.user_progress up
      where up.user_id = v_uid
        and up.lesson_id = v_prev_lesson_id
        and up.status = 'completed'
    ) then
      raise exception 'LESSON_LOCKED: Complete the previous lesson before submitting this one.';
    end if;
  end if;

  -- Authoritatively grade submissions against published exercises in DB
  for v_ex in
    select e.slug, e.type, e.payload, e.word_id
    from public.exercises e
    where e.lesson_id = v_lesson.id
      and e.status = 'published'
    order by e.order_index asc
  loop
    v_total_exercises := v_total_exercises + 1;
    if v_ex.word_id is not null and not (v_ex.word_id = any(v_all_word_ids)) then
      v_all_word_ids := array_append(v_all_word_ids, v_ex.word_id);
    end if;

    -- Take first valid object submission matching this exercise slug
    select elem
      into v_sub
    from jsonb_array_elements(p_submissions) with ordinality as t(elem, ord)
    where jsonb_typeof(elem) = 'object'
      and elem->>'exerciseSlug' = v_ex.slug
    order by ord asc
    limit 1;

    v_is_correct := false;
    v_had_mistake := false;

    if v_sub is not null then
      v_had_mistake := case
        when jsonb_typeof(v_sub->'hadMistake') = 'boolean' then (v_sub->>'hadMistake')::boolean
        else false
      end;

      if v_ex.type = 'multiple_choice' then
        if (v_sub->>'selectedIndex') ~ '^[0-9]{1,2}$' then
          v_is_correct := ((v_sub->>'selectedIndex')::integer = (v_ex.payload->>'correct_index')::integer);
        end if;

      elsif v_ex.type = 'word_input' then
        if jsonb_typeof(v_sub->'textAnswer') = 'string'
           and jsonb_typeof(v_ex.payload->'accepted_answers') = 'array' then
          v_is_correct := exists (
            select 1
            from jsonb_array_elements_text(v_ex.payload->'accepted_answers') as ans
            where public.normalize_lezgi_answer(ans) <> ''
              and public.normalize_lezgi_answer(ans) = public.normalize_lezgi_answer(v_sub->>'textAnswer')
          );
        end if;

      elsif v_ex.type = 'matching' then
        if jsonb_typeof(v_sub->'matchedPairs') = 'array'
           and jsonb_typeof(v_ex.payload->'pairs') = 'array' then
          v_expected_pair_count := jsonb_array_length(v_ex.payload->'pairs');
          if jsonb_array_length(v_sub->'matchedPairs') = v_expected_pair_count then
            select count(distinct trim(sp->>'left')) filter (where jsonb_typeof(sp) = 'object'),
                   count(*) filter (
                     where jsonb_typeof(sp) = 'object'
                       and exists (
                         select 1
                         from jsonb_array_elements(v_ex.payload->'pairs') as ep
                         where trim(ep->>'left') = trim(sp->>'left')
                           and trim(ep->>'right') = trim(sp->>'right')
                       )
                   )
              into v_distinct_left_count, v_matched_pair_count
            from jsonb_array_elements(v_sub->'matchedPairs') as sp;

            v_is_correct := (v_distinct_left_count = v_expected_pair_count
              and v_matched_pair_count = v_expected_pair_count);
          end if;
        end if;
      end if;
    end if;

    if v_is_correct and not v_had_mistake then
      v_clean_count := v_clean_count + 1;
    elsif v_ex.word_id is not null and not (v_ex.word_id = any(v_mistake_word_ids)) then
      v_mistake_word_ids := array_append(v_mistake_word_ids, v_ex.word_id);
    end if;
  end loop;

  if v_total_exercises > 0 then
    v_score := round((v_clean_count::numeric / v_total_exercises::numeric) * 100)::integer;
  else
    v_score := 0;
  end if;

  -- Check existing progress for cooldown & replay classification
  select *
    into v_existing
  from public.user_progress
  where user_id = v_uid
    and lesson_id = v_lesson.id
  for update;

  v_has_existing := found;
  v_is_first := (not v_has_existing) or (v_existing.status <> 'completed');

  if v_has_existing and v_existing.status = 'completed' and v_existing.updated_at is not null then
    v_within_cooldown := (now() - v_existing.updated_at) < interval '60 seconds';
  end if;

  -- Check daily practice XP ledger (trusted UTC date)
  select coalesce(d.practice_xp, 0)
    into v_current_practice_xp
  from public.user_daily_xp d
  where d.user_id = v_uid
    and d.activity_date = v_today
  for update;

  if not found then
    v_current_practice_xp := 0;
  end if;

  if v_within_cooldown then
    v_xp_earned := 0;
    v_next_practice_xp := v_current_practice_xp;
  elsif v_is_first then
    v_xp_earned := greatest(5, round(v_score * 0.15)::integer);
    v_next_practice_xp := v_current_practice_xp;
  else
    v_raw_replay_xp := greatest(2, least(5, round(v_score * 0.05)::integer));
    v_xp_earned := least(greatest(0, v_daily_practice_cap - v_current_practice_xp), v_raw_replay_xp);
    v_next_practice_xp := v_current_practice_xp + v_xp_earned;
  end if;

  v_best_score := greatest(v_score, coalesce(v_existing.score, 0));

  -- Atomically persist lesson progress
  insert into public.user_progress (
    user_id, lesson_id, status, score, attempts_count, completed_at
  )
  values (
    v_uid, v_lesson.id, 'completed', v_best_score, 1, now()
  )
  on conflict (user_id, lesson_id) do update
    set status = 'completed',
        score = greatest(public.user_progress.score, excluded.score),
        attempts_count = public.user_progress.attempts_count + 1,
        completed_at = now();

  -- Link lesson words to FSRS (insert initial cards for new words)
  if array_length(v_all_word_ids, 1) is not null then
    foreach v_wid in array v_all_word_ids loop
      insert into public.user_word_cards (user_id, word_id)
      values (v_uid, v_wid)
      on conflict (user_id, word_id) do nothing;
    end loop;
  end if;

  -- Prioritize missed words for immediate FSRS review (Rating.Again) outside cooldown spam
  if not v_within_cooldown and array_length(v_mistake_word_ids, 1) is not null then
    foreach v_wid in array v_mistake_word_ids loop
      insert into public.user_word_cards (
        user_id, word_id, state, due, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, last_review
      )
      values (
        v_uid, v_wid, 1, now(), 0.212, 6.4133, 0, 0, 1, 0, now()
      )
      on conflict (user_id, word_id) do update
        set state = case when public.user_word_cards.reps > 0 then 3 else 1 end,
            due = now(),
            stability = greatest(0.1, least(public.user_word_cards.stability, 1.0)),
            difficulty = least(10.0, greatest(1.0, coalesce(public.user_word_cards.difficulty, 5.0) + 0.5)),
            scheduled_days = 0,
            reps = public.user_word_cards.reps + 1,
            lapses = public.user_word_cards.lapses + case when public.user_word_cards.reps > 0 then 1 else 0 end,
            last_review = now();
    end loop;
  end if;

  -- Atomically update profile XP & streak using trusted server UTC date
  if v_xp_earned > 0 then
    v_next_streak := public.compute_next_streak_server(
      v_profile.streak_days,
      v_profile.last_active_date,
      v_today
    );

    perform set_config('app.trusted_profile_mutation', '1', true);

    update public.profiles
    set xp = xp + v_xp_earned,
        streak_days = v_next_streak,
        last_active_date = greatest(coalesce(last_active_date, v_today), v_today)
    where id = v_uid;

    perform set_config('app.trusted_profile_mutation', '0', true);

    insert into public.user_daily_xp (user_id, activity_date, practice_xp, total_xp)
    values (
      v_uid,
      v_today,
      case when v_is_first then 0 else v_xp_earned end,
      v_xp_earned
    )
    on conflict (user_id, activity_date) do update
      set practice_xp = least(
            v_daily_practice_cap,
            public.user_daily_xp.practice_xp + case when v_is_first then 0 else v_xp_earned end
          ),
          total_xp = public.user_daily_xp.total_xp + v_xp_earned;
  end if;

  return query
    select v_xp_earned, v_best_score, v_score, v_next_practice_xp, v_mistake_word_ids;
end;
$$;

-- 6.3. Bounded, server-validated FSRS review RPC (CRITICAL-02)
create or replace function public.record_word_card_review_verified(
  p_word_id uuid,
  p_grade smallint,
  p_state smallint,
  p_due timestamptz,
  p_stability double precision,
  p_difficulty double precision,
  p_scheduled_days integer
)
returns public.user_word_cards
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_existing public.user_word_cards%rowtype;
  v_has_existing boolean := false;
  v_now timestamptz := now();
  v_elapsed_days integer := 0;
  v_next_reps integer;
  v_next_lapses integer;
  v_safe_stability double precision;
  v_safe_difficulty double precision;
  v_safe_scheduled_days integer;
  v_safe_due timestamptz;
  v_max_stability double precision;
  v_result public.user_word_cards%rowtype;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: Authentication required.';
  end if;

  if p_grade not in (1, 2, 3, 4) then
    raise exception 'VALIDATION_ERROR: Invalid FSRS rating grade.';
  end if;

  if p_state not in (0, 1, 2, 3) then
    raise exception 'VALIDATION_ERROR: Invalid FSRS card state.';
  end if;

  if p_stability is null
     or p_stability = 'NaN'::double precision
     or p_stability in ('Infinity'::double precision, '-Infinity'::double precision)
     or p_difficulty is null
     or p_difficulty = 'NaN'::double precision
     or p_difficulty in ('Infinity'::double precision, '-Infinity'::double precision) then
    raise exception 'VALIDATION_ERROR: FSRS stability and difficulty must be finite numbers.';
  end if;

  if not exists (
    select 1 from public.words w
    where w.id = p_word_id
      and w.status = 'published'
  ) then
    raise exception 'NOT_FOUND: Published word not found.';
  end if;

  -- Serialize concurrent reviews (including brand-new cards where no row exists yet)
  perform pg_advisory_xact_lock(
    hashtextextended('srs:' || v_uid::text || ':' || p_word_id::text, 0)
  );

  select *
    into v_existing
  from public.user_word_cards
  where user_id = v_uid
    and word_id = p_word_id
  for update;

  v_has_existing := found;

  -- Prevent rapid review spamming on the same card
  if v_has_existing and v_existing.last_review is not null then
    if (v_now - v_existing.last_review) < interval '3 seconds' then
      raise exception 'RATE_LIMITED: Card was reviewed too recently.';
    end if;
    v_elapsed_days := greatest(
      0,
      round(extract(epoch from (v_now - v_existing.last_review)) / 86400.0)::integer
    );
  end if;

  -- Authoritatively compute reps and lapses server-side
  v_next_reps := coalesce(v_existing.reps, 0) + 1;
  v_next_lapses := coalesce(v_existing.lapses, 0) +
    case when p_grade = 1 and coalesce(v_existing.reps, 0) > 0 then 1 else 0 end;

  -- Enforce strict grade-consistent mathematical bounds on FSRS parameters
  v_max_stability := case
    when not v_has_existing or coalesce(v_existing.stability, 0) <= 0 then 30.0
    else least(36500.0, greatest(30.0, v_existing.stability * 10.0))
  end;

  v_safe_difficulty := greatest(1.0, least(10.0, coalesce(p_difficulty, 5.0)));

  if p_grade = 1 then
    v_safe_stability := greatest(
      0.1,
      least(coalesce(nullif(v_existing.stability, 0), 1.0), greatest(0.1, coalesce(p_stability, 0.5)))
    );
    v_safe_scheduled_days := 0;
    v_safe_due := v_now;
  elsif p_grade = 2 then
    v_safe_stability := greatest(0.1, least(v_max_stability, coalesce(p_stability, 0.5)));
    v_safe_scheduled_days := greatest(
      0,
      least(greatest(7, ceil(v_safe_stability)::integer), coalesce(p_scheduled_days, 0))
    );
    v_safe_due := greatest(
      v_now,
      least(
        v_now + make_interval(days => greatest(1, v_safe_scheduled_days)),
        coalesce(p_due, v_now)
      )
    );
  else
    v_safe_stability := greatest(0.1, least(v_max_stability, coalesce(p_stability, 1.0)));
    v_safe_scheduled_days := greatest(
      1,
      least(
        least(3650, greatest(1, ceil(v_safe_stability * 2.5)::integer)),
        coalesce(p_scheduled_days, 1)
      )
    );
    v_safe_due := greatest(
      v_now + interval '23 hours',
      least(
        v_now + make_interval(days => greatest(1, v_safe_scheduled_days + 1)),
        coalesce(p_due, v_now + interval '1 day')
      )
    );
  end if;

  insert into public.user_word_cards (
    user_id,
    word_id,
    state,
    due,
    stability,
    difficulty,
    elapsed_days,
    scheduled_days,
    reps,
    lapses,
    last_review
  )
  values (
    v_uid,
    p_word_id,
    p_state,
    v_safe_due,
    v_safe_stability,
    v_safe_difficulty,
    v_elapsed_days,
    v_safe_scheduled_days,
    v_next_reps,
    v_next_lapses,
    v_now
  )
  on conflict (user_id, word_id) do update
    set state = excluded.state,
        due = excluded.due,
        stability = excluded.stability,
        difficulty = excluded.difficulty,
        elapsed_days = excluded.elapsed_days,
        scheduled_days = excluded.scheduled_days,
        reps = excluded.reps,
        lapses = excluded.lapses,
        last_review = excluded.last_review
  returning * into v_result;

  return v_result;
end;
$$;

-- ============================================================================
-- 7. ROW LEVEL SECURITY (RLS) — ZERO DUPLICATE SELECT POLICIES, LOCKED WRITES
-- ============================================================================

alter table public.languages enable row level security;
alter table public.dialects enable row level security;
alter table public.licenses enable row level security;
alter table public.sources enable row level security;
alter table public.lexemes enable row level security;
alter table public.senses enable row level security;
alter table public.word_forms enable row level security;
alter table public.translations enable row level security;
alter table public.sentences enable row level security;
alter table public.sentence_translations enable row level security;
alter table public.grammar_rules enable row level security;
alter table public.morphological_annotations enable row level security;
alter table public.pronunciation enable row level security;
alter table public.audio_assets enable row level security;
alter table public.reviews enable row level security;
alter table public.user_milestone_claims enable row level security;
alter table public.user_daily_xp enable row level security;

-- Reference tables: public read; reviewers/admins can manage dialects & sources
drop policy if exists "Public read languages" on public.languages;
create policy "Public read languages" on public.languages for select to anon, authenticated using (true);

drop policy if exists "Public read dialects" on public.dialects;
create policy "Public read dialects" on public.dialects for select to anon, authenticated using (true);

drop policy if exists "Reviewers insert dialects" on public.dialects;
create policy "Reviewers insert dialects" on public.dialects for insert to authenticated
  with check ((select public.is_reviewer_or_admin()));

drop policy if exists "Reviewers update dialects" on public.dialects;
create policy "Reviewers update dialects" on public.dialects for update to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));

drop policy if exists "Public read licenses" on public.licenses;
create policy "Public read licenses" on public.licenses for select to anon, authenticated using (true);

drop policy if exists "Public read sources" on public.sources;
create policy "Public read sources" on public.sources for select to anon, authenticated using (true);

drop policy if exists "Reviewers insert sources" on public.sources;
create policy "Reviewers insert sources" on public.sources for insert to authenticated
  with check ((select public.is_reviewer_or_admin()));

drop policy if exists "Reviewers update sources" on public.sources;
create policy "Reviewers update sources" on public.sources for update to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));

-- Linguistic tables: ONE SELECT policy + separate INSERT/UPDATE/DELETE policies (no duplicate SELECT)
drop policy if exists "Manage lexemes" on public.lexemes;
drop policy if exists "Read published lexemes" on public.lexemes;
create policy "Read published lexemes" on public.lexemes for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));
drop policy if exists "Insert lexemes" on public.lexemes;
create policy "Insert lexemes" on public.lexemes for insert to authenticated
  with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Update lexemes" on public.lexemes;
create policy "Update lexemes" on public.lexemes for update to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Delete lexemes" on public.lexemes;
create policy "Delete lexemes" on public.lexemes for delete to authenticated
  using ((select public.is_reviewer_or_admin()));

drop policy if exists "Manage senses" on public.senses;
drop policy if exists "Read published senses" on public.senses;
create policy "Read published senses" on public.senses for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));
drop policy if exists "Insert senses" on public.senses;
create policy "Insert senses" on public.senses for insert to authenticated
  with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Update senses" on public.senses;
create policy "Update senses" on public.senses for update to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Delete senses" on public.senses;
create policy "Delete senses" on public.senses for delete to authenticated
  using ((select public.is_reviewer_or_admin()));

drop policy if exists "Manage word_forms" on public.word_forms;
drop policy if exists "Read published word_forms" on public.word_forms;
create policy "Read published word_forms" on public.word_forms for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));
drop policy if exists "Insert word_forms" on public.word_forms;
create policy "Insert word_forms" on public.word_forms for insert to authenticated
  with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Update word_forms" on public.word_forms;
create policy "Update word_forms" on public.word_forms for update to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Delete word_forms" on public.word_forms;
create policy "Delete word_forms" on public.word_forms for delete to authenticated
  using ((select public.is_reviewer_or_admin()));

drop policy if exists "Manage translations" on public.translations;
drop policy if exists "Read published translations" on public.translations;
create policy "Read published translations" on public.translations for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));
drop policy if exists "Insert translations" on public.translations;
create policy "Insert translations" on public.translations for insert to authenticated
  with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Update translations" on public.translations;
create policy "Update translations" on public.translations for update to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Delete translations" on public.translations;
create policy "Delete translations" on public.translations for delete to authenticated
  using ((select public.is_reviewer_or_admin()));

drop policy if exists "Manage sentences" on public.sentences;
drop policy if exists "Read published sentences" on public.sentences;
create policy "Read published sentences" on public.sentences for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));
drop policy if exists "Insert sentences" on public.sentences;
create policy "Insert sentences" on public.sentences for insert to authenticated
  with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Update sentences" on public.sentences;
create policy "Update sentences" on public.sentences for update to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Delete sentences" on public.sentences;
create policy "Delete sentences" on public.sentences for delete to authenticated
  using ((select public.is_reviewer_or_admin()));

drop policy if exists "Manage sentence_translations" on public.sentence_translations;
drop policy if exists "Read published sentence_translations" on public.sentence_translations;
create policy "Read published sentence_translations" on public.sentence_translations for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));
drop policy if exists "Insert sentence_translations" on public.sentence_translations;
create policy "Insert sentence_translations" on public.sentence_translations for insert to authenticated
  with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Update sentence_translations" on public.sentence_translations;
create policy "Update sentence_translations" on public.sentence_translations for update to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Delete sentence_translations" on public.sentence_translations;
create policy "Delete sentence_translations" on public.sentence_translations for delete to authenticated
  using ((select public.is_reviewer_or_admin()));

drop policy if exists "Manage grammar_rules" on public.grammar_rules;
drop policy if exists "Read published grammar_rules" on public.grammar_rules;
create policy "Read published grammar_rules" on public.grammar_rules for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));
drop policy if exists "Insert grammar_rules" on public.grammar_rules;
create policy "Insert grammar_rules" on public.grammar_rules for insert to authenticated
  with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Update grammar_rules" on public.grammar_rules;
create policy "Update grammar_rules" on public.grammar_rules for update to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Delete grammar_rules" on public.grammar_rules;
create policy "Delete grammar_rules" on public.grammar_rules for delete to authenticated
  using ((select public.is_reviewer_or_admin()));

drop policy if exists "Manage morphological_annotations" on public.morphological_annotations;
drop policy if exists "Read published morphological_annotations" on public.morphological_annotations;
create policy "Read published morphological_annotations" on public.morphological_annotations for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));
drop policy if exists "Insert morphological_annotations" on public.morphological_annotations;
create policy "Insert morphological_annotations" on public.morphological_annotations for insert to authenticated
  with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Update morphological_annotations" on public.morphological_annotations;
create policy "Update morphological_annotations" on public.morphological_annotations for update to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Delete morphological_annotations" on public.morphological_annotations;
create policy "Delete morphological_annotations" on public.morphological_annotations for delete to authenticated
  using ((select public.is_reviewer_or_admin()));

drop policy if exists "Manage pronunciation" on public.pronunciation;
drop policy if exists "Read published pronunciation" on public.pronunciation;
create policy "Read published pronunciation" on public.pronunciation for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));
drop policy if exists "Insert pronunciation" on public.pronunciation;
create policy "Insert pronunciation" on public.pronunciation for insert to authenticated
  with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Update pronunciation" on public.pronunciation;
create policy "Update pronunciation" on public.pronunciation for update to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Delete pronunciation" on public.pronunciation;
create policy "Delete pronunciation" on public.pronunciation for delete to authenticated
  using ((select public.is_reviewer_or_admin()));

drop policy if exists "Manage audio_assets" on public.audio_assets;
drop policy if exists "Read published audio_assets" on public.audio_assets;
create policy "Read published audio_assets" on public.audio_assets for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));
drop policy if exists "Insert audio_assets" on public.audio_assets;
create policy "Insert audio_assets" on public.audio_assets for insert to authenticated
  with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Update audio_assets" on public.audio_assets;
create policy "Update audio_assets" on public.audio_assets for update to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));
drop policy if exists "Delete audio_assets" on public.audio_assets;
create policy "Delete audio_assets" on public.audio_assets for delete to authenticated
  using ((select public.is_reviewer_or_admin()));

-- Reviews strictly restricted to reviewers & admins
drop policy if exists "Reviewers manage reviews" on public.reviews;
create policy "Reviewers manage reviews" on public.reviews for all to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));

-- Gamification & progress tables: READ-ONLY for authenticated users via RLS;
-- ALL writes must flow through SECURITY DEFINER verified RPCs (CRITICAL-02).
drop policy if exists "Users can insert own progress" on public.user_progress;
drop policy if exists "Users can update own progress" on public.user_progress;
drop policy if exists "Users can insert own word cards" on public.user_word_cards;
drop policy if exists "Users can update own word cards" on public.user_word_cards;

drop policy if exists "Users insert own milestone claims" on public.user_milestone_claims;
drop policy if exists "Users read own milestone claims" on public.user_milestone_claims;
create policy "Users read own milestone claims" on public.user_milestone_claims for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users read own daily xp" on public.user_daily_xp;
create policy "Users read own daily xp" on public.user_daily_xp for select to authenticated
  using ((select auth.uid()) = user_id);

-- ============================================================================
-- 8. GRANTS & PRIVILEGE REVOCATIONS (DEFENSE IN DEPTH FOR CRITICAL-02)
-- ============================================================================

grant all on
  public.languages,
  public.dialects,
  public.licenses,
  public.sources,
  public.lexemes,
  public.senses,
  public.word_forms,
  public.translations,
  public.sentences,
  public.sentence_translations,
  public.grammar_rules,
  public.morphological_annotations,
  public.pronunciation,
  public.audio_assets,
  public.reviews,
  public.user_milestone_claims,
  public.user_daily_xp
to service_role;

grant select on
  public.languages,
  public.dialects,
  public.licenses,
  public.sources,
  public.lexemes,
  public.senses,
  public.word_forms,
  public.translations,
  public.sentences,
  public.sentence_translations,
  public.grammar_rules,
  public.morphological_annotations,
  public.pronunciation,
  public.audio_assets
to anon, authenticated;

grant select, insert, update on
  public.dialects,
  public.sources
to authenticated;

grant select, insert, update, delete on
  public.lexemes,
  public.senses,
  public.word_forms,
  public.translations,
  public.sentences,
  public.sentence_translations,
  public.grammar_rules,
  public.morphological_annotations,
  public.pronunciation,
  public.audio_assets,
  public.reviews
to authenticated;

-- Explicitly revoke direct client DML on protected learning/gamification tables
revoke insert, update, delete on public.user_progress from anon, authenticated;
revoke insert, update, delete on public.user_word_cards from anon, authenticated;
revoke insert, update, delete on public.user_milestone_claims from anon, authenticated;
revoke insert, update, delete on public.user_daily_xp from anon, authenticated;

grant select on public.user_milestone_claims to authenticated;
grant select on public.user_daily_xp to authenticated;

-- Lock down RPC execution strictly to authenticated & service_role
revoke all on function public.claim_milestone_chest_verified(text) from public;
grant execute on function public.claim_milestone_chest_verified(text) to authenticated, service_role;

revoke all on function public.complete_lesson_verified(text, jsonb) from public;
grant execute on function public.complete_lesson_verified(text, jsonb) to authenticated, service_role;

revoke all on function public.record_word_card_review_verified(uuid, smallint, smallint, timestamptz, double precision, double precision, integer) from public;
grant execute on function public.record_word_card_review_verified(uuid, smallint, smallint, timestamptz, double precision, double precision, integer) to authenticated, service_role;
