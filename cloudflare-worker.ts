/**
 * Custom Cloudflare Workers entrypoint wrapping the OpenNext-generated Next.js worker
 * so Cloudflare Workers can bind `AiQuotaDurableObject` (`AI_QUOTA_DO`) alongside
 * the Next.js application handler.
 *
 * Not activated in `wrangler.jsonc` until staging bindings are explicitly approved.
 * To enable on staging, set `"main": "cloudflare-worker.ts"` in `wrangler.jsonc`
 * and configure `AI_QUOTA_DO` + `API_RATE_LIMITER` bindings (see docs/staging-deployment-checklist.md).
 */

import openNextWorker from './.open-next/worker.js';

export { AiQuotaDurableObject } from './lib/strict-ai-quota';

const worker = {
  async fetch(
    request: Request,
    env: Record<string, unknown>,
    ctx: unknown
  ): Promise<Response> {
    return openNextWorker.fetch(request, env, ctx);
  },
};

export default worker;
