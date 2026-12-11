import { searchDictionaryUnified } from '@/features/ai/orchestrator';
import {
  apiError,
  apiOk,
  apiOptionsResponse,
  enforceApiRateLimit,
} from '@/lib/api-v1';

export function OPTIONS() {
  return apiOptionsResponse();
}

export async function GET(request: Request) {
  const rate = enforceApiRateLimit(request, 'dict-search', 120, 60_000);
  if (!rate.ok) return rate.response;

  const { searchParams } = new URL(request.url);
  const query = searchParams.get('q')?.trim() ?? undefined;
  const partOfSpeech = searchParams.get('pos')?.trim() ?? undefined;
  const startsWithLetter = searchParams.get('letter')?.trim() ?? undefined;
  const limitRaw = searchParams.get('limit');
  const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 20;

  if (Number.isNaN(limit) || limit < 1 || limit > 100) {
    return apiError(
      'VALIDATION_ERROR',
      'Параметр limit должен быть целым числом от 1 до 100.',
      400,
      rate.rl
    );
  }
  if (query && query.length > 160) {
    return apiError(
      'VALIDATION_ERROR',
      'Параметр q не должен превышать 160 символов.',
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
}
