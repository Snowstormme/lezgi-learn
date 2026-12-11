import readline from 'node:readline';
import { handleMcpJsonRpcRequest } from '../features/mcp/server';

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
    // Notifications (no id) do not require a JSON-RPC response
    if (parsed && typeof parsed === 'object' && !('id' in parsed)) {
      return;
    }
    const response = handleMcpJsonRpcRequest(parsed);
    process.stdout.write(`${JSON.stringify(response)}\n`);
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
