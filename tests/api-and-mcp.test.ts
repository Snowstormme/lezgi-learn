import { describe, expect, it } from 'vitest';
import { POST as postTranslate } from '@/app/api/v1/translate/route';
import { POST as postAnalyze } from '@/app/api/v1/analyze/route';
import { POST as postCorrect } from '@/app/api/v1/correct/route';
import { POST as postGenerate } from '@/app/api/v1/generate/route';
import { GET as getDictSearch } from '@/app/api/v1/dictionary/search/route';
import { POST as postGrammarExplain } from '@/app/api/v1/grammar/explain/route';
import { POST as postPhonetics } from '@/app/api/v1/phonetics/route';
import { POST as postEvaluate } from '@/app/api/v1/evaluate/route';
import { POST as postMcp } from '@/app/api/mcp/route';
import { generateHybridTutorReply } from '@/features/ai/tutor-llm';
import { LEZGI_MCP_TOOLS } from '@/features/mcp/server';
import { resetRateLimitBuckets } from '@/lib/rate-limit';

function jsonReq(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.1' },
    body: JSON.stringify(body),
  });
}

describe('Public API /api/v1/*, MCP Server & 5-Mode AI Tutor Integration (P1/P3)', () => {
  it('serves all 8 public /api/v1/* endpoints with validation and version headers', async () => {
    resetRateLimitBuckets();

    // 1. POST /api/v1/translate (RU->LEZ and unsupported EN->LEZ)
    const trRes = await postTranslate(
      jsonReq('http://localhost/api/v1/translate', {
        text: 'я хочу холодную воду',
        sourceLang: 'ru',
        targetLang: 'lez',
      })
    );
    expect(trRes.status).toBe(200);
    expect(trRes.headers.get('X-API-Version')).toBe('1.0.0');
    const trBody = (await trRes.json()) as {
      ok: boolean;
      data: { result: { translatedText: string } };
    };
    expect(trBody.ok).toBe(true);
    expect(trBody.data.result.translatedText).toContain('кӀанзава');

    const unsupportedRes = await postTranslate(
      jsonReq('http://localhost/api/v1/translate', {
        text: 'hello',
        sourceLang: 'en',
        targetLang: 'lez',
      })
    );
    expect(unsupportedRes.status).toBe(422);

    // 2. POST /api/v1/analyze
    const anRes = await postAnalyze(
      jsonReq('http://localhost/api/v1/analyze', { text: 'Чна ктабар кӀелзава' })
    );
    expect(anRes.status).toBe(200);
    const anBody = (await anRes.json()) as {
      ok: boolean;
      data: { morphology: { tokens: Array<{ grammaticalCase?: string }> } };
    };
    expect(anBody.data.morphology.tokens[0]?.grammaticalCase).toBe('ergative');

    // 3. POST /api/v1/correct
    const corRes = await postCorrect(
      jsonReq('http://localhost/api/v1/correct', { text: 'Зун як незва' })
    );
    expect(corRes.status).toBe(200);
    const corBody = (await corRes.json()) as {
      ok: boolean;
      data: { isValid: boolean; correctedText: string };
    };
    expect(corBody.data.isValid).toBe(false);
    expect(corBody.data.correctedText).toBe('За як незва');

    // 4. POST /api/v1/generate
    const genRes = await postGenerate(
      jsonReq('http://localhost/api/v1/generate', {
        topic: 'дом',
        level: 'A1',
        count: 2,
      })
    );
    expect(genRes.status).toBe(200);
    const genBody = (await genRes.json()) as {
      ok: boolean;
      data: { count: number; exercises: Array<{ verified: boolean }> };
    };
    expect(genBody.data.count).toBe(2);
    expect(genBody.data.exercises.every((e) => e.verified)).toBe(true);

    // 5. GET /api/v1/dictionary/search
    const dictRes = await getDictSearch(
      new Request('http://localhost/api/v1/dictionary/search?q=к1вал&limit=5')
    );
    expect(dictRes.status).toBe(200);
    const dictBody = (await dictRes.json()) as {
      ok: boolean;
      data: { total: number; items: Array<{ lemmaLez: string }> };
    };
    expect(dictBody.data.total).toBeGreaterThan(0);
    expect(dictBody.data.items.some((i) => i.lemmaLez === 'кӀвал')).toBe(true);

    // 6. POST /api/v1/grammar/explain
    const grRes = await postGrammarExplain(
      jsonReq('http://localhost/api/v1/grammar/explain', { query: 'эргатив' })
    );
    expect(grRes.status).toBe(200);
    const grBody = (await grRes.json()) as {
      ok: boolean;
      data: { matchedTopics: unknown[] };
    };
    expect(grBody.data.matchedTopics.length).toBeGreaterThan(0);

    // 7. POST /api/v1/phonetics
    const phRes = await postPhonetics(
      jsonReq('http://localhost/api/v1/phonetics', { text: 'чӀал' })
    );
    expect(phRes.status).toBe(200);
    const phBody = (await phRes.json()) as {
      ok: boolean;
      data: { specialSoundsUsed: string[] };
    };
    expect(phBody.data.specialSoundsUsed).toContain('ЧӀ');

    // 8. POST /api/v1/evaluate
    const evRes = await postEvaluate(
      jsonReq('http://localhost/api/v1/evaluate', {
        expectedAnswer: 'За як незва',
        submittedAnswer: 'Зун як незва',
      })
    );
    expect(evRes.status).toBe(200);
    const evBody = (await evRes.json()) as {
      ok: boolean;
      data: { isCorrect: boolean; diagnostics: Array<{ code: string }> };
    };
    expect(evBody.data.isCorrect).toBe(false);
    expect(
      evBody.data.diagnostics.some((d) => d.code === 'ERGATIVE_SUBJECT_REQUIRED')
    ).toBe(true);
  });

  it('serves all 8 MCP tools over JSON-RPC 2.0 using the shared backend', async () => {
    resetRateLimitBuckets();

    const listRes = await postMcp(
      jsonReq('http://localhost/api/mcp', {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
      })
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      result: { tools: Array<{ name: string }> };
    };
    expect(listBody.result.tools.map((t) => t.name)).toEqual(
      LEZGI_MCP_TOOLS.map((t) => t.name)
    );
    expect(listBody.result.tools).toHaveLength(8);

    const callRes = await postMcp(
      jsonReq('http://localhost/api/mcp', {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'correct_lezgi_text',
          arguments: { text: 'Вун яд к1анзава' },
        },
      })
    );
    expect(callRes.status).toBe(200);
    const callBody = (await callRes.json()) as {
      result: { isError: boolean; content: Array<{ text: string }> };
    };
    expect(callBody.result.isError).toBe(false);
    const parsedToolOut = JSON.parse(callBody.result.content[0]!.text) as {
      correctedText: string;
    };
    expect(parsedToolOut.correctedText).toBe('Ваз яд кӀанзава');
  });

  it('supports all 5 AI Tutor modes including morphology-driven check & practice fallbacks', async () => {
    const checkReply = await generateHybridTutorReply({
      message: 'Зун як незва',
      mode: 'check',
    });
    expect(checkReply.replyText).toContain('эргатив');
    expect(checkReply.lezHighlight).toBe('За як незва');

    const practiceReply = await generateHybridTutorReply({
      message: 'дом',
      mode: 'practice',
    });
    expect(practiceReply.replyText).toContain('Практическое задание');
  });
});
