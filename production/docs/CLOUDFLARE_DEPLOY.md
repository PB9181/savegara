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

1. Copy `wrangler.example.toml` to `wrangler.toml` (git-ignored),
   fill in the D1 database ID after creating it.
2. Create D1 database and R2 bucket in Silver's Cloudflare account.
3. Apply `database/schema.sql` to D1 (local first, then remote).
4. Set provider secrets with `wrangler secret put <NAME>` — never in
   git, never in chat. See `.env.example` for names.
5. Deploy API to a workers.dev test URL; deploy Pages to a
   pages.dev preview. Test Vendor/Customer/Nexus end to end there.
6. Attach custom domains only at cutover, one at a time, keeping the
   coming-soon site and prototype reachable until production is proven.

## Rules

- No secrets in this repo, ever. `.env` and `wrangler.toml` are
  git-ignored; `.env.example` / `wrangler.example.toml` carry names
  and placeholders only.
- Preview first, production second. No DNS change without Silver's
  explicit go-ahead.
- Database changes ship as numbered migrations; back up/export before
  applying to remote.
- Payments/SMS/email/delivery providers stay in manual/test skeleton
  mode until merchant/provider approval is real.
