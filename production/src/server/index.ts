/**
 * SaveGara API — Cloudflare Workers + Hono.
 * Routes: docs/API_ROUTES.md. Schema: database/schema.sql.
 * Secrets come from Worker bindings, never from this repo.
 * Cron (wrangler.toml [triggers]): webhook delivery retries every 5 min.
 */
import app, { processWebhookRetries } from "./app";
import type { Env } from "./lib";
export type { Env } from "./lib";

/**
 * Hashed build assets (/assets/*) run through the Worker first so a chunk
 * deleted by a newer deploy returns a real 404 — never the SPA fallback
 * index.html with an immutable cache header. That HTML-under-a-JS-URL
 * response poisoned service-worker/HTTP caches and crashed the app in
 * its error boundary after deploys (30 Dec 2026).
 */
export async function fetchAsset(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const gone = () => new Response("asset not found", {
    status: 404,
    headers: { "content-type": "text/plain", "cache-control": "no-store" },
  });
  if (!env.ASSETS) return gone();
  const res = await env.ASSETS.fetch(request);
  const type = res.headers.get("content-type") ?? "";
  const wrongType =
    (url.pathname.endsWith(".js") && !type.includes("javascript")) ||
    (url.pathname.endsWith(".css") && !type.includes("text/css"));
  if (!res.ok || wrongType) return gone();
  return res;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/assets/")) return fetchAsset(request, env);
    return app.fetch(request, env, ctx);
  },
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(processWebhookRetries(env).catch(() => 0));
  },
};
