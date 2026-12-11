import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { POST as postTranslate } from '@/app/api/v1/translate/route';
import { GET as getDictSearch } from '@/app/api/v1/dictionary/search/route';
import { POST as postEvaluate } from '@/app/api/v1/evaluate/route';
import {
  GET as getMcp,
  OPTIONS as optMcp,
  POST as postMcp,
} from '@/app/api/mcp/route';
import {
  checkSplitLeakage,
  computeCorpusBleu4,
  computeCorpusChrfPlusPlus,
} from '@/features/ai/ml-metrics';
import { evaluateAnswerUnified } from '@/features/ai/orchestrator';
import {
  analyzeLezgiSentence,
  analyzeLezgiToken,
} from '@/features/nlp/morphology-engine';
import { inspectAndNormalizeLezgiText } from '@/lib/lezgi-orthography';
import { MAX_JSON_BODY_BYTES } from '@/lib/api-v1';
import { extractClientIp, resetRateLimitBuckets } from '@/lib/rate-limit';

function makeJsonPost(
  url: string,
  body: string,
  extraHeaders: Record<string, string> = {}
): Request {
  return new Request(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'cf-connecting-ip': '198.51.100.42',
      ...extraHeaders,
    },
    body,
  });
}

beforeEach(() => {
  resetRateLimitBuckets();
});

// ============================================================================
// PRIORITY 1 — API SECURITY
// ============================================================================
describe('P1 Priority 1: Public API security (size caps, Content-Type, nesting, IP hygiene)', () => {
  it('rejects oversized (>16 KB) JSON bodies with 413 before parsing', async () => {
    const oversized = JSON.stringify({ text: 'а'.repeat(MAX_JSON_BODY_BYTES + 2000) });

    // With explicit Content-Length
    const resDeclared = await postTranslate(
      makeJsonPost('http://localhost/api/v1/translate', oversized, {
        'Content-Length': String(Buffer.byteLength(oversized, 'utf8')),
      })
    );
    expect(resDeclared.status).toBe(413);
    const bodyDeclared = (await resDeclared.json()) as {
      ok: boolean;
      error: { code: string };
    };
    expect(bodyDeclared.ok).toBe(false);
    expect(bodyDeclared.error.code).toBe('PAYLOAD_TOO_LARGE');

    // Without Content-Length (streaming byte-cap enforcement)
    const resStream = await postTranslate(
      makeJsonPost('http://localhost/api/v1/translate', oversized)
    );
    expect(resStream.status).toBe(413);
  });

  it('rejects non-JSON Content-Type with 415 and malformed JSON with 400', async () => {
    const badCt = await postTranslate(
      new Request('http://localhost/api/v1/translate', {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain',
          'cf-connecting-ip': '198.51.100.42',
        },
        body: '{"text":"привет"}',
      })
    );
    expect(badCt.status).toBe(415);
    expect(((await badCt.json()) as { error: { code: string } }).error.code).toBe(
      'UNSUPPORTED_MEDIA_TYPE'
    );

    const malformed = await postTranslate(
      makeJsonPost('http://localhost/api/v1/translate', '{"text": broken')
    );
    expect(malformed.status).toBe(400);
    expect(((await malformed.json()) as { error: { code: string } }).error.code).toBe(
      'INVALID_JSON'
    );
  });

  it('rejects deeply nested JSON payloads and excessive node-count payloads with 400 before Zod', async () => {
    let deep: Record<string, unknown> = { leaf: 'x' };
    for (let i = 0; i < 18; i++) {
      deep = { nested: deep };
    }
    const deepRes = await postTranslate(
      makeJsonPost('http://localhost/api/v1/translate', JSON.stringify(deep))
    );
    expect(deepRes.status).toBe(400);
    const deepBody = (await deepRes.json()) as { error: { code: string; message: string } };
    expect(deepBody.error.code).toBe('VALIDATION_ERROR');
    expect(deepBody.error.message).toContain('nesting depth');

    const manyNodes = Array.from({ length: 350 }, (_, i) => i);
    const wideRes = await postTranslate(
      makeJsonPost('http://localhost/api/v1/translate', JSON.stringify({ items: manyNodes }))
    );
    expect(wideRes.status).toBe(400);
  });

  it('strictly validates dictionary search query params and prevents token-repetition score inflation', async () => {
    const weirdLimit = await getDictSearch(
      new Request('http://localhost/api/v1/dictionary/search?limit=10abc&q=дом', {
        headers: { 'cf-connecting-ip': '198.51.100.42' },
      })
    );
    expect(weirdLimit.status).toBe(400);

    const longPos = await getDictSearch(
      new Request(`http://localhost/api/v1/dictionary/search?pos=${'a'.repeat(60)}`, {
        headers: { 'cf-connecting-ip': '198.51.100.42' },
      })
    );
    expect(longPos.status).toBe(400);

    // Token-repetition score inflation must be blocked (multiset F1 instead of naive Set filter)
    const rep = evaluateAnswerUnified({
      expectedAnswer: 'зун базардиз физва',
      submittedAnswer: 'зун зун зун зун зун',
    });
    expect(rep.isCorrect).toBe(false);
    expect(rep.score).toBeLessThanOrEqual(25);

    const evalRes = await postEvaluate(
      makeJsonPost(
        'http://localhost/api/v1/evaluate',
        JSON.stringify({
          expectedAnswer: 'зун базардиз физва',
          submittedAnswer: 'зун зун зун зун зун',
        })
      )
    );
    expect(evalRes.status).toBe(200);
    const evalBody = (await evalRes.json()) as { data: { score: number } };
    expect(evalBody.data.score).toBeLessThanOrEqual(25);
  });

  it('sanitizes IP headers so malformed X-Forwarded-For cannot rotate arbitrary rate-limit keys', () => {
    expect(
      extractClientIp(
        new Headers({
          'cf-connecting-ip': '203.0.113.5',
          'x-forwarded-for': '198.51.100.9',
        })
      )
    ).toBe('203.0.113.5');

    expect(
      extractClientIp(new Headers({ 'x-forwarded-for': 'spoofed-arbitrary-key-123' }))
    ).toBe('anonymous');

    expect(
      extractClientIp(new Headers({ 'x-forwarded-for': '198.51.100.9, 10.0.0.1' }))
    ).toBe('198.51.100.9');
  });
});

// ============================================================================
// PRIORITY 2 — MCP PROTOCOL COMPLIANCE
// ============================================================================
describe('P1 Priority 2: MCP 2025-03-26 Streamable HTTP & stdio protocol compliance', () => {
  it('handles initialize, notifications/initialized (202), ping (id:0), null params, invalid params, and batches', async () => {
    // 1. OPTIONS exposes MCP headers
    const optRes = optMcp();
    expect(optRes.status).toBe(204);
    expect(optRes.headers.get('Access-Control-Allow-Headers')).toContain('Mcp-Session-Id');
    expect(optRes.headers.get('Access-Control-Allow-Headers')).toContain('MCP-Protocol-Version');

    // 2. GET with Accept: text/event-stream returns 405 Method Not Allowed per MCP 2025-03-26
    const sseGet = getMcp(
      new Request('http://localhost/api/mcp', {
        method: 'GET',
        headers: { Accept: 'text/event-stream' },
      })
    );
    expect(sseGet.status).toBe(405);
    expect(sseGet.headers.get('Allow')).toContain('POST');
    expect(sseGet.headers.get('Access-Control-Allow-Origin')).toBe('*');

    // 3. initialize handshake
    const initRes = await postMcp(
      makeJsonPost(
        'http://localhost/api/mcp',
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } },
        })
      )
    );
    expect(initRes.status).toBe(200);
    const initBody = (await initRes.json()) as {
      result: { protocolVersion: string; capabilities: { tools: unknown } };
    };
    expect(initBody.result.protocolVersion).toBe('2025-03-26');

    // 4. notifications/initialized -> HTTP 202 Accepted with empty body (no -32601 error!)
    const notifRes = await postMcp(
      makeJsonPost(
        'http://localhost/api/mcp',
        JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })
      )
    );
    expect(notifRes.status).toBe(202);
    expect(await notifRes.text()).toBe('');
    expect(notifRes.headers.get('Access-Control-Allow-Origin')).toBe('*');

    // 5. params: null with id: 0 -> valid 200 preserving id: 0
    const nullParamsRes = await postMcp(
      makeJsonPost(
        'http://localhost/api/mcp',
        JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'tools/list', params: null })
      )
    );
    expect(nullParamsRes.status).toBe(200);
    const nullParamsBody = (await nullParamsRes.json()) as { id: number; result: { tools: unknown[] } };
    expect(nullParamsBody.id).toBe(0);
    expect(nullParamsBody.result.tools).toHaveLength(8);

    // 6. Invalid scalar params -> -32602
    const badParamsRes = await postMcp(
      makeJsonPost(
        'http://localhost/api/mcp',
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: 'not-an-object' })
      )
    );
    expect(badParamsRes.status).toBe(200);
    expect(((await badParamsRes.json()) as { error: { code: number } }).error.code).toBe(-32602);

    // 7. Unsupported method -> -32601
    const unknownMethodRes = await postMcp(
      makeJsonPost(
        'http://localhost/api/mcp',
        JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'resources/list' })
      )
    );
    expect(unknownMethodRes.status).toBe(200);
    expect(((await unknownMethodRes.json()) as { error: { code: number } }).error.code).toBe(-32601);

    // 8. Batch request (mixed requests + notification -> returns array of non-notification responses)
    const batchRes = await postMcp(
      makeJsonPost(
        'http://localhost/api/mcp',
        JSON.stringify([
          { jsonrpc: '2.0', id: 10, method: 'ping' },
          { jsonrpc: '2.0', method: 'notifications/initialized' },
          { jsonrpc: '2.0', id: 11, method: 'tools/list' },
        ])
      )
    );
    expect(batchRes.status).toBe(200);
    const batchBody = (await batchRes.json()) as Array<{ id: number }>;
    expect(batchBody).toHaveLength(2);
    expect(batchBody.map((r) => r.id)).toEqual([10, 11]);

    // 9. All-notification batch -> 202 Accepted
    const notifBatchRes = await postMcp(
      makeJsonPost(
        'http://localhost/api/mcp',
        JSON.stringify([{ jsonrpc: '2.0', method: 'notifications/initialized' }])
      )
    );
    expect(notifBatchRes.status).toBe(202);

    // 10. Invalid JSON -> 400, -32700, WITH CORS header
    const parseErrRes = await postMcp(makeJsonPost('http://localhost/api/mcp', '{broken'));
    expect(parseErrRes.status).toBe(400);
    expect(parseErrRes.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(((await parseErrRes.json()) as { error: { code: number } }).error.code).toBe(-32700);

    // 11. Sanitized Zod tool error (no raw Zod issue array dump)
    const toolErrRes = await postMcp(
      makeJsonPost(
        'http://localhost/api/mcp',
        JSON.stringify({
          jsonrpc: '2.0',
          id: 12,
          method: 'tools/call',
          params: { name: 'translate_to_lezgi', arguments: { text: '' } },
        })
      )
    );
    const toolErrBody = (await toolErrRes.json()) as {
      result: { isError: boolean; content: Array<{ text: string }> };
    };
    expect(toolErrBody.result.isError).toBe(true);
    const parsedErr = JSON.parse(toolErrBody.result.content[0]!.text) as { error: string };
    expect(parsedErr.error).toContain('text:');
    expect(parsedErr.error).not.toContain('"code": "too_small"');
  });

  it('completes a real stdin/stdout JSON-RPC session against scripts/mcp-stdio.ts', async () => {
    const child = spawn('npx', ['tsx', 'scripts/mcp-stdio.ts'], {
      cwd: process.cwd(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const lines: string[] = [];
    const outputDone = new Promise<void>((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`MCP stdio timed out. Received ${lines.length} lines.`));
      }, 15_000);

      child.stdout.on('data', (chunk: Buffer) => {
        buf += chunk.toString('utf8');
        let nl = buf.indexOf('\n');
        while (nl !== -1) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (line) lines.push(line);
          nl = buf.indexOf('\n');
        }
        if (lines.length >= 2) {
          clearTimeout(timer);
          child.kill();
          resolve();
        }
      });

      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    // Send initialize, notification (must emit 0 lines), and ping
    child.stdin.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' })}\n`
    );
    child.stdin.write(
      `${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`
    );
    child.stdin.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' })}\n`
    );
    child.stdin.end();

    await outputDone;

    expect(lines).toHaveLength(2);
    const initResp = JSON.parse(lines[0]!) as { id: number; result: { protocolVersion: string } };
    const pingResp = JSON.parse(lines[1]!) as { id: number; result: Record<string, never> };
    expect(initResp.id).toBe(1);
    expect(initResp.result.protocolVersion).toBe('2025-03-26');
    expect(pingResp.id).toBe(2);
    expect(pingResp.result).toEqual({});
  }, 20_000);
});

// ============================================================================
// PRIORITY 3 — LEZGI MORPHOLOGY INTEGRITY
// ============================================================================
describe('P1 Priority 3: Lezgi morphology integrity (OSV, multi-clause, punctuation, verified vs heuristic)', () => {
  it('preserves valid OSV sentences and multi-clause sentences without corruption', () => {
    const osv1 = analyzeLezgiSentence('Вун заз кӀанзава');
    expect(osv1.diagnostics).toEqual([]);
    expect(osv1.suggestedCorrection).toBeNull();

    const osv2 = analyzeLezgiSentence('Ам за кӀелзава');
    expect(osv2.diagnostics).toEqual([]);
    expect(osv2.suggestedCorrection).toBeNull();

    const multiClause = analyzeLezgiSentence('Зун кӀвале ава, за фу незва.');
    expect(multiClause.diagnostics).toEqual([]);
    expect(multiClause.suggestedCorrection).toBeNull();
  });

  it('preserves punctuation when suggesting corrections and detects reverse case errors', () => {
    const punct1 = analyzeLezgiSentence('Зун як незва.');
    expect(punct1.suggestedCorrection).toBe('За як незва.');

    const punct2 = analyzeLezgiSentence('Вун яд к1анзава?');
    expect(punct2.suggestedCorrection).toBe('Ваз яд кӀанзава?');

    const rev1 = analyzeLezgiSentence('За базардиз физва');
    expect(rev1.diagnostics.some((d) => d.code === 'ABSOLUTIVE_SUBJECT_REQUIRED')).toBe(true);
    expect(rev1.suggestedCorrection).toBe('Зун базардиз физва');

    const rev2 = analyzeLezgiSentence('Заз фу незва');
    expect(rev2.diagnostics.some((d) => d.code === 'ERGATIVE_SUBJECT_REQUIRED')).toBe(true);
    expect(rev2.suggestedCorrection).toBe('За фу незва');
  });

  it('never stamps unattested forms as verified_literary, never rewrites unknown tokens, and catches multi-palochka tokens', () => {
    for (const bogusVerb of ['атазва', 'фина', 'нена', 'чизва']) {
      const tok = analyzeLezgiToken(bogusVerb);
      expect(tok.sourceStatus).toBe('unknown_token');
      expect(tok.affixes.every((a) => a.verificationStatus === 'heuristic_unverified')).toBe(true);
    }

    for (const heuristicNoun of ['кӀвалди', 'ядди', 'ктаблар']) {
      const tok = analyzeLezgiToken(heuristicNoun);
      expect(tok.sourceStatus).toBe('heuristic_inflected_candidate');
      expect(tok.affixes.every((a) => a.verificationStatus === 'heuristic_unverified')).toBe(true);
    }

    // Attested aorist past forms ARE recognized
    const fena = analyzeLezgiToken('фена');
    expect(fena.sourceStatus).toBe('verified_paradigm');
    expect(fena.tenseAspect).toBe('aorist_past');

    // Unknown words are never rewritten
    const unk = analyzeLezgiSentence('Зун хьуьрхьуьр физва');
    expect(unk.unknownTokens).toEqual(['хьуьрхьуьр']);
    expect(unk.suggestedCorrection).toBeNull();

    // Multiple palochka substitutions in a single token are all reported
    const multiPal = inspectAndNormalizeLezgiText('к1ич1');
    expect(multiPal.palochkaIssues).toHaveLength(2);
    expect(multiPal.canonical).toBe('кӀичӀ');
  });
});

// ============================================================================
// PRIORITY 4 — ML EVALUATION METRICS & LEAKAGE
// ============================================================================
describe('P1 Priority 4: ML evaluation (BLEU-4 zero-count fix, case/punct sensitivity, bidirectional leakage)', () => {
  it('does not inflate BLEU-4 with fabricated p_3=1.0 / p_4=1.0 on wrong 2-word pairs', () => {
    const wrong2Word = [
      { reference: 'большая сова', hypothesis: 'большая утка' },
      { reference: 'белый голубь', hypothesis: 'белый ворон' },
    ];
    const bleu = computeCorpusBleu4(wrong2Word);
    expect(bleu).toBeLessThan(40);
    expect(bleu).toBeGreaterThan(0);
  });

  it('preserves meaningful punctuation and case in BLEU-4 and chrF++', () => {
    const exactPunct = [{ reference: 'Вун хуьруьз физвани?', hypothesis: 'Вун хуьруьз физвани?' }];
    const missingPunct = [{ reference: 'Вун хуьруьз физвани?', hypothesis: 'Вун хуьруьз физвани' }];
    const wrongCase = [{ reference: 'Вун хуьруьз физвани?', hypothesis: 'вун хуьруьз физвани?' }];

    expect(computeCorpusBleu4(exactPunct)).toBe(100);
    expect(computeCorpusBleu4(missingPunct)).toBeLessThan(100);
    expect(computeCorpusBleu4(wrongCase)).toBeLessThan(100);
    expect(computeCorpusChrfPlusPlus(missingPunct)).toBeLessThan(100);
    expect(computeCorpusChrfPlusPlus(wrongCase)).toBeLessThan(100);
  });

  it('detects bidirectional RU and LEZ phrase-order near-duplicates and verifies zero leakage in latest-eval-report.json', () => {
    const lezNearDup = checkSplitLeakage(
      [{ ru: 'я люблю горячий чай', lez: 'заз чими чай кӀанзава' }],
      [{ ru: 'мне хочется тёплый напиток', lez: 'чай чими заз кӀанзава' }]
    );
    expect(lezNearDup.nearDuplicateCount).toBe(1);
    expect(lezNearDup.nearDuplicateSamples[0]?.side).toBe('lez');

    const ruNearDup = checkSplitLeakage(
      [{ ru: 'ночь спокойная', lez: 'йиф секин я' }],
      [{ ru: 'спокойная ночь', lez: 'секин йиф' }]
    );
    expect(ruNearDup.nearDuplicateCount).toBe(1);
    expect(ruNearDup.nearDuplicateSamples[0]?.side).toBe('ru');

    const report = JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'content/ml/benchmarks/latest-eval-report.json'),
        'utf8'
      )
    ) as {
      evaluationProtocol: { qualityDisclaimer: string };
      documentGroupedHeldOutRetrieval: {
        dev: { gallerySize: number; leakage: { nearDuplicateCount: number } };
        test: { gallerySize: number; leakage: { nearDuplicateCount: number } };
      };
    };

    expect(report.evaluationProtocol.qualityDisclaimer).toContain('pending_native_review');
    expect(report.documentGroupedHeldOutRetrieval.dev.leakage.nearDuplicateCount).toBe(0);
    expect(report.documentGroupedHeldOutRetrieval.test.leakage.nearDuplicateCount).toBe(0);
    expect(report.documentGroupedHeldOutRetrieval.dev.gallerySize).toBeGreaterThan(1900);
    expect(report.documentGroupedHeldOutRetrieval.test.gallerySize).toBeGreaterThan(1900);
  });
});
