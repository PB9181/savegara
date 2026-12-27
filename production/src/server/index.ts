/**
 * SaveGara API — Cloudflare Workers + Hono.
 * Routes: docs/API_ROUTES.md. Schema: database/schema.sql.
 * Secrets come from Worker bindings, never from this repo.
 * Cron (wrangler.toml [triggers]): webhook delivery retries every 5 min.
 */
import app, { processWebhookRetries } from "./app";
import type { Env } from "./lib";
export type { Env } from "./lib";
export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(processWebhookRetries(env).catch(() => 0));
  },
};
