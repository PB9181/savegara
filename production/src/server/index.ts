/**
 * SaveGara API — Cloudflare Workers + Hono.
 * Routes: docs/API_ROUTES.md. Schema: database/schema.sql.
 * Secrets come from Worker bindings, never from this repo.
 */
import app from "./app";
export type { Env } from "./lib";
export default app;
