import { z } from 'zod';
import { evaluateAnswerUnified } from '@/features/ai/orchestrator';
import {
  apiOk,
  apiOptionsResponse,
  enforceApiRateLimit,
  parseValidatedJson,
  runApiSafely,
} from '@/lib/api-v1';

const evaluateSchema = z.object({
  expectedAnswer: z.string().trim().min(1).max(400),
  submittedAnswer: z.string().trim().min(1).max(400),
  acceptedVariants: z.array(z.string().trim().min(1).max(400)).max(10).optional(),
});

export function OPTIONS() {
  return apiOptionsResponse();
}

export async function POST(request: Request) {
  const rate = await enforceApiRateLimit(request, 'evaluate', 90, 60_000);
  if (!rate.ok) return rate.response;

  return runApiSafely(rate.rl, async () => {
    const parsed = await parseValidatedJson(request, evaluateSchema, rate.rl);
    if (!parsed.ok) return parsed.response;

    return apiOk(evaluateAnswerUnified(parsed.data), rate.rl);
  });
}
