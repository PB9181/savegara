# SaveGara API Routes (v1)

Base: `/api/v1`. JSON in/out. Zod validation on every input.
Auth: server-side session cookie (httpOnly). Vendor routes are scoped
to the signed-in vendor; Nexus routes require a Nexus role; takeover
requests carry an audit context and are logged. Money fields are
integer paisa with a `_paisa` suffix.

Legend: 🌐 public · 👤 customer · 🏪 vendor · 🛡 Nexus · 🔑 vendor API key

## Health / site
- 🌐 `GET /health`
- 🌐 `GET /site` — coming-soon state, social links, Plus prices, categories

## Customer auth + verification
- 🌐 `POST /auth/customer/signup` — name, mobile (98… or +country), email optional, password, consent
- 🌐 `POST /auth/customer/login`
- 👤 `POST /auth/logout`
- 👤 `POST /auth/otp/send` — mobile/email code (test mode until SMS/email provider)
- 👤 `POST /auth/otp/verify`
- 👤 `GET /me` — profile, verification status, points, Plus status
- 👤 `PATCH /me`

## Deals (customer)
- 🌐 `GET /deals` — search, category, city/area, price, discount, rating, ending-soon, delivery, slot, Plus, saved filters
- 🌐 `GET /deals/:id` — price, % off, quantity left, slots/capacity, branches, terms, guarantee
- 👤 `POST /deals/:id/save` · `DELETE /deals/:id/save`
- 👤 `POST /deals/:id/report` — dead/expired/wrong-price
- 👤 `POST /community-deals` — spotted deal submission + voting

## Claims / Wallet
- 👤 `POST /claims` — deal, slot, branch, party size; verified mobile required for token/prepay/high-value
- 👤 `GET /claims` — Wallet: code/QR, slot, branch, balance due, entitlement
- 👤 `GET /claims/:id`
- 👤 `POST /claims/:id/cancel` · `POST /claims/:id/reschedule`
- 👤 `POST /claims/:id/messages` — in-app vendor contact, numbers stay private
- 👤 `POST /claims/:id/review`
- 👤 `POST /claims/:id/guarantee` — vendor dishonoured the deal
- 👤 `POST /bill-uploads` — bill photo for vendor-funded points cashback

## Payments / Plus / Rewards
- 👤 `POST /payments` — submit transaction ID (eSewa/Khalti/FonePay/bank)
- 👤 `GET /plus` · `POST /plus/subscribe` · `POST /plus/promo`
- 👤 `GET /plus/card` — rotating QR member card
- 👤 `POST /rewards/scratch` · `POST /rewards/draw/enter`
- 👤 `GET /alerts` · `POST /alerts` — keyword/category/vendor/price-watch
- 👤 `GET /notifications` · `POST /notifications/:id/read`

## Chatbot / support
- 🌐 `POST /chat` — Ask SaveGara, grounded in live deals/account data
- 👤 `POST /support/tickets` — human escalation with transcript

## Vendor auth + onboarding
- 🌐 `POST /vendor/auth/signup` — business, owner, email/mobile, password,
  contract acceptance (all sections + signer name) required
- 🌐 `POST /vendor/auth/login`
- 🏪 `GET /vendor/me` — business, approval + contract status, checklist
- 🏪 `PATCH /vendor/business` — profile, logo/cover, hours, holidays, payout (masked)
- 🏪 `POST /vendor/documents` — registration/PAN uploads to R2
- 🏪 `POST /vendor/onboarding/submit` — track approval status
- 🏪 `GET /vendor/contract` · `POST /vendor/contract/accept`
- 🏪 `GET /vendor/branches` · `POST /vendor/branches` · `PATCH /vendor/branches/:id`

## Vendor operations
- 🏪 `GET /vendor/today` — bookings, notifications, accept/decline queue
- 🏪 `GET /vendor/offers` · `POST /vendor/offers`
- 🏪 `PATCH /vendor/offers/:id` — full editor: prices (peak/off-peak/member),
  quantity, expiry, slots/capacity, branches, delivery, payment mode,
  terms/inclusions, redemption method, Plus flags
- 🏪 `POST /vendor/offers/:id/photo` — direct photo upload to R2
  (multipart `photo`, JPEG/PNG/WebP, max 5 MB, magic-byte checked);
  served publicly at `GET /media/<key>` (immutable cache, ETag)
- 🏪 `POST /vendor/offers/:id/publish|pause|resume|duplicate`
- 🏪 `DELETE /vendor/offers/:id`
- 🏪 `GET /vendor/orders` — claims by status/slot
- 🏪 `POST /vendor/orders/:id/accept|decline|redeem|no-show`
  (redeem by claim code/QR; releases vendor payout)
- 🏪 `POST /vendor/orders/:id/messages`
- 🏪 `GET /vendor/analytics` — sales today/week/month/quarter/year,
  peak vs off-peak, hourly heatmap, offer performance, AOV, conversion,
  repeat customers, forecast + recommendations (real redemptions only)
- 🏪 `GET /vendor/money` — held/released/paid, commission, settlement
- 🏪 `GET /vendor/money/statement.csv`
- 🏪 `GET /vendor/reviews` · `POST /vendor/reviews/:id/reply`
- 🏪 `GET /vendor/notifications`
- 🏪 `GET /vendor/staff` · `POST /vendor/staff` · `PATCH /vendor/staff/:id`
- 🏪 `GET /vendor/api-keys` · `POST /vendor/api-keys` (shown once) ·
  `DELETE /vendor/api-keys/:id`
- 🏪 `GET /vendor/webhooks` · `POST /vendor/webhooks`
- 🏪 `GET /vendor/audit` — vendor-visible admin interventions

## Nexus Super Admin
- `GET /nexus/setup/status` — `{setupRequired, setupConfigured}`
- `POST /nexus/setup` — ONE-TIME first Nexus Super Admin creation;
  only while `nexus_users` is empty, requires `SETUP_TOKEN` Cloudflare
  secret (32+ chars) in body, owner password 12+ chars; 409 forever
  after first owner exists. Delete the secret after setup.
- 🛡 `GET /nexus/overview` — exception dashboard, live activity feed, KPIs
- 🛡 `GET /nexus/vendors` — CRM pipeline, rankings, risk flags
- 🛡 `GET /nexus/vendors/:id` — individual vendor dashboard
- 🛡 `POST /nexus/vendors/:id/approve|request-info|suspend|reactivate`
- 🛡 `POST /nexus/vendors/:id/takeover` — reason + typed confirmation;
  banner, vendor notified, immutable audit, exit restores Nexus
- 🛡 `GET /nexus/deals` · `PATCH /nexus/deals/:id` — moderation, full editor
- 🛡 `GET /nexus/customers` · `POST /nexus/customers/:id/verify|block|unblock`
- 🛡 `GET /nexus/payments` · `POST /nexus/payments/:id/verify|reject`
- 🛡 `GET /nexus/payouts` · `POST /nexus/payouts/:id/mark-paid|refund`
- 🛡 `GET /nexus/trust` — duplicate/no-show/fraud flags, guarantee cases
- 🛡 `GET /nexus/support` · `PATCH /nexus/support/:id`
- 🛡 `GET /nexus/contracts` · `POST /nexus/contracts` — version bump
  notifies vendors to re-accept
- 🛡 `GET /nexus/api-monitoring` — endpoints, health, latency, errors,
  rate limits, webhook status (secrets never plain)
- 🛡 `GET /nexus/audit-log`
- 🛡 `GET /nexus/settings` · `PATCH /nexus/settings` — coming soon,
  Plus prices, commission defaults, social/payment config
- 🛡 `POST /nexus/reset-clean-business` — owner only, typed RESET confirm

## Vendor API (integrations, later)
- 🔑 `GET /integrations/v1/offers` · `PATCH /integrations/v1/offers/:id`
- 🔑 `GET /integrations/v1/orders` · `POST /integrations/v1/orders/:id/redeem`
- Webhooks out: `claim.created`, `claim.redeemed`, `payout.released`
