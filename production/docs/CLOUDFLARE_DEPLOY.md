# Cloudflare Deploy Notes

SaveGara already lives on Cloudflare: savegara.com is registered there,
the coming-soon site is deployed from this repo (`website/`), and
app.savegara.com redirects to the prototype app link. Production
cutover replaces the redirect with the real app — only after E2E
testing passes and Silver approves.

## Pieces

| Piece | Cloudflare product | Notes |
| --- | --- | --- |
| Customer PWA, Vendor Portal, Nexus | Pages | Static shells from `src/customer`, `src/vendor`, `src/nexus`; forced-light design |
| API | Workers (`src/server/`) | Hono + TypeScript, `/api/v1/...` |
| Database | D1 | `database/schema.sql`; bindings in wrangler config |
| Photos/video/documents | R2 | Bucket `savegara-media`; DB stores keys only |
| DNS/TLS/CDN/WAF | Cloudflare zone savegara.com | Already in Silver's account |

## Domains (planned)

- `savegara.com` + `www.savegara.com` — customer app (coming-soon until cutover)
- `app.savegara.com` — customer PWA (redirect to prototype until cutover)
- `vendor.savegara.com` — Vendor Portal
- `nexus.savegara.com` — Nexus Super Admin (extra access controls)
- `api.savegara.com` — Workers API

## First-time setup (Brew does, Silver approves)

1. `wrangler.toml` is committed (no secrets in it) with the D1
   binding `DB` -> `savegara-db`
   (id `2d4a6403-ec53-471f-93af-2cbab21cbe6a`), matching
   `c.env.DB` in `src/server`.
2. D1 database `savegara-db` created 26 Dec 2026 in Silver's
   Cloudflare account. R2 bucket still to create.
3. Apply schema to remote D1 once (creates 29 tables; run from
   `production/` with wrangler logged in to Silver's account):
   `npx wrangler d1 execute savegara-db --remote --file=database/schema.sql`
   or `npm run db:migrate:remote`. Verify:
   `npx wrangler d1 execute savegara-db --remote --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"`
   Console alternative: Cloudflare dashboard -> Storage &
   databases -> D1 -> savegara-db -> Console, paste the contents
   of `database/schema.sql`, Execute. Do NOT run
   `database/seed-demo.sql` on remote (local demo only).
   Then redeploy the Worker (Retry build) so the DB binding
   takes effect, and check `/api/v1/health` and `/api/v1/deals`.
4. Set provider secrets with `wrangler secret put <NAME>` — never in
   git, never in chat. See `.env.example` for names.
5. Deploy API to a workers.dev test URL; deploy Pages to a
   pages.dev preview. Test Vendor/Customer/Nexus end to end there.
6. Attach custom domains only at cutover, one at a time, keeping the
   coming-soon site and prototype reachable until production is proven.

## Rules

- No secrets in this repo, ever. `.env` is git-ignored;
  `wrangler.toml` is committed but contains only names/IDs
  (database ID is an identifier, not a credential); provider
  keys go in `wrangler secret put`.
- Preview first, production second. No DNS change without Silver's
  explicit go-ahead.
- Database changes ship as numbered migrations; back up/export before
  applying to remote.
- Payments/SMS/email/delivery providers stay in manual/test skeleton
  mode until merchant/provider approval is real.
