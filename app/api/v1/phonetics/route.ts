import { z } from 'zod';
import { buildLezgiPhoneticBreakdown } from '@/lib/lezgi-orthography';
import {
  apiOk,
  apiOptionsResponse,
  enforceApiRateLimit,
  parseValidatedJson,
  runApiSafely,
} from '@/lib/api-v1';

const phoneticsSchema = z.object({
  text: z.string().trim().min(1).max(400),
});

export function OPTIONS() {
  return apiOptionsResponse();
}

export async function POST(request: Request) {
  const rate = await enforceApiRateLimit(request, 'phonetics', 90, 60_000);
  if (!rate.ok) return rate.response;

  return runApiSafely(rate.rl, async () => {
    const parsed = await parseValidatedJson(request, phoneticsSchema, rate.rl);
    if (!parsed.ok) return parsed.response;

    return apiOk(buildLezgiPhoneticBreakdown(parsed.data.text), rate.rl);
  });
}
