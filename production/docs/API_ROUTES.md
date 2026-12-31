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
- 🌐 `POST /auth/customer/signup` — name, mobile (98… or +country) AND email (both required, spam filter), password, consent; optional address saved as default, optional `interestCategorySlugs[]` saved as category deal alerts; referral join notifies inviter. Signup protection: disposable-email block, canonical-email duplicate check (+tag/Gmail dots), honeypot `website`, optional Turnstile `turnstileToken` (enforced when `TURNSTILE_SECRET_KEY` set), 10 signups/hour/IP + 5/hour/identifier. Response carries `emailVerification` — a one-time verification link (24h, SHA-256 hash only) is emailed via Resend; unverified customers: browse/save + 1 active pay-at-venue claim only (Plus/scratch/draws/support/community/points locked). Mobile OTP verification waits for an SMS provider (honest gap)
- 🌐 `POST /auth/email-verification/verify` {token} — consume emailed link (page `/verify-email?token=…`, button tap consumes, prefetch-safe); customer + vendor
- 👤/🏪/🌐 `POST /auth/email-verification/resend` — signed-in resend (60s cooldown, max 5/day) or signed-out {kind,email} with generic 202 (no enumeration)
- ⚠️ Needs `database/migrations/025-email-verification-signup-spam.sql` run once on live D1 before deploy; existing accounts grandfathered email-verified, new signups must verify. Vendor publish gate = Nexus approval + signed contract + verified email
- 🌐 `POST /auth/customer/login`
- 👤 `POST /auth/logout`
- 👤 `POST /auth/otp/send` — email code real via Resend in production; SMS code honest 501 until SMS provider (test code only outside production)
- 👤 `POST /auth/otp/verify`
- 👤/🏪/🛡 `POST /auth/password/change` {currentPassword, newPassword} —
  signed-in change for customer/vendor/Nexus (Nexus 12+ chars, others 8+);
  other sessions revoked, outstanding reset tokens invalidated; a Nexus
  takeover session can never change the vendor password
- 🌐 `GET /auth/password-reset/status` — {emailResetAvailable,
  expiresInMinutes}; account-independent, lets forms say honestly whether
  reset links can be emailed yet
- 🌐 `POST /auth/password-reset/request` {kind customer|vendor|nexus,
  identifier, contactNote?} — SELF-SERVICE forgot password: emails a
  one-time reset link via Resend (`RESEND_API_KEY` secret + `EMAIL_FROM`
  var; docs/EMAIL_PASSWORD_RESET.md) to the email on the account
  (customer identifier may be mobile). ALWAYS the same generic 202 —
  known/unknown/no-email/rate-limited identical (no enumeration).
  256-bit token, SHA-256 hash only, 30 min, single use, new request
  invalidates older links, 60s cooldown + max 5/hour/account. If Resend
  is not configured, the account has no email, or the send fails, a
  deduped Nexus support ticket is recorded instead (fallback below).
  Gmail SMTP is deliberately not used.
- 🌐 `POST /auth/password-reset/redeem-link` {token, newPassword} —
  redeem an emailed link (page: `/reset-password?token=…`); token alone
  identifies the account; Nexus 12+ chars, others 8+, must differ from
  old; all sessions revoked, no auto sign-in; returns signInPath
- 🌐 `POST /auth/password-reset/redeem` {kind, identifier, token,
  newPassword} — FALLBACK one-time Nexus-issued SGPR token (30 min,
  single use, max 5 attempts, SHA-256 hash only in D1); all sessions
  revoked, no auto sign-in
- ⚠️ Reset tokens/links need `database/migrations/005-password-reset.sql` run once
  on live D1 (Studio → Run all in sequence; idempotent; email links reuse
  that table, no new migration). Password change works without it.
- 👤 `GET /me` — profile, verification status, points, Plus status
- 👤 `PATCH /me`

## Deals (customer)
- 🌐 `GET /deals?limit=12&offset=` — search, category, city/area, price, discount, rating, ending-soon, delivery, slot, Plus, saved filters; response carries `totalMatching`, `page`, `pageSize`, `totalPages`. Customer deal lists display max 6/page on smaller screens (<=760px) and max 12/page on desktop, with numbered pagination (no Load more/infinite append); client sends `limit=6|12` accordingly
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
- Bill cashback retired 28 Dec 2026 (migration 019 drops its table/notifications); no customer/vendor/Nexus cashback routes.

## Payments / Plus / Rewards — LIVE (manual-payment skeleton)
- 🌐 `GET /plus/plans` — NPR 299/mo · 2,499/yr (site_settings `plus_prices`
  overrides), perks, manual payment note; payment IDs only if published in
  central Company profile (Settings → Company profile; legacy
  `payment_details` fallback), otherwise honestly "not published yet"
- 👤 `GET /plus/me` — membership + rotating 5-min show-&-save card code
- 👤 `POST /plus/subscribe` {plan, provider esewa/khalti/fonepay/bank,
  transactionRef} — pending_payment + payment pending_verification; duplicate
  pending/txn refused; NO auto-charge, automatic checkout not connected
- 🛡️ `GET /nexus/plus/pending` · `POST /nexus/plus/:id/verify` {approve} —
  manual verify/reject, activates 30/365 days, notify + audit
- Plus enforced in claims: member-only deals 403 `plus_required` for
  non-members; member price applied for active members
- 👤 `GET /rewards/me` — visible Lucky Wheel + scratch/Weekly/Monthly cards,
  points balance/summary/rules and latest 50-entry points ledger
  (earn/redeem/return, balance after each entry), open draw, Plus
- 👤 `POST /rewards/scratch` — once/day Asia/Kathmandu; Nexus-configured
  odds/prizes, daily points budget guard, draw-entry cap; 409 if played/paused
- 👤 `POST /rewards/draw/enter` {drawId?} — enter a specific Weekly/Monthly/
  special draw (or current draw); configured free entries + Plus bonus, cap;
  paused cadence returns 409
- 🛡️ `GET /nexus/rewards` · `PUT /nexus/rewards/config` (scratch/wheel +
  Weekly/Monthly Drop on/off, card title/prize teaser; odds must total
  100%, economics/budget/sponsor/terms) · `POST /nexus/draws`
  {cadence weekly|monthly|special,...} · `PATCH /nexus/draws/:id`
  (close/reopen, fulfilment) · `POST /nexus/draws/:id/draw-winner`
- ⚠️ Rewards tables need `database/migrations/001-rewards.sql`; Weekly/Monthly
  cadence + cashback removal need `019-profile-rewards-cleanup.sql`, and
  points-ledger/support-cleanup columns need
  `020-wheel-points-support-voice.sql` before deploy
- 👤 `POST /payments` — submit transaction ID (planned, token/prepay)
- 👤 `POST /plus/promo` — promo/trial codes (planned)
- 👤 `GET /alerts` · `POST /alerts` — keyword/category/vendor/price-watch
- 👤/🏪/🛡 `GET /notifications?view=inbox|archived` — archive rule:
  seen → 24 hours, unseen info → 72 hours, unseen important → 7 days.
  Response includes `archivedCount`, `archiveRule`, `autoArchiveAt`
  (`autoRemoveAt` compatibility alias). `POST /notifications/read-all`,
  `POST /notifications/archive-seen`, `POST /notifications/:id/read`,
  `POST /notifications/:id/dismiss` (archive now, any kind),
  `POST /notifications/:id/restore`. Archiving is recoverable, not deletion.
  Needs migration `023-nexus-roles-support-archive.sql` before deploy.

## Chatbot / support — LIVE (rule-based live guide, no AI model yet)
- 🌐/👤 `POST /chat` {message} — English + Roman Nepali + Devanagari
  (Nepali voice) rules grounded in live deals. **Exact deal search**
  (28 Dec 2026): price less/more/between/exact (Rs/NPR/k/hajar/lakh,
  Devanagari digits), discount %, category, area/tole/municipality,
  bookable slots + date/time, payment mode, delivery, Plus, flash,
  rating, people/quantity — every filter is a hard SQL filter, response
  carries `exact:true, filters:[labels], totalMatches`; no match returns
  zero deals with an honest message (never unrelated deals), and
  contradictory asks ("under 3500, more than 4000") are called out.
  Signed-in wallet/Plus/rewards; returns deal cards +
  `resolved/needsHuman/suggestedAction`; never invents deals/prices/prizes.
  No "did that solve it?" prompt: only when it cannot solve a genuine
  problem does `needsHuman` tell the client to show email/call (company
  profile) + ticket. Browser voice is client-side, Auto = Nepali
  recogniser (also picks up mixed English) with English fallback;
  SaveGara receives only the text question.
- 👤 `POST /chat/escalate` {message, transcript, attemptedResolution,
  stillNeedsHuman, claimCode?} — registered customers only (guests/vendors
  get 401 `registered_customers_only` + support email/phone, no ticket);
  vague/generic/link-spam/gibberish returns 422 and creates NO ticket;
  duplicates return the existing ticket; max 3 open chatbot tickets per
  customer in 24h; contact details come from the account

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
  — laptop pin picker: search area (Balaju…), click exact shop on the
  OpenStreetMap embed, or paste Google Maps link / Plus Code / coordinates
  (no Maps API key). Place search is local-first; one explicit Search tap
  may use OpenStreetMap Nominatim (Nepal-only, cached, ≤1 req/sec,
  attribution shown; never autocomplete)
- 🏪 `POST /vendor/location/resolve-link` {url} — resolve a pasted
  `maps.app.goo.gl` short link by following redirects only (exact Google
  host allowlist, https, no body read); returns `{pin:{lat,lng,plusCode}}`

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
- 🏪 `GET /vendor/orders?stage=&when=all|today|tomorrow|yesterday|upcoming|past|past_unused|date&date=YYYY-MM-DD&dealId=&search=&limit=&offset=` — Bookings queue: date (slot date, else claim date, Nepal time), offering/package, stage + search filters, counts per stage/date, offering picker with booking counts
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
- 🛡 `GET /nexus/overview` — exception dashboard, KPIs, crucial activity only
- 🛡 `GET /nexus/activity?view=needs_action|all|archived&priority=&category=&vendorId=&q=&from=&to=&group=vendor|category|day&page=&pageSize=`
  — Live activity triage inbox: default critical+important only; filters,
  company picker, search, grouping, pagination, counts. Auto-sweep on load:
  important auto-archives 30d, routine 7d, noise 2d, critical never;
  archived non-critical deleted after 180d
- 🛡 `POST /nexus/activity/archive` {ids[]} or {filters, includeCritical?}
  — bulk archive (filter mode keeps critical unless includeCritical)
- 🛡 `POST /nexus/activity/:id/unarchive` · `POST /nexus/activity/sweep`
- 🛡 `GET /nexus/vendors?q=&status=&category=&contract=&sort=` — vendor registry: permanent `SG-V-0001` number (assigned at signup, migration 016 backfills existing vendors in joining order), search by number/name/owner/email/mobile, status/category/contract filters, counts. `GET /nexus/export/vendors.csv` takes the same q/status/category and exports the filtered registry, number first
- 🛡 `GET /nexus/vendors/:id` — individual vendor dashboard
- 🛡 `POST /nexus/vendors/:id/approve|request-info|suspend|reactivate`
- 🛡 `POST /nexus/vendors/:id/takeover` — reason + typed confirmation;
  banner, vendor notified, immutable audit, exit restores Nexus
- 🛡 `POST /nexus/vendors/:id/password-reset-token` {reason,
  identityVerified: true, staffId?} — Super Admin only; vendor forgot
  password: verify identity out of band, token shown ONCE in Nexus
  (30 min, single use), vendor notified, vendor-visible audit; 60s
  re-issue cooldown, new token supersedes old ones
- 🛡 `POST /nexus/customers/:id/password-reset-token` — same for a customer
- 🛡 `POST /nexus/users/:id/password-reset-token` — same for another Nexus
  user (never yourself); `GET /nexus/me` · `GET /nexus/users` (Super Admin)
- 🌐 `POST /nexus/auth/password-reset/break-glass` {email, setupToken,
  newPassword 12+} — sole Nexus owner lockout ONLY while a strong
  `SETUP_TOKEN` secret is temporarily re-added in Cloudflare; all sessions
  revoked, audited; delete the secret again immediately after use
- 🛡 `GET /nexus/deals` · `PATCH /nexus/deals/:id` — moderation, full editor
- 🛡 `GET /nexus/customers?q=&segment=&plus=&verified=&activity=&status=&sort=&page=` —
  server-side filters, one page, segment/exception summary (10,000+ safe)
- 🛡 `POST /nexus/customers/:id/status` {status, reason}
- 🛡 `GET /nexus/customers/:id/points?type=&reason=&from=&to=&q=&page=` —
  per-customer balance, lifetime earned/redeemed/returned, by-reason totals
  and filtered/paginated ledger with balance-after audit
- 🛡 `GET /nexus/payments` · `POST /nexus/payments/:id/verify|reject`
- 🛡 `GET /nexus/payouts` · `POST /nexus/payouts/:id/mark-paid|refund`
- 🛡 `GET /nexus/trust` — duplicate/no-show/fraud flags, guarantee cases
- 👤/🏪 `POST/GET /support/tickets` — create/see own tickets, public replies
- 🛡 `GET /nexus/support?section=all|customers|vendors|deals|payments|account_password|webpage_app|guarantee|community_reports&view=&q=&category=&priority=&assignee=&page=` —
  support desks with open counts + assigned SLA/guarantee/community/report queues
- 🛡 `PATCH /nexus/support/:id` — assign/priority/category, public reply,
  internal note, resolve/close with resolution; list includes contact
  phone/email + spam score/flags for phone/WhatsApp follow-up
- 🛡 `POST /nexus/support/:id/resolve-delete` {reason?} ·
  `POST /nexus/support/resolve-delete-bulk` {ids, reason?} — one-click
  resolve + soft-delete from every queue/count, requester notified, audited
- 🛡 `PATCH /nexus/guarantee/:id` · `POST /nexus/guarantee/:id/resolve`
- 🛡 `POST /nexus/community/:id/moderate` · `/nexus/reviews/:id/moderate` ·
  `/nexus/deal-reports/:id/resolve`
- 🛡 `GET /nexus/analytics?days=&category=&vendorId=&paymentMode=&claimStatus=&city=` —
  filtered aggregates + previous-period comparison
- 🛡 `GET/PUT /nexus/company-profile` — central legal/contact/owner/bank/
  eSewa/Khalti/FonePay profile; public subset in `GET /site-status`
- 🛡 `GET /nexus/contracts` · `POST /nexus/contracts` — version bump
  notifies vendors to re-accept
- 🛡 `GET /nexus/api-monitoring` — endpoints, health, latency, errors,
  rate limits, webhook status (secrets never plain)
- 🛡 `GET /nexus/audit-log`
- 🛡 `GET /nexus/settings` · `PATCH /nexus/settings` — coming soon,
  Plus prices, commission defaults, social/payment config
- 🛡 `GET /nexus/site-texts` · `PUT /nexus/site-texts` {texts} ·
  `POST /nexus/site-texts/reset` {key?} — **Site text CMS** (28 Dec 2026):
  every customer/vendor app line (defaults in `src/shared/site-text.ts`,
  100+ keys grouped by page area) editable in Nexus → Settings → Site
  text with search/group/changed-only/preview; only overrides stored in
  `site_settings.site_texts`, merged copy served in `GET /site-status`
  as `texts`; reset one/all restores defaults; Super/Platform Admin
  only, audited. Migration `021-chat-exact-search-site-text.sql`.
- 🛡 `POST /nexus/reset-clean-business` — owner only, typed RESET confirm

## Vendor API (integrations, later)
- 🔑 `GET /integrations/v1/offers` · `PATCH /integrations/v1/offers/:id`
- 🔑 `GET /integrations/v1/orders` · `POST /integrations/v1/orders/:id/redeem`
- Webhooks out: `claim.created`, `claim.redeemed`, `payout.released`

- `GET /api/v1/vendor-contract` — current agreement: sections, one-page summary, full 14 clauses, PDF download paths, content hash (public, draft)
- `POST /api/v1/vendor/contract/accept` — vendor digitally signs current version `{signerName, contractAccepted:true}`; returns signer/date/version/hash record (idempotent)
- Contract PDFs served statically: `/contracts/savegara-vendor-contract-one-page.pdf`, `/contracts/savegara-vendor-contract-summary-and-full.pdf`

## Parity batch 1 (27 Dec 2026, no migration)
- `GET /deals` richer filters: `area`, `min_price_paisa`, `max_price_paisa`,
  `min_discount`, `payment_mode`, `bookable=1`, `ending_within_hours`,
  `min_rating`; sorts add `price_high`, `rating`.
- Vendor offers accept `bookable`, `acceptRequired`.
- `GET|POST /vendor/offers/:id/slots`; `PATCH|DELETE /vendor/offers/:id/slots/:slotId`
  (capacity cannot drop below booked; booked slots cannot be deleted).
- `POST /vendor/orders/:id/accept|decline {reason}` — decline restores
  quantity/slot, messages + notifies customer, refund-due if prepaid.
- `GET|POST /claims/:id/messages` — private customer↔vendor claim chat,
  owner-only, phone numbers never exposed, other side notified in-app.
- Wallet QR encodes `SAVEGARA:<claimCode>` locally; vendor redeem accepts
  QR payload or typed code. Vendor QR poster links `/?deal=<id>` (deep link
  opens deal) and downloads printable PNG.
- `GET /nexus/money` includes released payout queue + ledger;
  `POST /nexus/payouts/:claimId/mark-paid {method,reference,confirmSent:true}`
  records actual bank/wallet send, ledger + vendor notification + audit.
  It does not move money itself.

## Parity batch 2 (27 Dec 2026, migration 006)
- `POST /vendor/copywriter {title,category?,area?,normalPricePaisa?,dealPricePaisa?,inclusions?,tone?,language:en|roman_np}`
  — template/rule-based copy variants (English + Roman Nepali). Honest:
  `engine:"template", aiModel:false`; only rewrites vendor-typed facts.
- Offers accept `photoUrls[]` (max 8 https or `/media/…`, deduped) and
  `videoUrl` (YouTube/Vimeo or direct https .mp4/.webm). Deal payload adds
  `photoUrls`, `videoUrl`, `priceProof`, `openingHours`, `holidays`.
  `POST /vendor/offers/:id/photo` appends to the gallery (max 8), or prepends as cover with form field `position=front`; `PATCH /vendor/offers/:id {photoUrls[]}` sets exact gallery order/removals and returns the full saved offer (removed R2 objects deleted only if no other deal references them — duplicates share keys);
  `DELETE /vendor/offers/:id/photo {photoUrl}` removes one (+R2 object).
- `POST /vendor/offers/:id/price-proof {attested:true,signerName,source,evidenceUrl?,note?}`
  — vendor attests normal price is genuine. Changing normal/deal price
  resets attestation. `GET /nexus/price-proof` queue;
  `POST /nexus/deals/:id/price-proof/verify {decision:verified|rejected,note?}`.
- `PATCH /vendor/profile-details {panOrRegistration?,openingHours?,holidays?,payoutMethod?,payoutAccountName?,payoutDetails?}`
  — hours per weekday (open/close or closed), holidays list. Payout details
  are AES-GCM encrypted with the `PAYOUT_ENCRYPTION_KEY` Cloudflare secret
  (32+ chars); without it the API refuses (503) and stores nothing. Portal
  and lists show masked `****1234` only. `GET /nexus/vendors/:id/payout-details`
  decrypts for Nexus only, audited (`payout_details_viewed`).
- Vendor documents (private R2 `documents/…`, PDF/JPEG/PNG/WebP ≤10 MB,
  magic-byte sniffed): `GET|POST /vendor/documents` (multipart `kind` +
  `document`), `DELETE /vendor/documents/:id` (not when verified),
  `GET /documents/:id/download` (owning vendor or Nexus only),
  `GET /nexus/documents`, `POST /nexus/documents/:id/review {decision,note?}`.
- CSV export (auth, formula-guarded, no payout secrets):
  `GET /vendor/export/orders.csv|offers.csv|money.csv`,
  `GET /nexus/export/vendors.csv|claims.csv|payouts.csv`.
- SEO/PWA: `GET /sitemap.xml` (home, category landings `?category=`,
  live deals `?deal=`), `GET /robots.txt`; OG/Twitter/JSON-LD meta in
  index.html; deal detail sets title/description + share button.
  PWA: manifest with 192/512 PNG icons + shortcuts, `/sw.js` service worker
  (offline shell, last-seen public deals; auth/money never cached),
  `/offline.html`, install prompt + offline/update banners (PwaTools).

## Final parity polish (27 Dec 2026, migration 007)
- `GET /site-status` (public): `{comingSoon, texts, nearbyHelpText, company, notifications:{inApp,email,
  push:{available:false,reason}}, points}`. Coming Soon ON (Nexus Dev/QA or
  settings) gates the customer site and `POST /claims` returns 503
  `coming_soon`; Vendor/Nexus keep working, signed-in Nexus previews.
- Points redeem on claim: `POST /claims {redeemPoints}` — 100 pts = NPR 10
  off, blocks of 100, max 20% of deal total, platform-funded (vendor
  payable/commission unchanged). Claim carries `pointsRedeemed`,
  `pointsDiscountPaisa`; decline refunds points automatically.
  `GET /rewards/me` adds `pointsCatalogue`.
- Claim emails via Resend (when configured): vendor + customer on
  claim_new/accepted/declined/redeemed, idempotency-keyed, background
  (`waitUntil`). Claim response `emailNotification: sent|email_not_configured`.
- Webhooks delivered: events `claim_new|claim_accepted|claim_declined|
  claim_redeemed|payout_released`, public-https URLs only (SSRF guard),
  header `x-savegara-signature: sha256=HMAC_SHA256(SHA256(secret), body)`.
  Failures retry 1m/5m/15m/1h/4h via cron (`*/5 * * * *`), then `dead` +
  hook `failing`. `GET /vendor/webhook-deliveries`,
  `POST /vendor/webhook-deliveries/:id/retry`.
- PDF reports (dependency-free generator, same auth as CSV):
  `GET /vendor/export/orders.pdf|money.pdf`,
  `GET /nexus/export/claims.pdf|payouts.pdf`.
- Owner Dev/QA (Nexus-only): `GET /nexus/dev` (system checks, launch-gate
  counts, QA checklist, playbooks), `PATCH /nexus/dev {comingSoon?,qa?}`
  audited. No demo data seeded into production.
- Push honest placeholder: `GET /notifications/channels`;
  `POST /notifications/push/subscribe` → 501 `push_not_connected`
  (no provider/VAPID yet; nothing stored, nothing faked).
- Nearby (GPS, migration 008): `GET /deals/nearby?lat&lng|preset&radius_miles|radius_km&page=&unlocated_page=`
  (1/3/5/10/25 mi or custom; haversine distance, pins, unlocated count;
  located + unlocated lists each paged at `limit=6` (smaller screens) or `12` (desktop, server max) with totals/page metadata;
  coordinates used for the query only, never stored). **Strict radius:**
  only pinned deals inside the radius return in `deals`; unpinned deals are
  never mixed in — `unlocatedDeals` is populated only with explicit
  `include_unlocated=1` (separate, not radius-checked). Nearby is a
  highlighted homepage section, not a nav page. Admin: visible 🔐 Admin
  link in customer header/mobile row/footer/profile + Vendor Portal,
  `/nexus` (alias `/admin`). Ratings: verified only — review after
  redeeming, once per claim; `sort=rating` puts reviewed deals first,
  `min_rating` filters, reviews payload carries `howRatingsWork`. `GET /locations/presets`
  (Kathmandu Valley + Pokhara areas; no geocoding provider yet).
  Vendor branch coordinates: `POST/PATCH /vendor/branches[/:id] {lat,lng}`.
- Dynamic categories (008): `GET /categories` returns flat + tree (active
  only, icons/images/counts). Nexus CRUD `GET/POST /nexus/categories`,
  `PATCH/DELETE /nexus/categories/:id` (super/platform/vendor-manager;
  delete only when unused, else deactivate; cycle guard). Offers accept
  `categorySlugs[]` (multi-category, first = primary) + `dealType`
  (`flash_sale` etc.); category filter rolls subcategories into parents.
- Sorting: `sort=discount|savings|popularity|price_low|price_high|newest|
  ending|rating|trending`, `flash=1`. Deal payload adds `discountPct`,
  `savingsPaisa`, `categories[]`, `isFlash`, `latitude/longitude`.
- `GET /recommendations` (saved/claimed categories, else biggest discount).
- Referral: signup `referralCode` (or `?ref=` link); both +100 points on the
  referred customer's first redemption. `GET /referral/me`.
- Orders/refunds: `POST /claims/:id/cancel` (restores quantity/slot/points;
  prepaid → `refund_due`; paid booking fee → `fee_status=refund_due` for the
  locked fee only), `GET /nexus/refunds`,
  `POST /nexus/refunds/:claimId/mark-refunded {method,reference,confirmSent}`
  (finance/super/platform; records manual send and sets booking-fee
  `fee_status=refunded` — gateway refunds await merchant approval).
- Customer receipts: `GET /receipts` and `GET /receipts/:receiptNumber`
  (signed-in customer only; every issued booking-fee receipt, newest first).
- Booking-fee split: `PATCH /nexus/vendors/:id/commission`
  `{commissionPercent, agreedDiscountPercent, reason}` sets the vendor pair
  and requires re-acceptance. `PATCH /nexus/offers/:id/fee-split` overrides
  one deal. Commission cannot exceed the agreed discount. Run
  `database/migrations/027-commission-split.sql` once on live D1 before the
  matching Worker deploy. Do not run `026-booking-fee.sql` again.
- Flat commission: `POST /nexus/vendors/commission-flat` `{reason}`
  (`vendors.manage`) sets every non-deleted vendor to 10% commission. Keep
  the current agreed discount when it is above 10%. If the agreed discount
  is missing or not above 10%, set it to 25%. Changing a pair requires the
  vendor to accept it again. Returns `updated`, `unchanged`, `skipped`,
  and `discountRule`.
- Legacy cleanup: `POST /nexus/offers/retire-legacy` `{reason?}`
  (`vendors.manage`) soft-deletes unclaimed `legacy` deals (`deleted_at`,
  status `ended`) and pauses legacy deals that have a claim, booking
  receipt, or payment. Booking-fee deals stay unchanged. Claims, receipts,
  and payments are not wiped. Returns deleted titles/ids, paused
  titles/ids, and `keptBookingFee`.
- Booking-fee ledger: `GET /nexus/money/booking-fee-ledger` lists confirmed
  receipts (date, receipt number, vendor, customer, fee, VAT, provider,
  transaction ID, refund status) plus daily totals for confirmed fees,
  refunds due, and refunds recorded. CSV:
  `GET /nexus/export/booking-fee-ledger.csv`.
- Receipt PDF: `GET /receipts/:receiptNumber/pdf` (signed-in customer).
  Print receipt stays available.
- Nexus roles: `GET/POST /nexus/roles`, `PATCH/DELETE /nexus/roles/:id`
  (custom tick-permission roles; Super Admin writes), `POST /nexus/users`
  and `PATCH /nexus/users/:id {role|roleId,status}` (Super Admin only,
  last-super guard). API middleware enforces role permissions.

- Nepal free-pin addressing (009, no postcode, no paid Maps API):
  address = GPS pin + municipality/ward/tole/area + landmark + directions
  note + Plus Code (computed locally, `src/shared/address.ts`). Deal payload
  `address{formatted,plusCode,directionsUrl,...}` (free Google directions
  link). Vendor branches accept `{municipality,ward,tole,landmark,
  directionsNote,lat,lng}`; Plus Code derived server-side. Customer saved
  addresses: `GET/POST /addresses`, `PATCH/DELETE /addresses/:id`
  (customer-only; default flag; formatted + directionsUrl). Delivery claim
  accepts `deliveryAddressId` (snapshot + distance from branch pin) or
  structured `deliveryLandmark/Ward/Tole/Lat/Lng`. Nearby also returns
  `unlocatedDeals[]` (pin not added yet; area-matched first, no fake
  distance). `GET /locations/presets` reports `googleMaps.apiConfigured`
  (optional `GOOGLE_MAPS_API_KEY` later; free monthly caps then per-1,000 —
  set quotas/budget alerts before enabling). Category filter accepts a
  comma list (`category=dental,health`); deals list returns `totalLive`.
  Migration 009 backfills uncategorised deals into a real category by title.

## Vendor improvements (27 Dec 2026)
- `POST /vendor/offers/:id/duplicate {title?,copySlots?}` — own offer only; paused copy, claimed/price-proof reset, categories + future slots copied.
- `GET /nexus/offers`; `POST /nexus/offers/:id/duplicate {targetVendorId?,title?,copySlots?}` — Nexus copy to same/another vendor, paused draft, vendor notified, Nexus audit. Nexus UI: collapsed by default, search + status + from-vendor filters, 10 at a time, Close button.
- Publish gate: vendor drafts always allowed; an offer goes live only when Nexus-approved AND current agreement signed (`publishGate`/`publishBlocked` in `/vendor/me` + create/patch responses; blocked publish saves as paused draft with reason). "Pending Nexus approval" notifications auto-clear once decided, so they never contradict the current pending counter (migration 014 cleans existing stale ones).
- Price proof = signed statement the normal/strikethrough price is genuinely charged (source menu/price list/till/vendor's own website-social/invoice); documents: registration+PAN/VAT most, licence only if trade needs it, citizenship only unregistered individuals, bank proof only payout-name mismatch; none required for drafts.
- `GET /vendor/analytics` also returns `daily[14]`, `weekly[8]`, `monthly[6]`, `bestSellers[]` with share, and `trends`.
- Vendor Business UI no longer shows Nexus audit; audit remains in Nexus.

## Booking journey + Money (27 Dec 2026, migration 011)
- One dynamic stage everywhere (`stage` + `stageLabel` on claims/orders):
  `awaiting_acceptance → confirmed → checked_in → redeemed`, endings
  `cancelled|no_show|expired|disputed`. Stored claim status unchanged;
  `checked_in_at` adds the optional arrived step. Most bookings need only
  accept (when the offer requires it) + one scan.
- `GET /vendor/orders?stage=action|awaiting_acceptance|confirmed|checked_in|redeemed|cancelled|all&search=&limit=&offset=`
  — action-first then slot time, server search/pagination (max 100/page),
  `counts` per stage for queue tabs. Scales to hundreds/day.
- `POST /vendor/orders/check-in {claimCode}` and `POST /vendor/orders/:id/check-in`
  — idempotent, customer notified. `POST /vendor/orders/redeem {claimCode}`
  accepts typed code or `SAVEGARA:` QR payload, atomic single-redeem
  (double scan = 409), auto-releases held payout + notifies/emails/webhooks.
  Vendor UI adds camera QR scan (BarcodeDetector where supported; typed
  code always works).
- `POST /vendor/orders/bulk-accept {ids[≤100]}` — busy-day accept, each
  customer notified. `POST /vendor/orders/:id/no-show {note?}` — confirmed,
  not checked-in only; held money stays held and Nexus is notified to
  decide refund/forfeit (no automatic split yet).
- `GET /claims/:id/timeline` — customer, their vendor, or Nexus only;
  `booking_events` records requested/confirmed/accepted/declined/
  checked-in/redeemed/cancelled/no-show/payout-paid/refunded with actor.
  Communication stays: in-app notifications + claim emails + private
  claim messages + vendor webhooks; Nexus only sees exceptions
  (refund due, no-show held money, guarantee cases).
- `GET /vendor/money` — purpose + `summary` (held / ready to pay out /
  paid out / refund due+refunded / commission / redeemed sales / collected
  at venue), `payoutDestination` with next action, 4-step `flow`, ledger
  with deal/code/method/reference. Money = only cash through SaveGara;
  Sales = total revenue incl. venue cash.

## Nexus invoicing — LIVE (migration 017)
- 🛡 `GET/PUT /nexus/company-profile` — enter legal/address/PAN-VAT,
  contacts and bank/eSewa/Khalti/FonePay once in Settings; invoices read it
- 🛡 `GET/PUT /nexus/invoice-profile` — compatibility view/write-through to
  central Company profile (13% VAT only when VAT-registered; PAN-only = 0%)
- 🛡 `GET /nexus/invoices?q=&status=` — CRM register + summary
  (invoiced/VAT/received/outstanding/overdue/credited)
- 🛡 `POST /nexus/invoices` — draft or issue; vendor by SG-V number/name,
  lines qty/unit/price/discount/VAT, fiscal-year sequence SG-INV-2083/84-0001
- 🛡 `GET/PATCH /nexus/invoices/:id` — PATCH draft only; issued = immutable
- 🛡 `POST /nexus/invoices/:id/issue` · `/send` (Resend email + PDF attached)
- 🛡 `GET /nexus/invoices/:id/pdf` — instant A4 invoice PDF
- 🛡 `POST /nexus/invoices/:id/payments` — partial/full received, method/ref
- 🛡 `POST /nexus/invoices/:id/credit-notes` — SG-CN sequence, VAT reversal
- 🛡 `POST /nexus/invoices/:id/void` — unpaid/uncredited only, reason required
- 🛡 `GET /nexus/export/invoices.csv`
- 🏪 `GET /vendor/invoices` · `GET /vendor/invoices/:id/pdf` — own issued only
- See `docs/INVOICING_NEPAL_AND_SWEDEN.md` for Nepal VAT/PAN/IRD notes and
  Swedish faktura requirements from the uploaded Fewa/Rara example.

## Admin contract, Money, audit, account security (28 Dec 2026)

Requires migration `022-admin-contract-money-audit-security.sql` before deploy.

- `GET /api/v1/vendor/contract/signed-copy.pdf`
- `GET /api/v1/nexus/vendors/:id/contract/signed-copy.pdf`
- `POST /api/v1/nexus/vendors/:id/contract/acknowledge`
- `POST /api/v1/nexus/vendors/:id/contract/remind`
- `GET /api/v1/nexus/money?q&ledgerKind&days=7|30|90|365&page&pageSize` —
  summary/actions, accounting KPIs data, daily cash/ledger charts, accounts
  summary, receivables aging, Nepal VAT summary, payables/general ledger
- `GET /api/v1/nexus/audit?q&category&severity&action&actorId&entityKind&vendorId&vendorVisible&from&to&page&pageSize`
- `GET /api/v1/nexus/export/audit.csv` — same filters, max 10,000 rows
- `GET /api/v1/nexus/me/security`
- `POST /api/v1/nexus/me/sessions/:id/revoke`
- `POST /api/v1/nexus/me/sessions/revoke-others`
- `POST /api/v1/nexus/me/2fa/setup|confirm|disable|recovery-codes`
- `POST /api/v1/nexus/auth/login/2fa` — challenge token + authenticator/recovery code
- `POST /api/v1/nexus/users/:id/2fa/reset` — another Super Admin, identity check required
- Temporary Nexus passwords return `403 password_change_required` for Nexus APIs
  until replaced (only `/nexus/me`, password change and logout are allowed).


## Nexus cleanup roles/support/archive (28 Dec 2026)

Requires migration `023-nexus-roles-support-archive.sql` before deploy.

- `GET /api/v1/nexus/roles` — built-in presets + custom roles + permission catalogue
- `POST /api/v1/nexus/roles` `{name,description,permissions[]}` — Super Admin
- `PATCH /api/v1/nexus/roles/:id` — edit/deactivate custom role
- `DELETE /api/v1/nexus/roles/:id` — only when no members use it
- `POST /api/v1/nexus/users` / `PATCH /api/v1/nexus/users/:id` accept `roleId`
- `GET /api/v1/nexus/me` and `/nexus/users` return `roleId`, `roleName`, `permissions`
- Support categories include `customer`, `deal`, `account_password`,
  `webpage_app` (legacy `account`/`technical` still map to the right desk)
