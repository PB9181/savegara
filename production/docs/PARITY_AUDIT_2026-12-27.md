# SaveGara parity audit — Muse prototype vs production (27 Dec 2026)

**Honest answer: Silver is partly right.** The Muse prototype still feels
more complete as a *product demo*: richer screens, guided flows, Dev/QA/
Coming-Soon tooling and polish. Production (app.savegara.com) is more real
underneath — Silver's own GitHub/Cloudflare/D1/R2, real accounts, claim/
redeem loop tested live, email password reset working — but several
prototype features are missing, weaker, skeleton-only, or ported but not yet
tested by Silver on a phone. Production must not be called "the same" yet.

Method: production code/routes audit (45 tables, ~110 API routes) vs the
prototype feature inventory recorded 24–26 Dec 2026. "Ported, untested"
means code + tests exist but Silver has not confirmed it live.

## Missing in production (prototype has it)

- ~~AI offer copywriter / video / multi-photo~~ — **closed in parity batch 2,
  27 Dec 2026** as a template/rule-based copywriter (English + Roman Nepali,
  honestly labelled not an AI model), 8-photo gallery and video URL
  (YouTube/Vimeo/mp4). Direct video file upload still not built.
- ~~Vendor slot creation UI, accept/decline + messaging, QR Wallet/poster~~
  — **closed in parity batch 1, 27 Dec 2026** (untested by Silver live yet).
- ~~Vendor documents, opening hours, payout details~~ — **closed in batch 2**
  (private R2 documents + Nexus review; hours/holidays on deal page; payout
  AES-GCM encrypted, needs `PAYOUT_ENCRYPTION_KEY` secret added in Cloudflare
  before vendors can save details).
- ~~Owner Dev page~~ — **closed in final polish, 27 Dec 2026**: Nexus
  Dev/QA tab (system checks, launch-gate counts, QA checklist, playbooks,
  Coming Soon toggle with visitor gate + claims paused + owner preview).
  No demo/Test data seeding into production, deliberately.
- ~~PWA depth~~ — **closed in batch 2** (service worker offline shell +
  last-seen deals, install prompt/iOS steps, update banner, 192/512 icons;
  not yet verified on Silver's phone).
- **SEO partly closed in batch 2**: meta/OG/Twitter/JSON-LD, dynamic
  sitemap.xml + robots.txt, category/deal deep links, share button.
  Still no SSR/prerender, so crawlers that don't run JS see generic meta.
- ~~Reports export~~ — **CSV closed in batch 2** (vendor orders/offers/money,
  Nexus vendors/claims/payouts). ~~PDF reports~~ — **closed in final polish** (vendor orders/money, Nexus claims/payouts).
- ~~Price-proof flow~~ — **closed in batch 2** (vendor attestation screen +
  Nexus verify queue + customer badge; price change resets).
- ~~Countdown timers + richer filter UI~~ — **closed in parity batch 1**
  (live countdowns; area/price/discount/payment/bookable/ending/rating).

## Weaker / skeleton in production

- **Payments**: manual eSewa/Khalti/FonePay/bank transaction-ID verification;
  no automatic checkout, refunds or payment webhooks (merchant approval +
  real payment IDs still needed). Nexus payout mark-paid added in batch 1 (records actual send;
  does not move money itself); refund execution still missing.
- **OTP/SMS**: no SMS provider; token/prepay claims blocked honestly,
  pay-at-venue works. Signup email not verified (password-reset email via
  Resend now works and was tested 27 Dec).
- **Delivery**: dynamic fee estimates only; no Pathao/inDrive API, vendor
  books rider manually.
- **Chatbot**: rule-based, grounded in live data — not an AI model.
- ~~**Webhooks**~~ — **delivery closed in final polish**: HMAC-signed
  POSTs, retry/backoff via cron, manual retry, SSRF guard. API keys +
  integration offers endpoint exist.
- ~~**Points**~~ — **redeem closed in final polish**: 100 pts = NPR 10 off
  claims (max 20%, platform-funded, decline refunds). Plus: manual verification, promo/early-access/member price
  ported.
- **Notifications**: in-app + claim emails via Resend (final polish);
  push/SMS still not connected, stated honestly in UI/API (501).
- **Contract**: now portal one-page + full + PDF downloads + digital sign
  with version/hash/signer/date (v2.1-draft) — still a draft needing Nepal
  lawyer review and registration/PAN/support placeholders.

## Ported but NOT yet Silver-tested live (do not claim parity)

Scratch-card rubbing animation + lucky wheel feel, delivery claim end to
end, reviews, saved deals/alerts, community + bill cashback, Plus early
access/member price/promo, vendor Sales analytics, branches/staff/API,
Nexus CRM/takeover/analytics/support/guarantee, contract re-sign (v2.1).

## Production stronger than prototype

Own source code/domain/hosting; real D1 database + R2 photos; hashed
passwords + sessions; self-service email reset (Resend, tested) + Nexus
one-time token fallback; audited secure vendor takeover; contract
acceptance hash record; API keys/rate limits; honest refusal where a
provider is missing instead of fake success.

## Priority to close the gap (suggested order)

1. Silver phone-test ported batches; fix what feels wrong vs prototype.
2. Vendor slots UI, accept/decline + messaging, QR Wallet/poster.
3. Payout details + Nexus mark-paid/refund execution; publish payment IDs;
   one real token test.
4. SMS OTP provider; vendor email/push claim alerts.
5. AI copywriter, multi-photo/video, richer filters/countdowns.
6. PWA service worker/offline/install; SEO landing pages; CSV/PDF reports.
7. Dev/QA/Coming-Soon tooling if still wanted outside Nexus.
