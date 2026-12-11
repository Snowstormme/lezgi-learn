import { z } from 'zod';
import { explainGrammarUnified } from '@/features/ai/orchestrator';
import {
  apiOk,
  apiOptionsResponse,
  enforceApiRateLimit,
  parseValidatedJson,
  runApiSafely,
} from '@/lib/api-v1';

const grammarSchema = z.object({
  query: z.string().trim().min(2).max(400),
});

export function OPTIONS() {
  return apiOptionsResponse();
}

export async function POST(request: Request) {
  const rate = await enforceApiRateLimit(request, 'grammar', 60, 60_000);
  if (!rate.ok) return rate.response;

  return runApiSafely(rate.rl, async () => {
    const parsed = await parseValidatedJson(request, grammarSchema, rate.rl);
    if (!parsed.ok) return parsed.response;

    return apiOk(explainGrammarUnified(parsed.data.query), rate.rl);
  });
}
