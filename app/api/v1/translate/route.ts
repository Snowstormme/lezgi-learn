import { z } from 'zod';
import { translateUnified } from '@/features/ai/orchestrator';
import {
  apiError,
  apiOk,
  apiOptionsResponse,
  enforceApiRateLimit,
  parseValidatedJson,
  runApiSafely,
} from '@/lib/api-v1';

const translateSchema = z.object({
  text: z.string().trim().min(1).max(600),
  sourceLang: z.enum(['ru', 'lez', 'az', 'en']).default('ru'),
  targetLang: z.enum(['ru', 'lez', 'az', 'en']).default('lez'),
});

export function OPTIONS() {
  return apiOptionsResponse();
}

export async function POST(request: Request) {
  const rate = await enforceApiRateLimit(request, 'translate', 60, 60_000);
  if (!rate.ok) return rate.response;

  return runApiSafely(rate.rl, async () => {
    const parsed = await parseValidatedJson(request, translateSchema, rate.rl);
    if (!parsed.ok) return parsed.response;

    const out = translateUnified(parsed.data);
    if (!out.supported) {
      return apiError('UNSUPPORTED_DIRECTION', out.notice ?? 'Unsupported language direction', 422, rate.rl);
    }

    return apiOk(out, rate.rl);
  });
}
