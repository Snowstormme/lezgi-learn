import { z } from 'zod';
import { analyzeUnified } from '@/features/ai/orchestrator';
import {
  apiOk,
  apiOptionsResponse,
  enforceApiRateLimit,
  parseValidatedJson,
  runApiSafely,
} from '@/lib/api-v1';

const analyzeSchema = z.object({
  text: z.string().trim().min(1).max(600),
});

export function OPTIONS() {
  return apiOptionsResponse();
}

export async function POST(request: Request) {
  const rate = await enforceApiRateLimit(request, 'analyze', 90, 60_000);
  if (!rate.ok) return rate.response;

  return runApiSafely(rate.rl, async () => {
    const parsed = await parseValidatedJson(request, analyzeSchema, rate.rl);
    if (!parsed.ok) return parsed.response;

    return apiOk(analyzeUnified(parsed.data.text), rate.rl);
  });
}
