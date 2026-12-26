# SaveGara — Production Codebase (Skeleton)

Save gara! Nepal's deals, coupons & last-minute offers in one app.
Kathmandu Valley first. https://savegara.com

This directory is the start of the production rebuild: the same
functionality, design and UI as the Muse-space prototype, rewritten as
code Silver owns in this GitHub repo and deploys to Cloudflare.
The prototype remains the blueprint; this codebase is built feature by
feature against it and tested end to end (Vendor / Customer / Nexus)
before any traffic moves.

**Status: customer app v1 built.** React/TypeScript/Vite customer shell
(Home/Deals search, categories, filters, deal card/detail, Rewards,
Wallet, Profile tabs, Vendor Portal/Nexus entry placeholders, PWA
manifest) with an API client that falls back to a clearly-labelled
empty state until the Workers API is deployed — no fake deals.
Vendor Portal, Nexus and the API itself are next steps. No secrets
are stored here, and nothing in this directory is deployed yet.

Run locally: `npm install && npm run dev` · Verify: `npm run build`
(typecheck + Vite build).

## Product surfaces

| Surface | Who | Purpose |
| --- | --- | --- |
| Customer app (`src/customer/`) | Customers | Deals home, search/filters, claim + slot booking, Wallet (code/QR), Rewards (Scratch & Win, lucky draw), SaveGara Plus, Ask SaveGara chatbot. Installable PWA first; native app later. |
| Vendor Portal (`src/vendor/`) | Vendors + their staff | Self-service: Today bookings, offers editor, orders, sales / peak–off-peak analytics, money/payouts, business profile, staff/API. Vendors operate their own business. |
| Nexus Super Admin (`src/nexus/`) | Silver / platform team | Governance + exceptions only: onboarding approval, CRM, consolidated analytics, money/payout queue, trust/support, API monitoring, audit log, secure vendor takeover. |

Operating principle: **Vendors operate. The platform governs.
Automation handles repetitive work. Nexus Admin handles exceptions.**

## Architecture

```
                         savegara.com
                              |
                    Cloudflare (DNS, TLS, CDN, WAF)
                              |
        +---------------------+----------------------+
        |                                            |
  Cloudflare Pages                            Cloudflare Workers
  (static PWA shells:                         (API: src/server/,
   customer / vendor / nexus)                  Hono + TypeScript)
                                                     |
                              +----------------------+-------------------+
                              |                      |                   |
                        Cloudflare D1           Cloudflare R2     External providers
                        (SQLite database,       (photos/video,    (SMS OTP, email,
                         database/schema.sql)    documents)        eSewa/Khalti/FonePay,
                                                                   Pathao/inDrive)
```

- **Frontend:** React + TypeScript + Vite, one shell per surface,
  shared components/tokens in `src/shared/`. Customer shell is an
  installable PWA (manifest, icons, offline notice, update notice).
- **API:** Cloudflare Workers with Hono, Zod validation on every input,
  API-first: customer/vendor/nexus all consume the same versioned API
  (`/api/v1/...`, see `docs/API_ROUTES.md`).
- **Database:** Cloudflare D1 (SQLite) to start — lean, cheap, backed
  up, no server to run. All access goes through a repository layer in
  `src/server/db/` so a later move to Postgres (e.g. via Hyperdrive)
  does not rewrite feature code. Money is stored as integer paisa,
  never floats. Timestamps are ISO-8601 UTC text.
- **Files:** Cloudflare R2 for deal photos/video, vendor documents and
  bill uploads. Database stores object keys only, never file bytes.
- **Auth:** Customers — Nepal mobile (98…) or international (+46…)
  with OTP verification; email optional. Vendors/staff — email +
  password (hashed, never plain) with role-based permissions.
  Nexus — owner/team accounts only, every sensitive action audited.
  Sessions are server-side, revocable, httpOnly cookies.
- **Real-time:** In-app notifications table + polling/refresh first
  (claim → vendor Today list, inventory/slot counts, Nexus live feed).
  Push/WhatsApp/SMS are provider integrations added after soft launch.
- **Payments:** Growth-first money flow. Per deal: pay at venue (no
  commission, never invoiced), token via SaveGara, or full prepay via
  SaveGara. Money passes through SaveGara first; commission is kept and
  the vendor balance is released on redemption, then marked paid out.
  Manual verification skeleton first (eSewa/Khalti/FonePay QR/bank
  transaction ID); automatic API checkout only after merchant approval.
- **Secrets:** Never in this repo. Provider keys live in Cloudflare
  secret bindings / environment variables. `.env.example` lists names
  only. API keys issued to vendors are stored hashed, shown once.

## Design

Always-light, trustworthy, Groupon-style: white/soft-grey background,
navy text, SaveGara green primary, orange/gold only for discounts,
urgency and the Grab action. No dark background, no bold Gen Z
palette — deals are money, and money needs trust. Tokens live in
`src/shared/design-tokens.ts` and `src/shared/tokens.css`; every
surface uses them, including in phone dark mode (forced light).

## Repository layout

```
production/
  README.md                  this file
  package.json               scripts + dependencies (not yet installed)
  .env.example               variable names only, no values
  wrangler.example.toml      Cloudflare config template, no secrets
  database/
    schema.sql               full D1/SQLite schema
    README.md                schema conventions + migration plan
  docs/
    API_ROUTES.md            versioned API route list + auth rules
    CLOUDFLARE_DEPLOY.md     deploy runbook (Pages/Workers/D1/R2)
  src/
    customer/                customer PWA shell
    vendor/                  Vendor Portal shell
    nexus/                   Nexus Super Admin shell
    shared/                  design tokens, shared types
    server/                  Workers API (Hono), db repository layer
```

## Build order (after skeleton)

1. Auth + verification (customer OTP test mode, vendor login, Nexus).
2. Vendor onboarding + contract acceptance + Nexus approval.
3. Offers CRUD with go-live checklist, slots/capacity, paused reasons.
4. Customer browse/search/filters, claim flow, Wallet entitlement.
5. Vendor Today/notifications, redemption, money ledger/payout queue.
6. Nexus exceptions/CRM/audit/takeover, chatbot, Plus, rewards.
7. Provider integrations: SMS, email, payment APIs, delivery APIs.
8. Data migration from prototype, E2E test, DNS cutover.

Each step is tested in practice with real accounts before moving on.
