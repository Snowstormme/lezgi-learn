import { z } from 'zod';
import { generateExercisesUnified } from '@/features/ai/orchestrator';
import {
  apiOk,
  apiOptionsResponse,
  enforceApiRateLimit,
  parseValidatedJson,
  runApiSafely,
} from '@/lib/api-v1';

const generateSchema = z.object({
  topic: z.string().trim().max(100).optional(),
  level: z.enum(['A1', 'A2', 'B1', 'B2']).default('A1'),
  count: z.number().int().min(1).max(10).default(3),
  type: z
    .enum(['translate_to_lez', 'translate_to_ru', 'fill_case_or_form'])
    .default('translate_to_lez'),
});

export function OPTIONS() {
  return apiOptionsResponse();
}

export async function POST(request: Request) {
  const rate = await enforceApiRateLimit(request, 'generate', 60, 60_000);
  if (!rate.ok) return rate.response;

  return runApiSafely(rate.rl, async () => {
    const parsed = await parseValidatedJson(request, generateSchema, rate.rl);
    if (!parsed.ok) return parsed.response;

    const exercises = generateExercisesUnified(parsed.data);
    return apiOk({ count: exercises.length, exercises }, rate.rl);
  });
}
