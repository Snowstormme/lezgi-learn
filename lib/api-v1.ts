import { NextResponse } from 'next/server';
import type { z } from 'zod';
import {
  extractClientIp,
  type RateLimitResult,
} from '@/lib/rate-limit';
import {
  checkDistributedRateLimit,
  resolveCloudflareRateLimitBindings,
} from '@/lib/distributed-rate-limit';

export const API_V1_VERSION = '1.0.0';
export const MAX_JSON_BODY_BYTES = 16 * 1024; // 16 KB strict cap
export const MAX_JSON_DEPTH = 10;
export const MAX_JSON_NODES = 300;

function baseHeaders(rl?: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    'X-API-Version': API_V1_VERSION,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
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

export async function enforceApiRateLimit(
  request: Request,
  bucketPrefix: string,
  limit = 60,
  windowMs = 60_000
): Promise<{ ok: true; rl: RateLimitResult } | { ok: false; response: NextResponse }> {
  const ip = extractClientIp(request.headers);
  const { cfRateLimitBinding } = await resolveCloudflareRateLimitBindings();
  const rl = await checkDistributedRateLimit({
    key: `api-v1:${bucketPrefix}:${ip}`,
    limit,
    windowMs,
    cfRateLimitBinding,
  });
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

export function isJsonContentType(request: Request): boolean {
  const ct = request.headers.get('content-type');
  if (!ct) return false;
  const mediaType = ct.split(';')[0]?.trim().toLowerCase() ?? '';
  return mediaType === 'application/json' || mediaType.endsWith('+json');
}

/**
 * Verifies JSON nesting depth and total node count to block deeply nested
 * JSON DoS payloads before Zod schema validation.
 */
export function validateJsonStructureBounds(
  value: unknown,
  maxDepth: number = MAX_JSON_DEPTH,
  maxNodes: number = MAX_JSON_NODES
): { ok: true } | { ok: false; reason: string } {
  let nodes = 0;

  function walk(node: unknown, depth: number): string | null {
    if (depth > maxDepth) {
      return `JSON nesting depth exceeds maximum (${maxDepth}).`;
    }
    nodes++;
    if (nodes > maxNodes) {
      return `JSON payload complexity exceeds maximum (${maxNodes} nodes).`;
    }
    if (node === null || typeof node !== 'object') {
      return null;
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        const err = walk(node[i], depth + 1);
        if (err) return err;
      }
      return null;
    }
    for (const val of Object.values(node as Record<string, unknown>)) {
      const err = walk(val, depth + 1);
      if (err) return err;
    }
    return null;
  }

  const err = walk(value, 0);
  return err ? { ok: false, reason: err } : { ok: true };
}

export type BoundedJsonReadResult =
  | { ok: true; data: unknown }
  | { ok: false; code: 'UNSUPPORTED_MEDIA_TYPE' | 'PAYLOAD_TOO_LARGE' | 'INVALID_JSON' | 'VALIDATION_ERROR'; status: number; message: string };

/**
 * Safely reads and parses a JSON request body with:
 * - Strict Content-Type validation (415)
 * - Content-Length pre-check + streaming byte-limit enforcement (413)
 * - JSON syntax validation (400)
 * - Nesting depth & node count validation before Zod (400)
 */
export async function readBoundedJsonBody(
  request: Request,
  maxBytes: number = MAX_JSON_BODY_BYTES
): Promise<BoundedJsonReadResult> {
  if (!isJsonContentType(request)) {
    return {
      ok: false,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      status: 415,
      message: 'Content-Type must be application/json.',
    };
  }

  const contentLengthRaw = request.headers.get('content-length');
  if (contentLengthRaw !== null) {
    const declared = Number.parseInt(contentLengthRaw, 10);
    if (!Number.isNaN(declared) && declared > maxBytes) {
      return {
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        status: 413,
        message: `Request body exceeds maximum allowed size (${maxBytes} bytes).`,
      };
    }
  }

  let rawText = '';
  try {
    if (request.body && typeof request.body.getReader === 'function') {
      const reader = request.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => undefined);
            return {
              ok: false,
              code: 'PAYLOAD_TOO_LARGE',
              status: 413,
              message: `Request body exceeds maximum allowed size (${maxBytes} bytes).`,
            };
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      const merged = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      rawText = new TextDecoder('utf-8', { fatal: false }).decode(merged);
    } else {
      rawText = await request.text();
      const byteLen = new TextEncoder().encode(rawText).byteLength;
      if (byteLen > maxBytes) {
        return {
          ok: false,
          code: 'PAYLOAD_TOO_LARGE',
          status: 413,
          message: `Request body exceeds maximum allowed size (${maxBytes} bytes).`,
        };
      }
    }
  } catch {
    return {
      ok: false,
      code: 'INVALID_JSON',
      status: 400,
      message: 'Failed to read request body.',
    };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      code: 'INVALID_JSON',
      status: 400,
      message: 'Тело запроса должно быть валидным JSON.',
    };
  }

  const bounds = validateJsonStructureBounds(raw);
  if (!bounds.ok) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      status: 400,
      message: bounds.reason,
    };
  }

  return { ok: true, data: raw };
}

export async function parseValidatedJson<T extends z.ZodType>(
  request: Request,
  schema: T,
  rl?: RateLimitResult
): Promise<{ ok: true; data: z.infer<T> } | { ok: false; response: NextResponse }> {
  const readRes = await readBoundedJsonBody(request, MAX_JSON_BODY_BYTES);
  if (!readRes.ok) {
    return {
      ok: false,
      response: apiError(readRes.code, readRes.message, readRes.status, rl),
    };
  }

  const parsed = schema.safeParse(readRes.data);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const field = first?.path.length ? first.path.join('.') : 'input';
    return {
      ok: false,
      response: apiError(
        'VALIDATION_ERROR',
        first ? `${field}: ${first.message}` : 'Некорректные входные данные.',
        400,
        rl
      ),
    };
  }

  return { ok: true, data: parsed.data };
}

/**
 * Wraps an API v1 handler so unexpected errors always return a sanitized JSON envelope
 * with version & CORS headers and never leak stack traces.
 */
export async function runApiSafely(
  rl: RateLimitResult | undefined,
  fn: () => Promise<NextResponse> | NextResponse
): Promise<NextResponse> {
  try {
    return await fn();
  } catch {
    return apiError(
      'INTERNAL_ERROR',
      'Внутренняя ошибка обработки запроса.',
      500,
      rl
    );
  }
}
