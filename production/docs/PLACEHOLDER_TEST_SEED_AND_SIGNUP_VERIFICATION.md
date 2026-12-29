# Placeholder test vendors + signup verification — run order

## What Silver asked

1. If someone signs up as customer/vendor now, do they get an email
   authentication message, or is the account just created? Spam filtering
   from the beginning; in future both email **and** phone number to open
   an account.
2. Create 1 placeholder vendor per category, 2 deals each, any pictures /
   prices, different Kathmandu Valley addresses — just to see whether all
   functionality makes sense.

## Answer on signup (after migration 025 + deploy)

Before 025: the account was just created, no authentication email
(customer email was even optional).

Now (migration `025-email-verification-signup-spam.sql`, already built):

- **Both email + mobile are required** for customer and vendor signup.
- A **verification email** is sent at signup (Resend): one-time link,
  24-hour expiry, only the SHA-256 hash is stored. The link opens a
  `/verify-email` page; tapping the button verifies (mail scanners that
  pre-open links cannot burn it).
- **Resend** is available (signed-in banner in Profile / Vendor Portal,
  60-second cooldown, max 5/day; signed-out resend answers generically so
  nobody can probe which emails are registered).
- **Spam layers:** disposable-email domains blocked (incl. subdomains),
  `+tag` / Gmail-dot duplicates blocked, honeypot field on both signup
  forms, signup rate limits, optional Cloudflare Turnstile captcha
  (enforced only when `TURNSTILE_SITE_KEY` var + `TURNSTILE_SECRET_KEY`
  secret are set in Cloudflare).
- **Unverified accounts can do little:** customers can browse/save and
  hold 1 active pay-at-venue claim; Plus, Scratch, draw, support tickets,
  community posts and points redemption stay locked until verified.
  Vendors can draft but **cannot publish** until email verified (publish
  gate = Nexus approval + signed contract + verified email).
- **Phone:** mobile is collected and unique for customers; vendor mobile
  is collected and `mobile_verified_at` is ready. SMS OTP itself still
  needs an SMS provider — it is **not faked**; token/prepay stays gated
  until a provider is connected. Email OTP codes are real via Resend.
- Existing accounts (Thamel Spa, Silver's customer account) are
  grandfathered as email-verified by migration 025 so nothing breaks.

## Placeholder seed

`database/seed-placeholder-test.sql`:

- **18 categories × 1 vendor × 2 deals = 18 vendors, 36 live deals.**
  Dental, Health, Food & Drink, Spa & Wellness, Stays, Education,
  Schools, Recreation, Groceries, Salon, Fitness, Bus & Airlines,
  Lifestyle, Fashion, Beauty, Electronics, Entertainment, Travel.
- Different Kathmandu Valley areas with real map pins + Plus Codes:
  Baneshwor, Maharajgunj, Jhamsikhel, Lazimpat, Bhaktapur Durbar Square,
  Bagbazar, Budhanilkantha, Kirtipur, Kalanki, Durbar Marg, Pulchowk,
  Gongabu, Boudha, New Road, Kumaripati, Sankhamul, Sundhara, Patan Dhoka.
- Category pictures (Unsplash image URLs), varied NPR prices/discounts,
  member prices on some, 2 Plus-member-only deals, flash/last-minute/
  coupon/bundle/discount types, pay-at-venue / token / full-prepay mix,
  bookable deals with time slots (capacity, peak slot), accept-required
  on some, delivery mode on food/groceries/fashion/electronics.
- **Clearly TEST:** every business and deal title starts `[TEST]`,
  descriptions say "Not a real offer — do not pay or travel for it",
  IDs start `test_`, emails are `@test.savegara.invalid`, mobiles are
  `98000000xx` placeholders, `vendor_number` is NULL so no SG-V registry
  numbers are consumed, and staff `password_hash` is deliberately
  unusable — **there is no public login** for test vendors. Inspect a
  vendor portal via **Nexus → Vendors → Manage → Takeover**.
- Contract acceptance rows are TEST-labelled and pre-acknowledged (only
  if the current contract row already exists), so the publish gate passes
  under takeover without polluting the real contract queue.
- Idempotent (`INSERT OR IGNORE`): pasting again does not duplicate and
  does not overwrite edits made while testing.
- **Remove before public launch** with
  `database/seed-placeholder-test-cleanup.sql` — deletes only
  `test_vendor_%` / `test_deal_%` rows plus claims/payments/reviews/
  notifications created while testing them. Safe to run twice.

## Exact order for Silver (one step at a time)

1. D1 Studio: run migration **024** (if not already done), then
   migration **025** — paste file, Run dropdown → "Run all in sequence".
2. Cloudflare: retry the first/topmost **Build** row once (deploys the
   audit + Community-removal + email-verification code).
3. Test signup: new customer (email + mobile required, verification
   email arrives, link verifies, Profile banner disappears); disposable
   email is rejected; vendor signup shows the verify banner and publish
   is blocked until verified.
4. D1 Studio: paste `database/seed-placeholder-test.sql` whole →
   "Run all in sequence".
5. Phone-check: Home shows all categories with deals, Nearby finds pins
   around the valley, deal page map/Where to redeem, filters, Grab deal
   (pay-at-venue, token, Plus-only), Wallet code, then Nexus takeover of
   a `[TEST]` vendor to accept/redeem.
6. Before real launch: run `database/seed-placeholder-test-cleanup.sql`
   and confirm the three check counts are 0.

## Honest limits

- Placeholder pictures are stock image URLs, not vendor photos.
- Token/full-prepay placeholder deals exercise the manual payment
  skeleton only; no real money should be sent for `[TEST]` deals.
- SMS phone verification, push and automatic payments still need
  providers/merchant approval.
