# SaveGara — Money-Flow Plan

**Question answered:** How do we make money, should customers pay us or the vendor, how do we know a booking came from SaveGara, what accounts do we need, and how does it actually work day to day in Nepal?

**Short answer:** Use a **hybrid, phased model**.

1. **Start (soft launch): pay at venue + small token where needed + vendor pays commission after redemption.** Lowest trust barrier, no need to hold large customer money.
2. **Grow (once merchant accounts + trust exist): customer pays SaveGara in full for selected deals, SaveGara settles the vendor minus commission.** Better control, fewer no-shows, stronger cash flow.
3. **Always in parallel: SaveGara Plus subscription** paid directly to SaveGara. This is our own recurring revenue and does not depend on vendor settlement.

Rule that protects everything: **No claim code / QR redeemed = no proven SaveGara sale = no commission.** Every rupee must be tied to a code, a slot, a branch and a ledger entry.

---

## 1. Nepal realities we must design for

- **Cash is still normal.** Many customers prefer cash at venue, or eSewa/Khalti/FonePay QR. Forcing full prepayment on day 1 will kill conversion, especially for a new brand.
- **Trust is earned at the counter.** First-time customers trust the dental clinic / restaurant they can see more than a new app. Let them pay where they feel safe, then move them to prepay as trust grows.
- **Vendors hate upfront fees.** A new platform asking for listing money before sending customers will get rejected. Pitch: *“Free to join. You only pay when we send a paying customer.”*
- **Wallets are for convenience, not magic.** eSewa, Khalti and FonePay/NepalQR are widely used, but merchant onboarding needs a registered business, PAN/VAT and bank details. Until approved, manual verification (customer sends money, submits transaction ID, we verify) is the bridge.
- **WhatsApp is the real support desk.** Confirmations, reminders, reschedules and disputes will happen on WhatsApp first. Design money flows so staff can verify a payment from a screenshot + transaction ID in under a minute.
- **Ground staff must never handle cash.** No collecting commission in cash, no holding customer money, no personal eSewa/Khalti accounts for business money. Everything goes to the business account / merchant QR, with a ledger entry. This prevents leakage, disputes and tax mess.

---

## 2. The three money models

### Model A — Pay at venue + vendor commission invoice (START HERE)

Customer books/claims on SaveGara, pays the vendor directly at the venue (cash / vendor QR / card). Vendor redeems the claim code. SaveGara invoices the vendor commission weekly.

**Pros**
- Easiest to sell to vendors: no upfront fee, they keep cash flow.
- Easiest for customers: pay where they trust, no fear of a new app holding money.
- SaveGara does not hold customer funds, so refund liability is small.
- Works before merchant API approval.

**Cons**
- Commission collection is a chase: vendor must pay us later.
- Leakage risk: vendor tells customer “cancel the code, pay me directly, I’ll give same price” to avoid commission.
- No-show risk is higher if nothing is prepaid.

**Mitigations**
- Weekly settlement, small amounts, auto-generated invoice from redeemed codes only.
- Token (Model B-lite) for high-value / limited-slot deals.
- Vendor terms: dishonouring a valid code or bypassing commission = pause listing; Purchase Guarantee for customers.
- Start with vendors ground staff can visit weekly; relationship + footfall data beats threats.

**Best for:** food, spa, salon, recreation, first-time vendor relationships, any deal under ~NPR 1,500.

### Model B — Customer pays SaveGara, SaveGara settles vendor (GROW INTO THIS)

Customer pays SaveGara the deal price (full) or a booking token (part) via eSewa/Khalti/FonePay/bank. After redemption, SaveGara pays vendor: collected amount − commission − any agreed fees. If only a token was collected, customer pays the balance at venue.

**Pros**
- Commission is deducted before payout — no chasing.
- Prepayment cuts no-shows and proves demand.
- SaveGara controls refund / rebook / guarantee.
- Better data: payment + redemption = complete funnel.

**Cons**
- Needs registered business, business bank account, merchant accounts, refund process.
- SaveGara holds customer money: must keep clean ledger, never mix with operating cash, settle on time or vendors churn.
- Payment fees (~negotiated with merchant provider) eat margin; confirm rates in writing.
- Chargebacks/disputes and failed-payment support land on us.

**Best for:** dental, health checkups, stays, education deposits, limited slots, Plus member prices, any deal where no-show costs the vendor real money.

**Token variant (recommended bridge):** Customer pays **NPR 500 token** to SaveGara to lock the slot, pays balance at venue. Token is adjusted in the bill or kept as booking fee per deal terms — must be stated before payment. This gives commitment without asking for full prepayment from a new brand.

### Model C — SaveGara Plus subscription (OUR OWN MONEY)

Customer pays SaveGara directly: **NPR 299/month or NPR 2,499/year** (test founding NPR 199/month or NPR 1,499/year against Dami Card’s NPR 300/month / 1,500/year anchor). Members get early access, member-only deals, member prices, show-&-save QR card, 2× points, selected free delivery.

**Pros**
- Recurring, predictable, 100% ours (minus payment fee).
- Members redeem more often → vendors love us more → better deals → more members. Flywheel.
- No vendor settlement involved.

**Cons**
- Only sells if there are enough real deals every week. Do not push paid Plus hard until 30+ live deals/week; use free-trial promo codes first.
- Churn if savings are not visible: show “You saved NPR X with Plus” counter.

**Maths:** 100 members × NPR 299 = **NPR 29,900/month**. 500 members = **NPR 149,500/month** before payment fees. That alone can cover lean operating costs if deal supply is real.

### Recommended hybrid by category

| Category | Start | Later |
|---|---|---|
| Food, café, spa, salon, recreation | A: pay at venue, 8–12% commission | A + optional token for peak slots |
| Dental, health checkup, clinic | B-token: NPR 500 token, 10–15% commission | B full prepay for packages |
| Stays, experiences, tickets | B-token or full prepay, 10–15% | B full prepay |
| Education, schools | Lead + deposit token, 10–15% on enrolled/paid | Milestone settlement |
| Grocery coupons | A: pay at store, 5–8% or flat fee | Vendor-funded cashback points |
| Plus, featured boost, vendor subscription | Paid to SaveGara directly | Same |

---

## 3. Exact flows with NPR examples

### Example 1 — Dental deal, token model

Deal: Dental cleaning + checkup. Normal price **NPR 5,000**, SaveGara price **NPR 2,999**. Commission **12%**.

1. Customer sees deal, picks branch + date/time slot, taps Grab Deal.
2. App shows clearly: “Pay NPR 500 token now to lock slot. Pay NPR 2,499 at clinic. Total NPR 2,999.”
3. Customer pays NPR 500 to SaveGara via eSewa/Khalti/FonePay QR/bank, submits transaction ID (later: automatic checkout).
4. Admin/vendor verifies payment → claim code + QR issued, slot reserved, WhatsApp confirmation sent.
5. Customer visits clinic, shows code/QR. Staff enter/scan code → **redeemed**. This is the proof of sale.
6. Customer pays NPR 2,499 at clinic (cash/QR/card).
7. Money split:
   - Total deal value: NPR 2,999
   - SaveGara commission 12% = **NPR 360** (rounded)
   - Vendor should receive total: NPR 2,999 − 360 = **NPR 2,639**
   - Vendor already collected NPR 2,499 at counter, SaveGara collected NPR 500 token.
   - Settlement: SaveGara pays vendor NPR 2,639 − 2,499 = **NPR 140**, or nets it against other deals that week.
8. If customer no-shows: token handling per terms shown before payment (e.g. one free reschedule; second no-show token forfeited, split vendor/SaveGara as agreed in vendor contract).

Why this works: clinic gets a committed patient, customer risks only NPR 500 with a new brand, SaveGara commission is already mostly covered by the token.

### Example 2 — Food deal, pay-at-venue model

Deal: Momo + drink combo. Normal **NPR 1,000**, SaveGara price **NPR 699**. Commission **10%**.

1. Customer claims deal, gets code/QR, validity window shown (e.g. today 4–8 pm, branch specified).
2. Customer goes to restaurant, shows code before ordering/billing.
3. Staff redeem code in vendor dashboard (5 seconds). Code becomes used, cannot be reused.
4. Customer pays **NPR 699** directly to restaurant.
5. SaveGara ledger adds: redemption NPR 699, commission due **NPR 70** (10%, rounded).
6. End of week: restaurant had, say, 40 redemptions totalling NPR 27,960 in SaveGara sales. Commission invoice = **NPR 2,796**. Vendor pays SaveGara by bank/wallet transfer against invoice. Ground staff do not collect cash.
7. Vendor report shows: claims, redemptions, conversion, top deal, commission — so the invoice feels earned, not taxed.

### Example 3 — Full prepay model (later, high trust)

Deal: Spa package NPR 3,500 → **NPR 1,999**, commission 12%.

1. Customer pays **NPR 1,999** to SaveGara.
2. Code issued, slot booked.
3. Vendor redeems code at visit.
4. Settlement after redemption (not before): vendor receives NPR 1,999 − 12% (NPR 240) = **NPR 1,759**, minus any payment fee share agreed in contract.
5. If vendor cancels/dishonours: SaveGara refunds customer or rebooks under Purchase Guarantee; vendor is not settled.

**Settlement timing rule:** Never settle full-prepay money before redemption, except trusted vendors on agreed terms. Redemption is the trigger.

### Example 4 — Plus subscription

1. Customer chooses Plus NPR 299/month, pays SaveGara via wallet/QR/bank, submits transaction ID (later automatic).
2. Admin verifies → Plus active 30 days, member QR card issued, early-access/member prices unlock.
3. No auto-charge until a proper recurring payment method exists; send renewal reminder 3 days before expiry.
4. Member savings counter tracks member-price savings + token/delivery benefits.
5. Promo codes can grant free trial days; trial converts only if customer pays — no silent charging.

### Example 5 — Featured boost / vendor subscription

- Featured deal boost: **NPR 999** for 7 days homepage/rail placement, paid by vendor to SaveGara before boost starts. Only boost deals with photo, real discount, enough inventory.
- Later vendor subscription: NPR 1,999–4,999/month for lower commission, analytics, QR posters, priority support. Only sell after vendor has seen redemptions; never as day-1 listing fee.

---

## 4. How we know they booked from us — attribution

This is the heart of the business. A coupon site does not “hope” vendors report sales. It creates proof at claim and redemption.

### The chain of proof

1. **Claim created:** customer account/phone, deal ID, vendor, branch, slot, price, commission %, expiry, unique claim code + QR. One code, one use.
2. **Payment linked (if token/full):** transaction ID, amount, method, verified by whom, timestamp.
3. **Reminder:** WhatsApp/app notification before slot/expiry with code.
4. **Redemption:** vendor staff scan QR or type code in vendor dashboard. System checks: valid, not expired, right branch, slot window, not already used. Success = timestamp, staff/vendor account, branch.
5. **Ledger entry auto-created:** gross amount, commission %, commission due, token collected, balance at venue, net settlement.
6. **Customer confirmation:** “Redeemed at [vendor], you saved NPR X” + review prompt. If customer says it was not redeemed, dispute flow opens.
7. **Invoice/settlement generated only from redeemed codes.** Claimed-but-not-redeemed = no commission. This is the vendor pitch and the trust rule.

### Anti-leakage (vendor bypass)

- **Customer incentive to use code:** member price, points, guarantee, scratch entry only count when code is redeemed. Tell customers: “No code = no SaveGara price/guarantee.”
- **Price-proof:** vendor attests normal price; SaveGara price must not be available walk-in during deal period (contract clause).
- **Mystery checks:** ground staff occasionally claim/redeem like customers; report-dead-deal and wrong-price reports auto-pause after repeated flags.
- **Data transparency:** vendor sees claims vs redemptions. If claims are high and redemptions mysteriously low, that is a conversation with evidence.
- **Plus QR visits:** show-&-save visits logged even when no deal code, proving footfall.
- **Consequence ladder:** warning → pause featured → pause listing → remove. Written in vendor agreement, applied calmly.

### Anti-fraud (customer side)

- One active claim per customer per deal; code single-use; expiry enforced.
- Phone/account verification before high-value claims; duplicate-claim and failed-code attempts logged as trust flags.
- Token required for limited slots; no-show rules shown before payment.
- Bill-upload cashback: photo + amount + vendor + date, duplicate bill detection, monthly caps, vendor/admin verification before points.
- Staff accounts per branch; vendor owner sees who redeemed what.

---

## 5. Accounts needed — “will there be an account?”

Yes. Several, and they must be separate and clean.

### SaveGara accounts

1. **Registered business** in SaveGara name (company/firm as advised locally), PAN/VAT as applicable.
2. **Business bank account** in business name. All vendor settlements, commission receipts, Plus and token money flow here or through merchant accounts linked to it. Never personal accounts.
3. **FonePay/NepalQR merchant QR** via partner bank — fastest way to accept QR payments as a business.
4. **Khalti merchant account** — wallet + e-banking/mobile banking gateway when approved.
5. **eSewa merchant account** — ePay/wallet acceptance when approved.
6. **Accounting ledger** (app Admin + spreadsheet/accounting software export): every claim, payment, redemption, commission, settlement, refund, Plus payment. Reconcile weekly: bank/wallet statements vs ledger.
7. Later: card payment gateway, Pathao/inDrive merchant accounts if delivery volume justifies.

### Vendor accounts

- Vendor dashboard account (ID/password) per business, branch staff logins.
- Vendor payout details on file: bank account name/number/bank, or wallet ID for settlement; PAN/VAT details for invoicing; authorised contact + WhatsApp.
- Signed vendor agreement: commission %, token/no-show split, price-proof, honour-code obligation, settlement cycle, refund/guarantee handling, termination.

### Customer accounts

- Phone-first account, coupons wallet, Plus status, points, saved deals, alerts.
- Payment is by wallet/QR/bank transfer; we do not store card details. Automatic checkout later via merchant gateway only.

### Money segregation rule

Customer token/full-prepay money held before redemption is **not our revenue**. Ledger must show: collected → held → redeemed → commission earned → vendor payable → settled. Only commission, Plus, featured and vendor-subscription fees are SaveGara revenue.

---

## 6. Settlement cycle, invoicing and tax caution

### Weekly rhythm (recommended)

- **Monday:** system generates per-vendor report for previous week: redemptions, gross, commission, tokens collected, net payable/receivable.
- **Tuesday:** Admin checks disputes, no-shows, guarantee cases; approves settlement.
- **Wednesday:** pay vendors who are owed money (token/full-prepay net) by bank transfer; send invoices to pay-at-venue vendors who owe commission.
- **By Friday:** commission invoices due; reminder on WhatsApp with report link.
- **Overdue:** pause new featured boosts first, then pause listing if unpaid beyond agreed days (e.g. 14 days), while honouring already-issued customer codes.

Small vendors: weekly is trust-building. Larger vendors later: twice-weekly or monthly by contract. Never let receivables grow silently.

### Invoicing

- Each commission invoice references redeemed claim codes, period, gross, rate, commission, taxes if applicable, due date, payment details.
- Vendor settlement statement references the same codes and amounts paid out.
- Keep digital copies; export CSV/JSON from Admin for accountant.

### Tax / VAT / PAN — caution, not advice

This plan is **not tax or legal advice**. Before taking customer money at scale, confirm with a Nepal accountant/lawyer:

- Business registration type, PAN vs VAT registration thresholds and obligations.
- Whether commission, Plus, featured fees need VAT invoices; how vendor invoices/receipts should be issued.
- Tax deduction at source (TDS) applicability on payments/commissions, if any.
- Consumer protection, refund, advertising/discount claims, health/education advertising restrictions.
- Data privacy for customer phone/payment records.
- Trademark filing for SaveGara; domain/social ownership in business name.

Do not guess tax treatment in vendor contracts. Put “taxes as applicable under Nepal law, confirmed in writing” and get professional review.

---

## 7. Refunds, no-show, cancellation

Publish these rules before taking money; show them at claim/payment.

| Situation | Rule (recommended) |
|---|---|
| Customer cancels before slot (e.g. 4+ hours) | Free reschedule once or token refund/credit |
| Customer no-show, no notice | Token forfeited per terms; split agreed with vendor; Plus members get one grace |
| Vendor cancels / closed / dishonours code | Full token/full refund or free rebook + points credit; vendor not settled; trust flag |
| Deal expired before claim use | Code expires; token refunded if vendor could not serve, credited if customer simply forgot — state clearly |
| Wrong price charged at venue | Customer reports with bill; guarantee case; vendor refunds difference or SaveGara credits and deducts from settlement |
| Payment taken but code not issued (system/verification fail) | Verify transaction ID; issue code or refund within stated days |
| Plus cancellation | No auto-renew surprise; access until period end; refund only if service not provided / duplicate payment |

Refund method: original wallet/bank where possible, else SaveGara credit with customer consent. Every refund gets ledger entry + reason + approver.

---

## 8. Commission and revenue lines

### Commission by category (pay on redemption)

- Dental / health / clinic packages: **10–15%**
- Education / schools (on paid enrolment/deposit): **10–15%**
- Stays / experiences / recreation: **10–15%**
- Food / café / spa / salon: **8–12%**
- Grocery / retail coupons: **5–8%** or flat per redemption
- Delivery orders: commission on deal value; delivery fee passed to rider/partner, not hidden markup at start

Pitch line: *“Hotels pay big booking sites 15–20%. Food platforms take around a fifth. We charge less, only when a customer actually pays.”* Confirm competitor claims before using in sales material.

### Other revenue, in order

1. Redemption commission — core.
2. Plus subscription — recurring.
3. Featured boost NPR 999/week — only for quality deals.
4. Vendor subscription later — after proven redemptions.
5. Sponsored scratch/lucky draw — vendor funds prize, pays placement fee.
6. High-value lead generation — dental/health/education consultations.
7. Bank/wallet promotions — co-funded discounts when volume exists.
8. Gift cards — later, only with clean liability accounting.
9. Affiliate travel/transport — later, low priority.

**Never:** fake discounts, selling customer data, upfront listing fees before value, staff cash collection, expiring points punitively.

---

## 9. Unit economics and break-even

Illustrative, not a forecast. Confirm payment fees and costs.

- Average redeemed deal: **NPR 2,500**
- Blended commission: **11%** → **NPR 275 revenue per redemption**
- Payment cost if prepaid: roughly 1–2% of collected amount if merchant terms say so; on pay-at-venue, near zero for SaveGara.
- Support/ops variable cost per redemption must stay well below NPR 275: automation, WhatsApp templates, vendor self-redemption.

**Break-even illustration:** If lean monthly costs (hosting/tools, ground staff base, transport, phone/data, accounting, small marketing) are NPR 80,000, need about **291 redemptions/month** at NPR 275 = roughly **10 redemptions/day**, before Plus/featured income. With 200 Plus members (NPR 59,800/month gross), redemption target drops sharply.

**North-star metric: redemptions per week.** Claims, downloads, followers and signups are supporting metrics only. Money follows redeemed codes.

Weekly scoreboard:
- Live deals, active vendors, claims, redemptions, redemption rate (target >70%)
- Gross SaveGara sales, commission earned, commission collected, vendor payable ageing
- Token/full-prepay held vs settled, refunds, guarantee cases
- Plus members, trial conversion, churn, member savings
- Repeat customers, referral redemptions, support tickets, dispute rate (<3%)

---

## 10. Week 1–4 money setup

### Week 1 — foundations (tech + paperwork in parallel)
- Confirm business registration path, PAN/VAT advice, business bank account application.
- Apply FonePay/NepalQR merchant; start Khalti and eSewa merchant KYC.
- Finalise vendor agreement, refund/token terms, Plus terms, guarantee terms (lawyer review).
- Admin settings: commission defaults, token NPR 500, Plus prices, payment IDs placeholder → real IDs when issued.
- Test end-to-end with TEST vendors: claim → token verify → redeem → settlement report → invoice.

### Week 2 — first real vendors, Model A + token
- Onboard 15 vendors, 30 deals, commission in signed agreement, payout details collected.
- Pay-at-venue for food/spa; token for dental/health/stays.
- Daily reconciliation: payments verified, codes redeemed, disputes.
- First weekly settlement/invoice cycle, even if amounts are tiny. Trust is built by paying/reporting on time.

### Week 3 — closed soft launch
- Invite early list, Plus free-trial promo codes, founding price test.
- Featured boost only if deal quality/inventory proven.
- Measure redemption rate, no-shows, leakage signals, support load.
- Fix top 3 money frictions (payment verification speed, vendor redeem training, reminder timing).

### Week 4 — decide scale gates
- Public launch only if: 30+ vendors, 60+ deals, 50+ paid claims, >70% redemption, 2 clean settlement cycles, dispute rate low.
- If gates missed: keep closed, add supply, do not buy ads to hide weak supply.
- Negotiate merchant API checkout once manual volume proves demand.

---

## 11. Risks and controls

| Risk | Control |
|---|---|
| Vendor bypass / leakage | Code-only price/guarantee/points, price-proof, mystery checks, data conversation, pause ladder |
| Commission not paid | Weekly small invoices, report attached, pause boosts/listings, token/full-prepay for risky categories |
| Customer no-show | Token, reminders, reschedule once, slot capacity |
| Vendor dishonours deal | Guarantee refund/rebook, trust flag, auto-pause on repeated reports |
| Fake discount / inflated normal price | Price-proof attestation, spot checks, customer wrong-price reports |
| Payment fraud / fake screenshot | Transaction ID verification against merchant/bank record, never screenshot alone for high value |
| Staff cash leakage | No cash handling, business accounts only, ledger + weekly reconciliation, approvals for refunds |
| Holding customer money badly | Segregated ledger, settle after redemption weekly, refund rules published |
| Plus sold before deal supply | Trial first, push paid only at 30+ deals/week, savings counter |
| Tax/legal mistake | Accountant/lawyer before scale, written merchant fees, contracts reviewed |

---

## 12. The one-page explanation for vendors and customers

**For vendors:** “Joining is free. We bring customers with a SaveGara code. They book a slot, show the code, you redeem it in 5 seconds and collect payment as agreed. We only charge commission on redeemed codes, with a weekly report listing every code. No redemption, no commission.”

**For customers:** “Grab a deal, book your slot, pay token only where shown, show your code/QR at the venue and pay the SaveGara price. If the vendor does not honour a valid code, our Purchase Guarantee refunds or rebooks you.”

**For Silver/owner:** Money enters through commission, Plus, featured and later vendor plans. Proof enters through redeemed codes. Trust enters through weekly settlement, honest prices and fast refunds. Supply density in Kathmandu Valley is the moat; features alone are not.

---

## Decision needed from Silver

1. Approve hybrid model: pay-at-venue + NPR 500 token for high-value/slots now, full prepay later.
2. Confirm commission bands by category.
3. Confirm Plus founding test: NPR 199/month / 1,499/year vs standard 299 / 2,499.
4. Start business registration + bank + merchant applications; Brew prepares checklists/templates, Silver signs/submits.
