import { NextResponse } from 'next/server';
import {
  dispatchMcpJsonRpcPayload,
  LEZGI_MCP_TOOLS,
  MCP_PROTOCOL_VERSION,
} from '@/features/mcp/server';
import {
  enforceApiRateLimit,
  MAX_JSON_BODY_BYTES,
  readBoundedJsonBody,
} from '@/lib/api-v1';
import type { RateLimitResult } from '@/lib/rate-limit';

function mcpHeaders(rl?: RateLimitResult, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version',
    ...(extra ?? {}),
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

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: mcpHeaders() });
}

export function GET(request: Request) {
  // Per MCP 2025-03-26 Streamable HTTP spec, stateless servers that do not expose
  // server-initiated SSE streams MUST return 405 Method Not Allowed for SSE requests.
  const accept = request.headers.get('accept') ?? '';
  if (accept.includes('text/event-stream')) {
    return new NextResponse(null, {
      status: 405,
      headers: mcpHeaders(undefined, { Allow: 'POST, OPTIONS' }),
    });
  }

  return NextResponse.json(
    {
      name: 'lezgi-learn-mcp',
      protocolVersion: MCP_PROTOCOL_VERSION,
      transport: 'streamable-http',
      sseSupported: false,
      tools: LEZGI_MCP_TOOLS.map((t) => t.name),
    },
    { status: 200, headers: mcpHeaders() }
  );
}

export async function POST(request: Request) {
  const rate = await enforceApiRateLimit(request, 'mcp', 90, 60_000);
  if (!rate.ok) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32000,
          message: 'Rate limit exceeded. Please retry later.',
        },
      },
      { status: 429, headers: mcpHeaders(rate.response.headers.get('Retry-After') ? {
        allowed: false,
        limit: Number(rate.response.headers.get('X-RateLimit-Limit') ?? 90),
        remaining: 0,
        resetAtMs: Date.now(),
        retryAfterSec: Number(rate.response.headers.get('Retry-After') ?? 60),
      } : undefined) }
    );
  }

  const readRes = await readBoundedJsonBody(request, MAX_JSON_BODY_BYTES);
  if (!readRes.ok) {
    const rpcCode =
      readRes.code === 'INVALID_JSON' ? -32700 : -32600;
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: rpcCode, message: readRes.message },
      },
      { status: readRes.status, headers: mcpHeaders(rate.rl) }
    );
  }

  try {
    const dispatched = dispatchMcpJsonRpcPayload(readRes.data);
    if (dispatched.kind === 'notification') {
      return new NextResponse(null, {
        status: 202,
        headers: mcpHeaders(rate.rl),
      });
    }

    return NextResponse.json(dispatched.payload, {
      status: dispatched.httpStatus,
      headers: mcpHeaders(rate.rl),
    });
  } catch {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32603, message: 'Internal JSON-RPC error' },
      },
      { status: 500, headers: mcpHeaders(rate.rl) }
    );
  }
}
