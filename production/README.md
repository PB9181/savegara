# SaveGara — Production Codebase (Skeleton)

## Booking fee (Nepal)

On a booking-fee deal the customer verifies mobile, pays SaveGara only the locked booking fee, and pays the venue price to the vendor at the premises. SaveGara holds only its commission. That commission is a slice of the vendor’s agreed customer discount, not an extra charge.

Example: agreed discount 25%, SaveGara commission 10%, customer discount 15%. On normal price NPR 1,000 the customer pays NPR 100 to SaveGara and NPR 750 at the venue (NPR 850 total). Venue price = normal × (1 − agreed discount). Booking fee = normal × commission. Customer discount = agreed discount − commission. If commission is greater than the agreed discount, the configuration is rejected.

Admin sets each vendor’s agreed discount and commission in Nexus → Vendors → Manage, and can override both on a specific deal. The vendor sees both rates and cannot edit them. Changing either rate requires the vendor to accept the current pair again before new booking-fee deals go live. Existing claims keep their locked fee. When a vendor creates a deal, or Admin duplicates a deal for that vendor, the current accepted pair is applied automatically and the venue price is computed from the normal price.

Local demo: customer `9812345678` / `demo-customer-password`, deal `[DEMO] Booking-fee massage in Thamel` (normal NPR 1,000, 25% agreed discount, 10% commission, NPR 100 fee, NPR 750 at the venue). Vendor and Nexus demo logins are in `database/seed-demo.sql`. Outside production, OTP returns a test code. Live SMS needs `SMS_API_URL` and `SMS_API_KEY`. Wallet and bank checkout still confirm by transaction ID until merchant APIs are connected.

Live D1 already has the booking-fee schema from `database/migrations/026-booking-fee.sql`. Do not run that ALTER TABLE file again. Run `database/migrations/027-commission-split.sql` once on live D1 before deploying the matching Worker. Fresh local databases use `database/schema.sql`.

Customer Profile lists every issued booking-fee receipt (`GET /api/v1/receipts`). Receipts stay after redeem, cancel, refund due, and refunded. Open a receipt from Profile or Wallet.

A paid booking-fee cancel or vendor decline queues a refund of the locked fee only. Nexus Money lists the fee, receipt, customer, deal, and original payment method. Marking refunded records the manual send and sets `fee_status` to `refunded`. Automatic merchant refunds are not connected.

Admin sets commission per vendor in Nexus → Vendors → Manage (**Save booking-fee split**, `PATCH /api/v1/nexus/vendors/:id/commission`), and per deal with **Save deal override** (`PATCH /api/v1/nexus/offers/:id/fee-split`). A deal override can differ from the vendor default. 10% is not a required standard. Vendors must accept a changed pair before new booking-fee deals. Nexus → Vendors also has **Retire legacy deals** (`POST /api/v1/nexus/offers/retire-legacy`). Unclaimed legacy deals are soft-deleted. Legacy deals with claims, receipts, or payments are paused. Booking-fee deals stay. After the Worker rebuild, run that cleanup if leftover legacy deals still need it. Do not run migrations 026 or 027 again. Nexus Money → Booking-fee ledger lists confirmed receipts and exports CSV. Customer receipts can still be printed, and `GET /api/v1/receipts/:receiptNumber/pdf` downloads a PDF.

Save gara! Nepal's deals, coupons & last-minute offers in one app.
Kathmandu Valley first. https://savegara.com

**Admin operations (27 Dec 2026, migration 018): Nexus Settings → Company profile is the single place for legal name/registration/PAN-VAT/address, support/vendor/finance/grievance contacts, owner and bank/eSewa/Khalti/FonePay (invoices/Plus/footer/support/vendor comms read it; bank/owner private by default). Support tickets auto-triage/assign with SLA, public reply vs internal note and required resolution; guarantee/community/review/deal-report queues have owners/reasons. Customers and Insights are server-filtered/paginated/aggregated for scale. Scratch/wheel odds, prizes, daily budget, sponsor/terms and draw fulfilment are Nexus-controlled. Run migration 018 before deploy.**

**Pending/publish/duplicate clarity (27 Dec 2026, migration 014): stale "Pending Nexus approval" notifications auto-clear once decided (counter = current, notifications = history); vendors may prepare drafts any time but publish only when Nexus-approved AND current agreement signed (locked button + draft reason); Nexus duplicate-to-vendor collapsed with search/status/vendor filters + close; price proof / documents / "website" (= vendor's own page) explained in plain English in vendor + Nexus UI.**

**Admin access + strict Nearby + filter audit (27 Dec 2026, no migration): visible 🔐 Admin link (customer header/mobile/footer/profile + Vendor Portal, /nexus alias /admin); Nearby moved into highlighted homepage section (nav page removed, ?tab=nearby scrolls there), strict radius — unpinned deals hidden unless explicitly shown separately; Top rated explained as verified-redeemed reviews with min-rating filter; filter fixes (search/area widened, ending-soon null-expiry last, sort in URL, clear-all).**

**Vendor laptop pin picker (27 Dec 2026, no migration): Business → Branches → Set pin on map / paste link — search Balaju/area, click the exact shop on the OpenStreetMap embed (drag/zoom), or paste a Google Maps link (incl. maps.app.goo.gl short links resolved server-side), full/short Plus Code, or coordinates. No Google Maps API key/billing; place search local-first with one explicit, cached, Nepal-only Nominatim search tap as fallback.**

**Nepal free-pin addressing + landing fixes (27 Dec 2026, migration 009): GPS pin + ward/tole/landmark + Plus Code, customer saved addresses, Nearby unlocated fallback, category consistency/backfill, deep links, Nexus hidden from public header/footer. No postcode, no paid Maps API (free Google directions links; GOOGLE_MAPS_API_KEY optional later).**

**Design (27 Dec 2026): clean premium identity — indigo #443B78, lavender #B8AED8, lavender-white #F5F3FA, charcoal #29283A, white cards; quiet text navigation with fine lavender underline (no bold filled pills), category icons on solid indigo tiles, lavender discount badge with charcoal text; carousel arrows, View All links, reduced-motion-safe reveal. 70% premium + 20% lifestyle + 10% playful.**

This directory is the start of the production rebuild: the same
functionality, design and UI as the Muse-space prototype, rewritten as
code Silver owns in this GitHub repo and deploys to Cloudflare.
The prototype remains the blueprint; this codebase is built feature by
feature against it and tested end to end (Vendor / Customer / Nexus)
before any traffic moves.

**Status: customer app + API + Vendor Portal/Nexus + R2 photos + Plus/scratch/chat + Batch A delivery, B reviews/alerts/community/cashback, C Nexus CRM/takeover/analytics/support, D vendor analytics/staff/API/Plus-promo/early-access + scratch-card/wheel animation, plus password change (customer/vendor/Nexus), self-service password reset by emailed link via Resend (`RESEND_API_KEY` + `EMAIL_FROM`, docs/EMAIL_PASSWORD_RESET.md; hashed 30-min single-use tokens, generic no-enumeration responses) with Nexus-issued one-time tokens as fallback (migration 005, sole-owner SETUP_TOKEN break-glass) built locally (26 Dec evening). Live app.savegara.com still runs the pre-Batch-A build until upload + Retry build + migrations 002-004. See docs/TOMORROW_REPORT_2026-12-27.md.**

> ⚠️ Before Rewards work on live D1, run `database/migrations/001-rewards.sql` once in D1 Studio (paste → Run dropdown → Run all in sequence). Plus/chat use existing tables. Automatic eSewa/Khalti checkout, SMS/email and AI-model chat are NOT connected yet — Plus payment is manual transaction-ID verification in Nexus, chat is a rule-based live guide. React/TypeScript/Vite
customer shell (Home/Deals search, categories, filters, deal
card/detail with working Grab → signup/login → OTP when required →
claim code, Rewards, real Wallet claims, Profile auth/verification,
Vendor Portal/Nexus entry, PWA manifest) plus a Hono Workers API
(`src/server/`) implementing: health, categories, deals list/detail
with slots, customer signup/login + OTP test mode (code returned
only outside production; production refuses until an SMS/email
provider connects), claim create (verified-mobile gate for token/prepay only;
pay-at-venue claimable by any registered account at any price,
quantity/slot
capacity, one-active-claim, money split) + Wallet, vendor
register (contract acceptance required, pending Nexus approval) /
login / offers / orders / claim-code redeem, in-app notifications,
and Nexus login / overview (KPIs, pending approvals, activity feed) /
vendor approve. Auth: PBKDF2 password hashing, server-side sessions
stored as SHA-256 token hashes, httpOnly cookie + Bearer support.
Zod validation on every input; D1 queries match
`database/schema.sql`. Vendor Portal (`/vendor`: login/register with seven-section contract
acceptance, Bookings + claim-code redeem, Offers create/list/edit
with plain-words paused reasons, Sales from real redemptions only,
Money held/released/paid-out, Business profile) and Nexus Super Admin
(`/nexus`: login, overview KPIs/activity triage/pending approvals with
approve, Vendor CRM list, read-only money/payout queue) are wired to
API v1 in the same always-light design; customer header/footer route
to them. Honest placeholders: peak/off-peak charts, takeover,
mark-paid-out and automatic payouts land later.
No secrets are stored here. Test deploy: savegara-app-test workers.dev
with D1 savegara-db (26 Dec 2026); savegara.com still coming-soon.

Run locally: `npm install && npm run dev` (web) ·
`npm run dev:api` (Workers API, needs local D1) ·
Demo seed (local only, labelled): `npm run db:migrate:local` then
`npm run db:seed:demo:local` · Verify: `npm run build` +
`npm test` (Vitest against in-memory SQLite using the real schema
and demo seed).

## Product surfaces

| Surface | Who | Purpose |
| --- | --- | --- |
| Customer app (`src/customer/`) | Customers | Deals home, search/filters, claim + slot booking, Wallet (code/QR), Rewards (Scratch & Win, lucky draw), SaveGara Plus, Ask SaveGara chatbot. Installable PWA first; native app later. |
| Vendor Portal (`src/vendor/`) | Vendors + their staff | Self-service: Bookings, offers editor, orders, sales / peak–off-peak analytics, money/payouts, business profile, staff/API. Vendors operate their own business. |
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

Premium identity: indigo #443B78 branding/navigation/primary buttons,
lavender-white #F5F3FA background alternating with white cards, indigo for
savings/positive, lavender #B8AED8 sparingly for dividers/accents, lavender #B8AED8 for
promo accents (darker lavender under white text). Flat colour, subtle shadows, occasional indigo
banners/footer — deals are money, and money needs trust. Tokens live in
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

Vendor agreement (growth-first, no binding period, draft for Nepal lawyer review): `docs/VENDOR_AGREEMENT.md`, version in `src/shared/vendor-contract.ts`. Portal shows one-page summary + full agreement with PDF downloads (`public/contracts/`) and digital sign (tick sections + signer; version/hash/date recorded, Nexus shows signer/date). Parity audit: `docs/PARITY_AUDIT_2026-12-27.md`.

Parity batch 1 (27 Dec 2026): vendor slot creation UI, accept/decline
bookings, private customer↔vendor claim messaging, Wallet QR + vendor QR
poster (printable PNG, `/?deal=<id>` deep link), live countdowns, richer
customer filters, Nexus payout mark-paid with method/reference. No D1
migration needed (slots/messages/declined columns already in schema).

Parity batch 2 (27 Dec 2026, **migration `006-parity-batch2.sql` required**):
template offer copywriter (English + Roman Nepali, honestly not an AI model),
multi-photo gallery (max 8, upload appends) + video URL (YouTube/Vimeo/mp4)
with customer gallery/player/share, price-proof attestation + Nexus verify
(price change resets), vendor documents (private R2 upload, Nexus
verify/reject), opening hours/holidays/PAN, payout details AES-GCM encrypted
with `PAYOUT_ENCRYPTION_KEY` Cloudflare secret (32+ chars; without it payout
details are refused, never stored plain; masked everywhere, Nexus decrypt
audited), vendor + Nexus CSV exports, PWA service worker/offline/install/
update prompt with 192/512 icons, SEO meta/OG/JSON-LD + dynamic
`/sitemap.xml` + `/robots.txt`. Tests 21/21.

Final parity polish (27 Dec 2026, **migration `007-final-polish.sql`
required — run in D1 Studio BEFORE deploying**, 5 statements; also adds a
`*/5 * * * *` cron trigger in wrangler.toml for webhook retries): PDF
reports (vendor orders/money, Nexus claims/payouts; dependency-free
generator), owner Dev/QA tab in Nexus (system checks, launch-gate counts,
QA checklist, playbooks — separate from business Nexus, no demo seeding),
Coming Soon toggle (visitor gate + claims paused 503, Vendor/Nexus keep
working, signed-in Nexus previews), category chip-rail clipping/scroll
fixes + tab scroll-to-top, points redeem (100 pts = NPR 10 off, max 20%,
platform-funded, decline auto-refunds), webhook delivery with HMAC
signature + retry/backoff + manual retry, claim emails via Resend
(vendor + customer on new/accepted/declined/redeemed), push honest
placeholder (501, not connected — no fake subscriptions). Tests 22/22.

Upgrade — nearby/categories/marketplace (27 Dec 2026, **migration
`008-nearby-categories-upgrade.sql` required — run in D1 Studio before/with
deploy**): GPS nearby search (1/3/5/10/25 miles or km/custom, preset areas
for searching elsewhere, schematic pin map + directions links, distances;
coordinates never stored; vendors set branch lat/lng in Business → Branches),
admin dynamic categories (Nexus Categories & Roles tab: add/edit/deactivate/
delete, icons/images, subcategories with parent roll-up, multi-category
offers), discount/savings/popularity sorting + Biggest discounts + Flash
deals + Recommended rails on Home, wishlist/QR vouchers/countdowns/verified
reviews (existing), referral rewards (both +100 points on first redemption),
customer order cancel + Nexus refund queue/mark-refunded, Nexus team roles
(super/platform/vendor-manager/finance/support with guards), analytics
revenue + popular deals, mobile bottom nav Home/Nearby/Categories/My
Deals/Profile. Honest gaps unchanged: push + SMS providers not connected,
automatic checkout/refunds await merchant approval (manual verification +
recorded manual refund), no geocoding provider (presets + GPS + area text),
map is schematic pins + external directions (no tile provider). Tests 23/23.

Vendor clarity update: duplicate offers (vendor + Nexus cross-vendor paused copies), aligned Offers, collapsible Today notifications and Business sections, visual Sales trend/best-seller charts. Nexus audit removed from Vendor Business and kept in Nexus. No migration.


Vendor screenshot polish: Today notifications keep sales/refunds/payouts as
important while password/approval/copy information notices are dismissible
and auto-removed after 7 days (run migration
`010-notification-dismissal.sql` before deploy); contract summary is five
Why SaveGara one-liners without repeated cards; My Offers uses aligned
media/price/stock/action/tool cards.

Booking journey + Money update: one dynamic stage (Requested → Confirmed →
Checked in → Redeemed; cancelled/no-show endings) shown to customer, vendor
and Nexus with a shared timeline (`booking_events`). Vendor Today is an
action-first queue with stage tabs/counts, search, pagination, bulk accept,
camera QR scan (typed code fallback), optional check-in, one-scan redeem
that auto-releases held payout, and no-show marking that leaves held money
for Nexus to decide. Money page now states its purpose (only cash through
SaveGara; Sales holds total revenue), ready/held/paid/refunded summary,
payout destination action, 4-step flow and deal-level ledger. Run migration
`011-booking-journey.sql` before deploying.
