import { NextResponse } from 'next/server';
import type { z } from 'zod';
import {
  checkRateLimit,
  extractClientIp,
  type RateLimitResult,
} from '@/lib/rate-limit';

export const API_V1_VERSION = '1.0.0';

function baseHeaders(rl?: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    'X-API-Version': API_V1_VERSION,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
  if (rl) {
    headers['X-RateLimit-Limit'] = String(rl.limit);
    headers['X-RateLimit-Remaining'] = String(rl.remaining);
    if (!rl.allowed) {
      headers['Retry-After'] = String(rl.retryAfterSec);
    }
  }
  return headers;
}

export function apiOptionsResponse(): NextResponse {
  return new NextResponse(null, { status: 204, headers: baseHeaders() });
}

export function apiOk<T>(data: T, rl?: RateLimitResult, status = 200): NextResponse {
  return NextResponse.json(
    {
      ok: true,
      apiVersion: 'v1',
      data,
    },
    { status, headers: baseHeaders(rl) }
  );
}

export function apiError(
  code: string,
  message: string,
  status: number,
  rl?: RateLimitResult
): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      apiVersion: 'v1',
      error: { code, message },
    },
    { status, headers: baseHeaders(rl) }
  );
}

export function enforceApiRateLimit(
  request: Request,
  bucketPrefix: string,
  limit = 60,
  windowMs = 60_000
): { ok: true; rl: RateLimitResult } | { ok: false; response: NextResponse } {
  const ip = extractClientIp(request.headers);
  const rl = checkRateLimit(`api-v1:${bucketPrefix}:${ip}`, limit, windowMs);
  if (!rl.allowed) {
    return {
      ok: false,
      response: apiError(
        'RATE_LIMITED',
        `Превышен лимит запросов. Повторите через ${rl.retryAfterSec} сек.`,
        429,
        rl
      ),
    };
  }
  return { ok: true, rl };
}

export async function parseValidatedJson<Output, Input = Output>(
  request: Request,
  schema: z.ZodType<Output, z.ZodTypeDef, Input>,
  rl?: RateLimitResult
): Promise<{ ok: true; data: Output } | { ok: false; response: NextResponse }> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      ok: false,
      response: apiError(
        'INVALID_JSON',
        'Тело запроса должно быть валидным JSON.',
        400,
        rl
      ),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      response: apiError(
        'VALIDATION_ERROR',
        first ? `${first.path.join('.') || 'input'}: ${first.message}` : 'Некорректные входные данные.',
        400,
        rl
      ),
    };
  }

  return { ok: true, data: parsed.data };
}
