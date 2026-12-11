import readline from 'node:readline';
import { dispatchMcpJsonRpcPayload } from '../features/mcp/server';

/**
 * Local stdio MCP server entrypoint for Claude Desktop, Cursor, and CLI MCP clients.
 * Reuses the exact same backend orchestrator as the web platform and HTTP `/api/mcp`.
 *
 * Run: `npm run mcp:stdio`
 */
const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const parsed = JSON.parse(trimmed);
    const dispatched = dispatchMcpJsonRpcPayload(parsed);
    if (dispatched.kind === 'notification') {
      return;
    }
    process.stdout.write(`${JSON.stringify(dispatched.payload)}\n`);
  } catch {
    process.stdout.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON' },
      })}\n`
    );
  }
});
