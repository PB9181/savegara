# SaveGara

Save gara! Nepal's deals, coupons & last-minute offers in one app.
Launching soon in Kathmandu Valley — https://savegara.com

## What's here
- `website/` — coming-soon site for Cloudflare (index.html + logo)
- `social/` — logo, launch graphics and ready-to-post captions
- `docs/` — launch plan, competitive blueprint, MVP market comparison,
  competitor gaps, money-flow plan

## Status (25 Dec 2026)
- Domain savegara.com bought (Cloudflare); coming-soon site live,
  app.savegara.com redirects to the app link
- Social secured: Instagram @savegara, Facebook facebook.com/savegara,
  YouTube @savegara (TikTok skipped for now, WhatsApp at go-live, no X)
- App prototype built in Muse space (slug `landing-page-for-both-ideas`):
  customer deals home (search, 16 categories, filters, saved deals,
  countdowns, coupons wallet, slot booking, delivery estimates),
  Scratch & Win + lucky draw, SaveGara Plus subscription,
  customer verification (mobile OTP, test mode until SMS provider),
  real-time offer flow (inventory/slot capacity, vendor notifications,
  customer entitlement code/QR, in-app messaging)
- Separate Vendor Portal (self-service: Today bookings, offers editor,
  sales/peak-off-peak analytics, orders, money/payouts, business profile,
  staff/API) + Nexus Super Admin (exceptions, onboarding approval, CRM,
  API monitoring, audit log, secure vendor takeover)
- Admin (future business admin) kept separate from owner-only Dev page
  (Demo/Test, QA, Coming Soon, Launch Command, playbooks)
- Ask SaveGara chatbot grounded in live data, human escalation to Admin
- Vendor contract acceptance in onboarding (7 sections, recorded
  acceptance; draft pending Nepal lawyer review)
- Installable customer PWA (manifest, icons, install banner);
  native store app later
- Always-light, trustworthy Groupon-style design (white/soft grey,
  navy text, green primary, orange/gold for discounts/urgency)
- Money flow: SaveGara holds only its commission, taken as a slice of
  the vendor's agreed customer discount. The customer pays that booking
  fee to SaveGara and pays the venue price to the vendor. Example:
  25% agreed discount and 10% commission leaves the customer 15%.
  Existing pay-at-venue, token and prepay claims keep the old rule.
  Fee payment supports eSewa, Khalti, Fonepay/QR and bank, with
  transaction-ID confirmation until merchant APIs are connected.
- Clean real-business start 25 Dec: all pre-created test vendors/deals
  deleted; Silver created first vendor (Thamel Spa and Sauna, Thamel),
  published first offer, customer claim + vendor redemption worked
  end to end on 25 Dec 2026
- Targets: tech ready 31 Dec 2026, soft launch 7 Jan 2027,
  full launch by 24 Jan 2027, Kathmandu Valley first

## Important: app code
The app prototype code and database live inside the Muse space and are
not exportable as files yet, so they are not in this repo. This repo
holds the coming-soon website, social graphics and strategy docs.
The production codebase (GitHub → Cloudflare + database) will be added
here in the production phase.

## Deploy coming-soon site
Cloudflare Workers/Pages → connect this GitHub repo →
build output directory: `website` → custom domain: savegara.com
