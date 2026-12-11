import { z } from 'zod';
import {
  analyzeUnified,
  correctUnified,
  evaluateAnswerUnified,
  explainGrammarUnified,
  generateExercisesUnified,
  searchDictionaryUnified,
  translateUnified,
} from '@/features/ai/orchestrator';

export const MCP_PROTOCOL_VERSION = '2025-03-26';

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const LEZGI_MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: 'translate_to_lezgi',
    description:
      'Translate text from Russian (or AZ/EN when corpora are added) into literary Lezgi using the verified Lezgi Learn ML backend.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Source text to translate into Lezgi.' },
        sourceLang: {
          type: 'string',
          enum: ['ru', 'az', 'en'],
          default: 'ru',
        },
      },
      required: ['text'],
    },
  },
  {
    name: 'translate_from_lezgi',
    description:
      'Translate literary Lezgi text into Russian (or AZ/EN when supported) with palochka normalization and SVO reordering.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Lezgi source text.' },
        targetLang: {
          type: 'string',
          enum: ['ru', 'az', 'en'],
          default: 'ru',
        },
      },
      required: ['text'],
    },
  },
  {
    name: 'analyze_lezgi_sentence',
    description:
      'Perform token-level morphological, case, verb TAM, orthography (palochka/homoglyph), and phonetic IPA analysis on Lezgi text.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Lezgi word or sentence to analyze.' },
      },
      required: ['text'],
    },
  },
  {
    name: 'search_lezgi_dictionary',
    description:
      'Search the unified verified Lezgi Learn dictionary by Lezgi lemma, Russian gloss, part of speech, or starting alphabet digraph.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search term in Lezgi or Russian.' },
        partOfSpeech: { type: 'string', description: 'Optional POS filter (noun, verb, adjective, phrase, animal, etc.).' },
        startsWithLetter: { type: 'string', description: 'Optional Lezgi alphabet letter/digraph (e.g. кӀ, гъ, чӀ).' },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 15 },
      },
    },
  },
  {
    name: 'explain_lezgi_grammar',
    description:
      'Retrieve verified Lezgi grammar rules (ergative, dative, locative cases, palochka, numerals, SOV) and optional sentence diagnostics.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Grammar topic or Lezgi example sentence.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'correct_lezgi_text',
    description:
      'Check a Lezgi sentence for orthography (palochka Ӏ, mixed scripts) and grammar errors (ergative/dative subject, numeral agreement, SOV) and propose verified corrections.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Lezgi text to proofread and correct.' },
      },
      required: ['text'],
    },
  },
  {
    name: 'generate_lezgi_exercise',
    description:
      'Generate verified Lezgi learning exercises strictly from the published course dictionary without fabricating vocabulary.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Optional topic keyword (e.g. семья, еда, животные).' },
        level: { type: 'string', enum: ['A1', 'A2', 'B1', 'B2'], default: 'A1' },
        count: { type: 'integer', minimum: 1, maximum: 10, default: 3 },
        type: {
          type: 'string',
          enum: ['translate_to_lez', 'translate_to_ru', 'fill_case_or_form'],
          default: 'translate_to_lez',
        },
      },
    },
  },
  {
    name: 'evaluate_lezgi_answer',
    description:
      'Evaluate a learner answer against an expected Lezgi answer with orthography tolerance and morphological error diagnostics.',
    inputSchema: {
      type: 'object',
      properties: {
        expectedAnswer: { type: 'string' },
        submittedAnswer: { type: 'string' },
        acceptedVariants: { type: 'array', items: { type: 'string' } },
      },
      required: ['expectedAnswer', 'submittedAnswer'],
    },
  },
];

const MAX_MCP_BATCH_SIZE = 20;

const jsonRpcBaseSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string().min(1).max(120),
  params: z.unknown().optional(),
});

function formatSanitizedError(err: unknown): string {
  if (err instanceof z.ZodError) {
    const first = err.issues[0];
    if (!first) return 'Invalid tool arguments.';
    const field = first.path.length ? first.path.join('.') : 'arguments';
    return `${field}: ${first.message}`;
  }
  return 'Invalid tool arguments.';
}

export function executeMcpTool(
  toolName: string,
  args: Record<string, unknown> = {}
): { isError: boolean; data: unknown } {
  try {
    switch (toolName) {
      case 'translate_to_lezgi': {
        const p = z
          .object({
            text: z.string().trim().min(1).max(600),
            sourceLang: z.enum(['ru', 'az', 'en']).default('ru'),
          })
          .parse(args);
        return {
          isError: false,
          data: translateUnified({
            text: p.text,
            sourceLang: p.sourceLang,
            targetLang: 'lez',
          }),
        };
      }
      case 'translate_from_lezgi': {
        const p = z
          .object({
            text: z.string().trim().min(1).max(600),
            targetLang: z.enum(['ru', 'az', 'en']).default('ru'),
          })
          .parse(args);
        return {
          isError: false,
          data: translateUnified({
            text: p.text,
            sourceLang: 'lez',
            targetLang: p.targetLang,
          }),
        };
      }
      case 'analyze_lezgi_sentence': {
        const p = z.object({ text: z.string().trim().min(1).max(600) }).parse(args);
        return { isError: false, data: analyzeUnified(p.text) };
      }
      case 'search_lezgi_dictionary': {
        const p = z
          .object({
            query: z.string().trim().max(160).optional(),
            partOfSpeech: z.string().trim().max(40).optional(),
            startsWithLetter: z.string().trim().max(4).optional(),
            limit: z.number().int().min(1).max(50).default(15),
          })
          .parse(args);
        return { isError: false, data: searchDictionaryUnified(p) };
      }
      case 'explain_lezgi_grammar': {
        const p = z.object({ query: z.string().trim().min(2).max(400) }).parse(args);
        return { isError: false, data: explainGrammarUnified(p.query) };
      }
      case 'correct_lezgi_text': {
        const p = z.object({ text: z.string().trim().min(1).max(600) }).parse(args);
        return { isError: false, data: correctUnified(p.text) };
      }
      case 'generate_lezgi_exercise': {
        const p = z
          .object({
            topic: z.string().trim().max(100).optional(),
            level: z.enum(['A1', 'A2', 'B1', 'B2']).default('A1'),
            count: z.number().int().min(1).max(10).default(3),
            type: z
              .enum(['translate_to_lez', 'translate_to_ru', 'fill_case_or_form'])
              .default('translate_to_lez'),
          })
          .parse(args);
        return { isError: false, data: generateExercisesUnified(p) };
      }
      case 'evaluate_lezgi_answer': {
        const p = z
          .object({
            expectedAnswer: z.string().trim().min(1).max(400),
            submittedAnswer: z.string().trim().min(1).max(400),
            acceptedVariants: z.array(z.string().trim().min(1).max(400)).max(10).optional(),
          })
          .parse(args);
        return { isError: false, data: evaluateAnswerUnified(p) };
      }
      default:
        return { isError: true, data: { error: `Unknown MCP tool: ${toolName}` } };
    }
  } catch (err) {
    return {
      isError: true,
      data: {
        error: formatSanitizedError(err),
      },
    };
  }
}

export type McpDispatchResult =
  | { kind: 'notification' }
  | {
      kind: 'response';
      httpStatus: 200 | 400;
      payload: Record<string, unknown> | Array<Record<string, unknown>>;
    };

function handleSingleJsonRpcMessage(
  rawItem: unknown
): { isNotification: true } | { isNotification: false; isInvalidRequest: boolean; response: Record<string, unknown> } {
  const hasIdKey =
    rawItem !== null &&
    typeof rawItem === 'object' &&
    !Array.isArray(rawItem) &&
    Object.prototype.hasOwnProperty.call(rawItem, 'id');

  const parsed = jsonRpcBaseSchema.safeParse(rawItem);
  if (!parsed.success) {
    return {
      isNotification: false,
      isInvalidRequest: true,
      response: {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' },
      },
    };
  }

  const { id, method, params } = parsed.data;

  // JSON-RPC 2.0 notification (no `id` member): e.g. `notifications/initialized`, `notifications/cancelled`
  if (!hasIdKey) {
    return { isNotification: true };
  }

  const responseId = id === undefined ? null : id;

  // Validate params if present (null or undefined is allowed; scalars/arrays are -32602)
  if (
    params !== undefined &&
    params !== null &&
    (typeof params !== 'object' || Array.isArray(params))
  ) {
    return {
      isNotification: false,
      isInvalidRequest: false,
      response: {
        jsonrpc: '2.0',
        id: responseId,
        error: { code: -32602, message: 'Invalid params: expected object or null' },
      },
    };
  }

  const safeParams =
    params && typeof params === 'object' && !Array.isArray(params)
      ? (params as Record<string, unknown>)
      : {};

  if (method === 'initialize') {
    return {
      isNotification: false,
      isInvalidRequest: false,
      response: {
        jsonrpc: '2.0',
        id: responseId,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: {
            name: 'lezgi-learn-mcp',
            version: '1.0.0',
          },
        },
      },
    };
  }

  if (method === 'ping') {
    return {
      isNotification: false,
      isInvalidRequest: false,
      response: { jsonrpc: '2.0', id: responseId, result: {} },
    };
  }

  if (method === 'tools/list') {
    return {
      isNotification: false,
      isInvalidRequest: false,
      response: {
        jsonrpc: '2.0',
        id: responseId,
        result: { tools: LEZGI_MCP_TOOLS },
      },
    };
  }

  if (method === 'tools/call') {
    if (typeof safeParams.name !== 'string' || !safeParams.name.trim()) {
      return {
        isNotification: false,
        isInvalidRequest: false,
        response: {
          jsonrpc: '2.0',
          id: responseId,
          error: { code: -32602, message: 'Invalid params: tool name is required' },
        },
      };
    }

    if (
      safeParams.arguments !== undefined &&
      safeParams.arguments !== null &&
      (typeof safeParams.arguments !== 'object' || Array.isArray(safeParams.arguments))
    ) {
      return {
        isNotification: false,
        isInvalidRequest: false,
        response: {
          jsonrpc: '2.0',
          id: responseId,
          error: { code: -32602, message: 'Invalid params: tool arguments must be an object' },
        },
      };
    }

    const toolArgs =
      safeParams.arguments && typeof safeParams.arguments === 'object'
        ? (safeParams.arguments as Record<string, unknown>)
        : {};
    const out = executeMcpTool(safeParams.name.trim(), toolArgs);
    return {
      isNotification: false,
      isInvalidRequest: false,
      response: {
        jsonrpc: '2.0',
        id: responseId,
        result: {
          isError: out.isError,
          content: [
            {
              type: 'text',
              text: JSON.stringify(out.data, null, 2),
            },
          ],
        },
      },
    };
  }

  return {
    isNotification: false,
    isInvalidRequest: false,
    response: {
      jsonrpc: '2.0',
      id: responseId,
      error: { code: -32601, message: `Method not found: ${method}` },
    },
  };
}

/**
 * Full MCP 2025-03-26 JSON-RPC 2.0 dispatcher supporting single requests,
 * notifications (`notifications/initialized`, etc.), and bounded JSON-RPC batches.
 */
export function dispatchMcpJsonRpcPayload(rawBody: unknown): McpDispatchResult {
  if (Array.isArray(rawBody)) {
    if (rawBody.length === 0 || rawBody.length > MAX_MCP_BATCH_SIZE) {
      return {
        kind: 'response',
        httpStatus: 400,
        payload: {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32600,
            message:
              rawBody.length === 0
                ? 'Invalid Request: empty JSON-RPC batch'
                : `Invalid Request: batch exceeds maximum size (${MAX_MCP_BATCH_SIZE})`,
          },
        },
      };
    }

    const responses: Array<Record<string, unknown>> = [];
    for (const item of rawBody) {
      const outcome = handleSingleJsonRpcMessage(item);
      if (!outcome.isNotification) {
        responses.push(outcome.response);
      }
    }

    if (responses.length === 0) {
      return { kind: 'notification' };
    }
    return { kind: 'response', httpStatus: 200, payload: responses };
  }

  const outcome = handleSingleJsonRpcMessage(rawBody);
  if (outcome.isNotification) {
    return { kind: 'notification' };
  }
  return {
    kind: 'response',
    httpStatus: outcome.isInvalidRequest ? 400 : 200,
    payload: outcome.response,
  };
}

/**
 * Backwards-compatible single-request helper (used by direct callers/tests).
 */
export function handleMcpJsonRpcRequest(rawBody: unknown): Record<string, unknown> {
  const res = dispatchMcpJsonRpcPayload(rawBody);
  if (res.kind === 'notification') {
    return { jsonrpc: '2.0', id: null, result: {} };
  }
  if (Array.isArray(res.payload)) {
    return res.payload[0] ?? { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  }
  return res.payload;
}
