# SaveGara — work done without Silver (26 Dec evening) + tomorrow checklist

Production core was already live at https://app.savegara.com/ (customer,
/vendor, /nexus), D1 `savegara-db`, R2 `savegara-media`, GitHub
PB9181/savegara `production/`. Silver scratched +10 points, then asked Brew
to keep working and keep the work for tomorrow. **Nothing below is pushed to
GitHub or deployed yet** — commits are local only, ready to upload.

## Commits (local, on top of 86d2f79 Plus/scratch/chat)

| Batch | Commit | What |
|---|---|---|
| A Delivery | `ee171a6` | Vendor delivery settings (partners Pathao/inDrive/own rider, areas, prep, base/per-km/peak/express fees, free threshold), dynamic quote API, customer visit-vs-delivery choice at claim with address/distance/partner/speed + estimate, delivery fee in balance, vendor dispatch status (accepted/dispatched/delivered) + customer notification, Wallet delivery line |
| B Community | `154a917` | Verified reviews (redeemed claims only) + vendor reply + report; saved deals + price watch; keyword/category/price alerts with live matches; community spotted deals (Nexus moderation, +25 scout points, voting); deal reports (3 reports auto-pause); bill-upload cashback 5% points cap 500, duplicate-bill guard, vendor/Nexus approve |
| C Nexus | `343d121` | CRM vendor detail/stage/notes, suspend/reactivate with reason, customers + segments + block, **secure takeover** (Super Admin only, reason + typed TAKEOVER, vendor notified, vendor-visible audit, end revokes session), analytics (funnel/daily/category/top vendors), API monitoring + key revoke, audit log, support tickets, Purchase Guarantee open/resolve (refund/rebook/points/rejected), community/review moderation |
| D Vendor+Plus+FX | `8362c0d` | Vendor analytics (today/week/month/quarter/year/total, growth, AOV, conversion, hourly heatmap, weekday, peak vs off-peak Kathmandu, by-offer, repeat customers, forecast, recommendations), branches CRUD, staff/roles, API keys (shown once, hashed, scopes, rate limit + request logs) + integration offers endpoint + webhooks, Plus early-access window enforcement, member price, promo codes (trial/percent, Nexus create, customer redeem), Nexus settings (Plus prices, founding-price test NPR 199/1,499, payment details, coming soon), Plus card vendor verify, customer landing (why/how/categories/business/FAQ), **real finger/mouse scratch-card canvas** (foil erased by pointer, % scratched, auto-reveal) and **lucky-draw wheel animation** (spin easing, lands entry-confirmed) |

Verification: `npm test` **14/14**, `npm run build` ✅ (JS ~329 kB, gzip ~96 kB),
typecheck ✅. Migrations 001–004 each run twice idempotently; fresh schema
= 44 tables.

## Tomorrow — exact steps for Silver (one at a time, with Brew)

1. **Upload to GitHub** PB9181/savegara (Brew does browser upload, Silver
   signed in): the 17 files listed below, preserving paths.
2. **Cloudflare** savegara-app-test → Deployments → latest **Build** row →
   Retry build. Wait Ready.
3. **D1 migrations** (Storage & databases → D1 `savegara-db` → Explore Data):
   paste each file → Run dropdown → **Run all in sequence**:
   - `database/migrations/002-delivery.sql` (2 tables + index)
   - `database/migrations/003-community.sql` (6 tables + indexes)
   - `database/migrations/004-nexus.sql` (3 tables + indexes)
   (001-rewards already run 26 Dec, 6/6.)
4. **Test together on app.savegara.com**: Rewards scratch card (rub it),
   lucky wheel, Vendor Edit offer → delivery both + Plus early/member price,
   customer delivery claim, review after redeem, Nexus CRM + takeover,
   promo FOUNDING30.
5. Fix the test deal title “Dull” → “Full” and swap corn photo when ready
   (intentional test, Silver confirmed).

## Upload list (17 files, paths preserved)

1. `production/database/migrations/002-delivery.sql`
2. `production/database/migrations/003-community.sql`
3. `production/database/migrations/004-nexus.sql`
4. `production/database/schema.sql`
5. `production/src/server/app.ts`
6. `production/src/customer/App.tsx`
7. `production/src/customer/Extras.tsx`
8. `production/src/customer/RewardsFx.tsx`
9. `production/src/customer/app.css`
10. `production/src/vendor/App.tsx`
11. `production/src/vendor/Extras.tsx`
12. `production/src/nexus/App.tsx`
13. `production/src/nexus/Extras.tsx`
14. `production/src/shared/api.ts`
15. `production/src/shared/portal-api.ts`
16. `production/src/shared/portal.css`
17. `production/tests/api.test.ts`
(+ this report: `production/docs/TOMORROW_REPORT_2026-12-27.md`)

## Honest limits (still skeleton / not connected)

- Delivery: estimates only. Pathao/inDrive merchant APIs not connected;
  vendor books rider, rider confirms final fare.
- Payments: manual transaction-ID verification only. Automatic
  eSewa/Khalti/FonePay checkout needs merchant approval + keys. Payment IDs
  still to publish (Nexus settings now supports it).
- OTP: no SMS/email provider — production refuses honestly; pay-at-venue
  claims work, token/prepay need verified mobile once provider connects.
- Chat: rule-based live guide, not an AI model.
- Webhooks: created + secret shown once, delivery worker not connected.
- Points: earn (scratch/cashback/guarantee/community) — spend/redemption
  catalogue not yet.
- www.savegara.com stays coming-soon; app.savegara.com is production test.
  Do not share publicly until Coming Soon / supply decision.
- Still to port/polish later: QR poster generator, vendor monthly report
  PDF/CSV, SEO landing pages, native app (PWA first), email/SMS provider,
  business registration/PAN/bank/merchant applications, lawyer contract
  review, real vendor supply toward soft launch (15 vendors / 30 deals).
