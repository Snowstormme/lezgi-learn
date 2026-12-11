-- ============================================================================
-- Lezgi Learn — Migration 0005: Unified Multilingual NLP Database & Security
-- Target: Supabase PostgreSQL 15+
-- Fully additive & backwards-compatible: preserves all v0–v4 tables and data.
-- Supports: Lezgi (lez), Russian (ru), Azerbaijani (az), English (en),
--           provenance, licenses, dialects, morphology, speech assets, and
--           structured native-speaker/linguist peer review.
-- ============================================================================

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
  unique (sentence_id, token_index)
);

create index if not exists idx_morph_annot_sentence on public.morphological_annotations(sentence_id);
create index if not exists idx_morph_annot_lexeme on public.morphological_annotations(lexeme_id);
create index if not exists idx_morph_annot_word_form on public.morphological_annotations(word_form_id);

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
  check (lexeme_id is not null or word_form_id is not null)
);

create index if not exists idx_pronunciation_lexeme on public.pronunciation(lexeme_id);
create index if not exists idx_pronunciation_word_form on public.pronunciation(word_form_id);
create index if not exists idx_pronunciation_dialect on public.pronunciation(dialect_id);
create index if not exists idx_pronunciation_source on public.pronunciation(source_id);

create table if not exists public.audio_assets (
  id uuid primary key default gen_random_uuid(),
  lexeme_id uuid references public.lexemes(id) on delete set null,
  sentence_id uuid references public.sentences(id) on delete set null,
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
  check (lexeme_id is not null or sentence_id is not null)
);

create index if not exists idx_audio_assets_lexeme on public.audio_assets(lexeme_id);
create index if not exists idx_audio_assets_sentence on public.audio_assets(sentence_id);
create index if not exists idx_audio_assets_dialect on public.audio_assets(dialect_id);
create index if not exists idx_audio_assets_license on public.audio_assets(license_id);
create index if not exists idx_audio_assets_source on public.audio_assets(source_id);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('lexeme', 'sense', 'word_form', 'translation', 'sentence', 'sentence_translation', 'grammar_rule', 'pronunciation', 'audio_asset', 'word')),
  entity_id uuid not null,
  reviewer_id uuid not null references public.profiles(id) on delete restrict,
  decision text not null check (decision in ('approved', 'needs_revision', 'rejected', 'native_check_requested')),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_reviews_entity on public.reviews(entity_type, entity_id);
create index if not exists idx_reviews_reviewer on public.reviews(reviewer_id);

-- ============================================================================
-- 4. BACKWARDS-COMPATIBLE ADDITIVE EXTENSIONS TO EXISTING TABLES & SECURITY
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

-- Persistent server-side milestone chest claims (prevents cookie-deletion XP farming)
create table if not exists public.user_milestone_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  chest_key text not null check (chest_key ~ '^chest-(?:u\d+-)?after-\d+$'),
  xp_awarded integer not null default 25 check (xp_awarded >= 0 and xp_awarded <= 50),
  claimed_at timestamptz not null default now(),
  unique (user_id, chest_key)
);

create index if not exists idx_user_milestone_claims_user on public.user_milestone_claims(user_id);

-- Upgrade profile integrity trigger to prevent unbounded client XP/streak spoofing via PostgREST
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  jwt_role text := current_setting('request.jwt.claim.role', true);
  is_admin boolean := false;
begin
  if jwt_role is distinct from 'service_role' then
    select exists (
      select 1 from public.profiles
      where id = (select auth.uid()) and role = 'admin'
    ) into is_admin;

    if not is_admin then
      if new.role is distinct from old.role then
        raise exception 'Changing profile role is forbidden.';
      end if;

      -- Guard against direct client XP spoofing (single legitimate award is <= 50 XP)
      if new.xp < old.xp or (new.xp - old.xp) > 50 then
        raise exception 'Unverified XP modification rejected.';
      end if;

      -- Guard against arbitrary streak jumps (at most +1 per update)
      if new.streak_days > (old.streak_days + 1) then
        raise exception 'Unverified streak modification rejected.';
      end if;
    end if;
  end if;

  return new;
end;
$$;

-- ============================================================================
-- 5. ROW LEVEL SECURITY (RLS) WITH CACHED (select auth.uid())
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

-- Public read-only reference tables (languages, dialects, licenses, sources)
drop policy if exists "Public read languages" on public.languages;
create policy "Public read languages" on public.languages for select to anon, authenticated using (true);

drop policy if exists "Public read dialects" on public.dialects;
create policy "Public read dialects" on public.dialects for select to anon, authenticated using (true);

drop policy if exists "Public read licenses" on public.licenses;
create policy "Public read licenses" on public.licenses for select to anon, authenticated using (true);

drop policy if exists "Public read sources" on public.sources;
create policy "Public read sources" on public.sources for select to anon, authenticated using (true);

-- Published linguistic entities readable by everyone; all statuses managed by reviewers/admins
drop policy if exists "Read published lexemes" on public.lexemes;
create policy "Read published lexemes" on public.lexemes for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));

drop policy if exists "Manage lexemes" on public.lexemes;
create policy "Manage lexemes" on public.lexemes for all to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));

drop policy if exists "Read published senses" on public.senses;
create policy "Read published senses" on public.senses for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));

drop policy if exists "Manage senses" on public.senses;
create policy "Manage senses" on public.senses for all to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));

drop policy if exists "Read published word_forms" on public.word_forms;
create policy "Read published word_forms" on public.word_forms for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));

drop policy if exists "Manage word_forms" on public.word_forms;
create policy "Manage word_forms" on public.word_forms for all to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));

drop policy if exists "Read published translations" on public.translations;
create policy "Read published translations" on public.translations for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));

drop policy if exists "Manage translations" on public.translations;
create policy "Manage translations" on public.translations for all to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));

drop policy if exists "Read published sentences" on public.sentences;
create policy "Read published sentences" on public.sentences for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));

drop policy if exists "Manage sentences" on public.sentences;
create policy "Manage sentences" on public.sentences for all to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));

drop policy if exists "Read published sentence_translations" on public.sentence_translations;
create policy "Read published sentence_translations" on public.sentence_translations for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));

drop policy if exists "Manage sentence_translations" on public.sentence_translations;
create policy "Manage sentence_translations" on public.sentence_translations for all to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));

drop policy if exists "Read published grammar_rules" on public.grammar_rules;
create policy "Read published grammar_rules" on public.grammar_rules for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));

drop policy if exists "Manage grammar_rules" on public.grammar_rules;
create policy "Manage grammar_rules" on public.grammar_rules for all to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));

drop policy if exists "Read published morphological_annotations" on public.morphological_annotations;
create policy "Read published morphological_annotations" on public.morphological_annotations for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));

drop policy if exists "Manage morphological_annotations" on public.morphological_annotations;
create policy "Manage morphological_annotations" on public.morphological_annotations for all to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));

drop policy if exists "Read published pronunciation" on public.pronunciation;
create policy "Read published pronunciation" on public.pronunciation for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));

drop policy if exists "Manage pronunciation" on public.pronunciation;
create policy "Manage pronunciation" on public.pronunciation for all to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));

drop policy if exists "Read published audio_assets" on public.audio_assets;
create policy "Read published audio_assets" on public.audio_assets for select to anon, authenticated
  using (status = 'published' or (select public.is_reviewer_or_admin()));

drop policy if exists "Manage audio_assets" on public.audio_assets;
create policy "Manage audio_assets" on public.audio_assets for all to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));

-- Reviews strictly restricted to reviewers & admins
drop policy if exists "Reviewers manage reviews" on public.reviews;
create policy "Reviewers manage reviews" on public.reviews for all to authenticated
  using ((select public.is_reviewer_or_admin())) with check ((select public.is_reviewer_or_admin()));

-- user_milestone_claims strictly private to each authenticated user (insert-once, no delete/update)
drop policy if exists "Users read own milestone claims" on public.user_milestone_claims;
create policy "Users read own milestone claims" on public.user_milestone_claims for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users insert own milestone claims" on public.user_milestone_claims;
create policy "Users insert own milestone claims" on public.user_milestone_claims for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- ============================================================================
-- 6. GRANTS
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
  public.user_milestone_claims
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

grant select, insert on public.user_milestone_claims to authenticated;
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
