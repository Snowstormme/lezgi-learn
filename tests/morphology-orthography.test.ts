import { describe, expect, it } from 'vitest';
import {
  buildLezgiPhoneticBreakdown,
  inspectAndNormalizeLezgiText,
} from '@/lib/lezgi-orthography';
import {
  analyzeLezgiSentence,
  analyzeLezgiToken,
} from '@/features/nlp/morphology-engine';

describe('Lezgi Unicode orthography normalizer & morphology engine (P1)', () => {
  it('preserves raw text, normalizes palochka variants, and detects Cyrillic/Latin homoglyphs', () => {
    const res = inspectAndNormalizeLezgiText('к1вал ва чIал');
    expect(res.raw).toBe('к1вал ва чIал');
    expect(res.canonical).toBe('кӀвал ва чӀал');
    expect(res.hadPalochkaSubstitution).toBe(true);
    expect(res.palochkaIssues).toHaveLength(2);
    expect(res.digraphs).toEqual(expect.arrayContaining(['кӀ', 'чӀ']));

    // Genuine Latin homoglyph 'a' mixed into Cyrillic 'салам'
    const mixed = inspectAndNormalizeLezgiText('сaлам');
    expect(mixed.mixedScriptIssues).toHaveLength(1);
    expect(mixed.mixedScriptIssues[0]?.latinChars).toContain('a');
  });

  it('produces grapheme-aware phonetic IPA breakdown prioritizing the 12 Lezgi digraphs', () => {
    const ph = buildLezgiPhoneticBreakdown('кӀвал');
    expect(ph.units.map((u) => u.grapheme)).toEqual(['кӀ', 'в', 'а', 'л']);
    expect(ph.specialSoundsUsed).toContain('КӀ');
    expect(ph.ipaApprox).toContain('kʼ');
  });

  it('analyzes pronouns, irregular plurals, locative cases, and finite verbs accurately', () => {
    const ergPron = analyzeLezgiToken('чна');
    expect(ergPron.partOfSpeech).toBe('pronoun');
    expect(ergPron.grammaticalCase).toBe('ergative');
    expect(ergPron.person).toBe('1pl');

    const verb = analyzeLezgiToken('кӀанзавач');
    expect(verb.partOfSpeech).toBe('verb');
    expect(verb.governsSubjectCase).toBe('dative');
    expect(verb.polarity).toBe('negative');

    const irregPl = analyzeLezgiToken('рухваяр');
    expect(irregPl.lemma).toBe('хва');
    expect(irregPl.number).toBe('plural');

    const loc = analyzeLezgiToken('мектебдиз');
    expect(loc.lemma).toBe('мектеб');
    expect(loc.grammaticalCase).toBe('dative');
  });

  it('catches Ergative, Dative, Palochka, and Numeral-Singular agreement errors in sentences', () => {
    const ergErr = analyzeLezgiSentence('Зун як незва');
    expect(ergErr.diagnostics.some((d) => d.code === 'ERGATIVE_SUBJECT_REQUIRED')).toBe(true);
    expect(ergErr.suggestedCorrection).toBe('За як незва');

    const datErr = analyzeLezgiSentence('Вун яд к1анзава');
    expect(datErr.diagnostics.some((d) => d.code === 'PALOCHKA_SUBSTITUTION')).toBe(true);
    expect(datErr.diagnostics.some((d) => d.code === 'DATIVE_SUBJECT_REQUIRED')).toBe(true);
    expect(datErr.suggestedCorrection).toBe('Ваз яд кӀанзава');

    const numErr = analyzeLezgiSentence('кьве стхаяр');
    expect(numErr.diagnostics.some((d) => d.code === 'NUMERAL_PLURAL_AGREEMENT')).toBe(true);
    expect(numErr.suggestedCorrection).toBe('кьве стха');
  });
});
