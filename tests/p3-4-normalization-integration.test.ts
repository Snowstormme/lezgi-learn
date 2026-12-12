import { describe, expect, it } from 'vitest';
import { GET as dictSearchGet } from '@/app/api/v1/dictionary/search/route';
import { POST as translatePost } from '@/app/api/v1/translate/route';
import {
  CANONICAL_PALOCHKA,
  isLezgiAnswerCorrect,
  normalizeLezgiInputForComparison,
  toCanonicalLezgiSearchForm,
} from '@/lib/lezgi-utils';
import { inspectAndNormalizeLezgiText } from '@/lib/lezgi-orthography';
import { normalizeMlText } from '@/features/ai/ml-text';
import { runDatabaseMlTranslation } from '@/features/ai/ml-engine';
import { searchDictionaryUnified } from '@/features/ai/orchestrator';
import { dispatchMcpJsonRpcPayload } from '@/features/mcp/server';
import { buildTutorGroundingContext } from '@/features/ai/tutor-llm';

describe('P3.4: Cross-Layer Text Normalization Integration Audit', () => {
  it('maintains identical canonical U+04C0 search forms across FE, BE, ML, and grading for Lezgi case/NFC/NFD/palochka variants', () => {
    const kvalVariants = ['кӀвал', 'КӀВАЛ', 'КӀвал', 'к\u04CFвал', 'к1вал'];
    const expectedKval = `к${CANONICAL_PALOCHKA}вал`;

    for (const v of kvalVariants) {
      expect(toCanonicalLezgiSearchForm(v)).toBe(expectedKval);
      expect(inspectAndNormalizeLezgiText(v).searchForm).toBe(expectedKval);
      expect(normalizeLezgiInputForComparison(v)).toBe(expectedKval);
      expect(normalizeMlText(v)).toBe(expectedKval);
      expect(isLezgiAnswerCorrect(v, ['кӀвал'])).toBe(true);
      expect(runDatabaseMlTranslation(v, 'lez_to_ru').translatedText).toBe('Дом');
    }

    const nfcYif = 'йиф'.normalize('NFC');
    const nfdYif = 'йиф'.normalize('NFD');
    for (const v of [nfcYif, nfdYif]) {
      expect(toCanonicalLezgiSearchForm(v)).toBe('йиф');
      expect(inspectAndNormalizeLezgiText(v).searchForm).toBe('йиф');
      expect(normalizeLezgiInputForComparison(v)).toBe('йиф');
      expect(normalizeMlText(v)).toBe('йиф');
      expect(isLezgiAnswerCorrect(v, ['йиф'])).toBe(true);
      expect(runDatabaseMlTranslation(v, 'lez_to_ru').translatedText).toBe('Ночь');
    }
  });

  it('preserves English, Azerbaijani, numbers, and mixed-script inputs without false Lezgi substitution across ML, grading, and AI Tutor', () => {
    expect(normalizeMlText('Hello')).toBe('hello');
    expect(normalizeLezgiInputForComparison('Hello')).toBe('hello');
    expect(normalizeMlText('10')).toBe('10');
    expect(normalizeMlText('100')).toBe('100');
    expect(normalizeLezgiInputForComparison('10')).toBe('10');
    expect(normalizeLezgiInputForComparison('100')).toBe('100');

    // Mixed Cyrillic/Latin 'сaлам' (Latin 'a' U+0061) must NOT silently match Cyrillic 'салам'
    expect(isLezgiAnswerCorrect('сaлам', ['салам'])).toBe(false);
    expect(inspectAndNormalizeLezgiText('сaлам').mixedScriptIssues.length).toBe(1);

    // AI Tutor grounding does not throw or corrupt non-Lezgi inputs
    const enTutor = buildTutorGroundingContext('Hello');
    const azTutor = buildTutorGroundingContext('İlkin salam şəhər');
    expect(typeof enTutor.contextBlock).toBe('string');
    expect(typeof azTutor.contextBlock).toBe('string');
    expect(enTutor.contextBlock).not.toContain('heӀӀo');
  });

  it('returns consistent results across REST API, Backend Orchestrator, and MCP for NFC, NFD, uppercase, and palochka queries', async () => {
    const queries = ['кӀвал', 'КӀВАЛ', 'к1вал', 'йиф'.normalize('NFD')];

    for (const q of queries) {
      const beRes = searchDictionaryUnified({ query: q, limit: 5 });

      const apiResp = await dictSearchGet(
        new Request(`http://localhost/api/v1/dictionary/search?q=${encodeURIComponent(q)}&limit=5`)
      );
      expect(apiResp.status).toBe(200);
      const apiJson = (await apiResp.json()) as { ok: boolean; data: { items: unknown[] } };
      expect(apiJson.ok).toBe(true);
      expect(apiJson.data.items.length).toBe(beRes.items.length);

      const mcpRes = dispatchMcpJsonRpcPayload({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'search_lezgi_dictionary', arguments: { query: q, limit: 5 } },
      });
      expect(mcpRes.kind).toBe('response');
      if (mcpRes.kind === 'response' && !Array.isArray(mcpRes.payload) && 'result' in mcpRes.payload) {
        const text = (mcpRes.payload.result as { content: Array<{ text: string }> }).content[0]?.text;
        const parsed = JSON.parse(text ?? '{}') as { items: unknown[] };
        expect(parsed.items.length).toBe(beRes.items.length);
      }
    }

    // REST /api/v1/translate handles NFD 'йиф' identically to NFC 'йиф'
    const nfdTrResp = await translatePost(
      new Request('http://localhost/api/v1/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'йиф'.normalize('NFD'),
          sourceLang: 'lez',
          targetLang: 'ru',
        }),
      })
    );
    expect(nfdTrResp.status).toBe(200);
    const nfdTrJson = (await nfdTrResp.json()) as {
      ok: boolean;
      data: { result: { translatedText: string } };
    };
    expect(nfdTrJson.ok).toBe(true);
    expect(nfdTrJson.data.result.translatedText).toBe('Ночь');
  });
});
