import { searchDictionaryUnified } from '@/features/ai/orchestrator';
import {
  apiError,
  apiOk,
  apiOptionsResponse,
  enforceApiRateLimit,
  runApiSafely,
} from '@/lib/api-v1';

export function OPTIONS() {
  return apiOptionsResponse();
}

export async function GET(request: Request) {
  const rate = await enforceApiRateLimit(request, 'dict-search', 120, 60_000);
  if (!rate.ok) return rate.response;

  return runApiSafely(rate.rl, () => {
    const { searchParams } = new URL(request.url);
    const query = searchParams.get('q')?.trim() || undefined;
    const partOfSpeech = searchParams.get('pos')?.trim() || undefined;
    const startsWithLetter = searchParams.get('letter')?.trim() || undefined;
    const limitRaw = searchParams.get('limit')?.trim();

    let limit = 20;
    if (limitRaw !== undefined && limitRaw !== '') {
      if (!/^\d{1,3}$/.test(limitRaw)) {
        return apiError(
          'VALIDATION_ERROR',
          'Параметр limit должен быть целым числом от 1 до 100.',
          400,
          rate.rl
        );
      }
      limit = Number.parseInt(limitRaw, 10);
      if (limit < 1 || limit > 100) {
        return apiError(
          'VALIDATION_ERROR',
          'Параметр limit должен быть целым числом от 1 до 100.',
          400,
          rate.rl
        );
      }
    }

    if (query && query.length > 160) {
      return apiError(
        'VALIDATION_ERROR',
        'Параметр q не должен превышать 160 символов.',
        400,
        rate.rl
      );
    }
    if (partOfSpeech && partOfSpeech.length > 40) {
      return apiError(
        'VALIDATION_ERROR',
        'Параметр pos не должен превышать 40 символов.',
        400,
        rate.rl
      );
    }
    if (startsWithLetter && startsWithLetter.length > 8) {
      return apiError(
        'VALIDATION_ERROR',
        'Параметр letter не должен превышать 8 символов.',
        400,
        rate.rl
      );
    }

    const res = searchDictionaryUnified({
      query,
      partOfSpeech,
      startsWithLetter,
      limit,
    });

    return apiOk(res, rate.rl);
  });
}
