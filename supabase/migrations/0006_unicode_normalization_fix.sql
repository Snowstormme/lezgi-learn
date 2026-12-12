-- ============================================================================
-- Lezgi Learn — Migration 0006: Unicode NFC & Context-Aware Palochka Parity
-- Fixes P3.2 BUG-03 & BUG-04 in SQL `public.normalize_lezgi_answer(text)`:
--   1. Applies Unicode NFC normalization (`normalize(..., NFC)` — PG 13+/15+)
--   2. Replaces lookalike palochka chars ONLY after Lezgi ejective consonants
--      [КкПпТтЦцЧч], preserving digits ("10") and Latin/English/Azerbaijani text
--   3. Preserves canonical U+04C0 Palochka (`Ӏ`) after `lower()` to match
--      TypeScript `normalizeLezgiInputForComparison()` and `toCanonicalLezgiSearchForm()`
-- Backward-compatible, additive `CREATE OR REPLACE FUNCTION` only (zero data loss).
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
        replace(
          lower(
            regexp_replace(
              replace(
                replace(
                  normalize(coalesce(p_input, ''), NFC),
                  chr(769),
                  ''
                ),
                'ӏ',
                'Ӏ'
              ),
              '([КкПпТтЦцЧч])[1Iil|Іі]',
              E'\\1Ӏ',
              'g'
            )
          ),
          'ӏ',
          'Ӏ'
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
