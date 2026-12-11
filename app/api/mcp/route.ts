import { NextResponse } from 'next/server';
import {
  handleMcpJsonRpcRequest,
  LEZGI_MCP_TOOLS,
  MCP_PROTOCOL_VERSION,
} from '@/features/mcp/server';
import { apiOptionsResponse, enforceApiRateLimit } from '@/lib/api-v1';

export function OPTIONS() {
  return apiOptionsResponse();
}

export function GET() {
  return NextResponse.json(
    {
      name: 'lezgi-learn-mcp',
      protocolVersion: MCP_PROTOCOL_VERSION,
      transport: 'streamable-http-jsonrpc',
      tools: LEZGI_MCP_TOOLS.map((t) => t.name),
    },
    {
      headers: {
        'Access-Control-Allow-Origin': '*',
      },
    }
  );
}

export async function POST(request: Request) {
  const rate = enforceApiRateLimit(request, 'mcp', 90, 60_000);
  if (!rate.ok) return rate.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON' },
      },
      { status: 400 }
    );
  }

  const rpcResponse = handleMcpJsonRpcRequest(body);
  return NextResponse.json(rpcResponse, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'X-RateLimit-Limit': String(rate.rl.limit),
      'X-RateLimit-Remaining': String(rate.rl.remaining),
    },
  });
}
