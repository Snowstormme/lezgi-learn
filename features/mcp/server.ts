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

const jsonRpcSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string(),
  params: z.record(z.unknown()).optional(),
});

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
        error: err instanceof Error ? err.message : 'Invalid tool arguments',
      },
    };
  }
}

/**
 * Handles standard MCP JSON-RPC 2.0 requests (shared by HTTP `/api/mcp` and stdio CLI `scripts/mcp-stdio.ts`).
 */
export function handleMcpJsonRpcRequest(rawBody: unknown): Record<string, unknown> {
  const parsed = jsonRpcSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' },
    };
  }

  const { id = null, method, params = {} } = parsed.data;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: {
          name: 'lezgi-learn-mcp',
          version: '1.0.0',
        },
      },
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: LEZGI_MCP_TOOLS },
    };
  }

  if (method === 'tools/call') {
    const toolName = typeof params.name === 'string' ? params.name : '';
    const toolArgs =
      params.arguments && typeof params.arguments === 'object'
        ? (params.arguments as Record<string, unknown>)
        : {};
    const out = executeMcpTool(toolName, toolArgs);
    return {
      jsonrpc: '2.0',
      id,
      result: {
        isError: out.isError,
        content: [
          {
            type: 'text',
            text: JSON.stringify(out.data, null, 2),
          },
        ],
      },
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}
