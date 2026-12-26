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

## Nexus owner bootstrap (one-time, 26 Dec 2026)

Production D1 starts with zero `nexus_users`, so nobody can sign in to
Nexus or approve vendors until the first owner is created:

1. Cloudflare dashboard -> Workers & Pages -> `savegara-app-test` ->
   Settings -> Variables and Secrets -> Add -> type **Secret**,
   name `SETUP_TOKEN`, value = a long random string (32+ characters,
   e.g. from a password generator). Save. Never put this value in
   GitHub, chat or email.
2. Redeploy: Deployments -> latest build -> Retry build (secrets need a
   new deployment to take effect).
3. Open `/nexus` on the test URL. It shows "Create Nexus owner"
   (only while no owner exists). Enter name, email, a new 12+
   character password, and the `SETUP_TOKEN` value. Submit — this
   creates the `nexus_super_admin` owner and signs you in.
4. Immediately delete the `SETUP_TOKEN` secret in Cloudflare
   (Settings -> Variables and Secrets) and redeploy. The setup
   endpoint also disables itself permanently (HTTP 409) once an
   owner exists, even if the secret is forgotten — deletion is
   defence in depth.

## Offer photos: URL now, R2 upload next

Why vendors cannot pick a photo file yet: no R2 bucket/binding is
connected, and photos are never stored in D1 (database is for records,
not image files). Interim, shipped: vendor create/edit offer has a
**Photo URL (https)** field with preview; it is validated server-side
(https only), stored in `deals.photo_keys_json` as a one-item JSON
array, and shown on the customer deal card + detail sheet. Clearing
the field removes the photo.

R2 direct upload plan (next step, Silver creates bucket, Brew wires):

1. Cloudflare dashboard -> R2 -> Create bucket `savegara-media`
   (or `npx wrangler r2 bucket create savegara-media`).
2. Add binding to `wrangler.toml` and redeploy:
   ```toml
   [[r2_buckets]]
   binding = "MEDIA"
   bucket_name = "savegara-media"
   ```
3. API: `POST /api/v1/vendor/offers/:id/photo` (vendor session,
   multipart, image/jpeg|png|webp, max 5 MB, magic-byte check) ->
   R2 key `vendors/<vendorId>/deals/<dealId>/<uuid>.<ext>`, stored in
   `photo_keys_json`; `GET /media/<key>` streams from R2 with cache
   headers (or public bucket + custom domain `media.savegara.com`
   later). `mapDeal` then resolves R2 keys to `/media/...` URLs;
   existing https URLs keep working.
4. Vendor UI: file picker + phone camera capture, client resize to
   max 1600px, progress + preview, replace/remove. Nexus moderation:
   flag/remove photo, audit-logged.
