'use server';

import { z } from 'zod';
import type { ActionResult } from '@/features/shared/types';
import { runDatabaseMlTranslation } from './ml-engine';
import type { MlTranslationOutput } from './ml-types';

const mlQuerySchema = z.object({
  queryText: z.string().trim().max(400, 'Максимум 400 символов'),
  direction: z.enum(['ru_to_lez', 'lez_to_ru']),
});

export async function translateWithMlAction(
  input: z.infer<typeof mlQuerySchema>
): Promise<ActionResult<MlTranslationOutput>> {
  const parsed = mlQuerySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Некорректный запрос',
      code: 'VALIDATION_ERROR',
    };
  }

  const output = runDatabaseMlTranslation(parsed.data.queryText, parsed.data.direction);
  return { ok: true, data: output };
}
