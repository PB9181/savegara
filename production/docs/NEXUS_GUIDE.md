# Nexus Admin — where is everything? (27 Dec 2026)

Nexus = `https://app.savegara.com/nexus` (alias `/admin`). Business admin
only; development tooling stays in the owner-only **Dev / QA** tab.

Rule after the 27 Dec cleanup: **one list, one place.** Nothing is listed
twice; every tab says its purpose in one line under the navigation, and
**Today → “Where is everything? — Nexus guide”** repeats this map in-app.

## The 8 tabs

| Tab | Use it for | When |
|---|---|---|
| **Today** | Headline numbers, pending vendor approvals, Live activity exceptions inbox (critical/important first, auto-archive), notifications history (collapsed) | Every morning; approve new vendors here |
| **Vendors** | Registry with permanent numbers `SG-V-0001…` (search/filter/sort/CSV). **Manage** on a row = CRM stage + notes, suspend/reactivate, secure takeover, vendor password reset, vendor-visible audit. Subtabs: Review (vendor documents + price-proof verification), Duplicate offer (copy offer to a vendor as paused draft) | Onboarding, vendor problems, checking contract signed |
| **Customers** | Server-filtered/paginated customer segments (Plus/loyal/redeemed/claimed/new) + exception counts (Plus pending, repeat no-show, dormant points, blocked), reset/block; Plus verification; scratch/wheel/prize controls (odds, budget, sponsor/terms, fulfilment) | Plus payment; customer locked out; decide prizes |
| **Money** | All cash through SaveGara. Payouts & refunds: released vendor payouts (mark paid with method + reference), customer refund queue. Invoices: Nepali-standard vendor invoices (create/issue/email PDF, payments received, credit notes). Exports: claims/payouts CSV+PDF | Pay a vendor, refund a customer, bill a vendor, month-end accounting |
| **Support** | Assigned ticket queue (auto category/priority/SLA/least-loaded owner, public reply vs internal note, resolution required), Purchase Guarantee, community moderation, reported reviews/deal reports | Customer/vendor complains; guarantee claim |
| **Insights** | Filtered insights: period/category/vendor/payment/status/place, previous-period comparison, category/daily/deal/vendor breakdowns aggregated in SQL | Weekly check; investigate one vendor/category |
| **Settings** | **Company profile first**: legal name/registration/PAN-VAT/address, support/vendor/finance/grievance email+phone, owner (private unless published), bank/eSewa/Khalti/FonePay — entered once for invoices, Plus, footer, support and vendor communication. **Site text**: every app heading/button/line editable with search, preview and reset to defaults — no Git needed. Then categories, team/roles, account, audit | First setup; company/contact/bank changes |
| **Dev / QA** (owner) | Coming Soon gate, system checks, launch gates, QA checklist, playbooks, vendor API keys & call logs | Launch control; not daily business |

## What was merged/removed (27 Dec 2026)

- 11 tabs → 8. Removed: *Categories & Roles*, *CRM + Takeover*,
  *Invoices*, *Plus & Rewards*, *Analytics / API*, *Support / Guarantee*,
  *Account* as separate tabs.
- CRM vendor list duplicated the registry list (without numbers/search) —
  deleted; CRM/takeover now opens from **Vendors → Manage** on the row.
- Refund queue was hidden inside Categories & Roles → **Money**.
- Exports were hidden under Vendors → **Money → Exports** (registry CSV
  stays with the registry filters).
- Invoices tab → **Money → Invoices**.
- Plus & Rewards → **Customers** (Plus members are customers).
- API keys/logs → **Dev / QA**; audit log → **Settings**; team list was
  shown in two places — roles in **Settings → Team & roles**, password
  resets in **Settings → My account**.
- Analytics repeated Today's KPIs — trimmed to trends + Plus/guarantees.
- Notifications on Today collapsed: Live activity is the action inbox,
  notifications are history.

Admin operations update (27 Dec 2026, migration 018): central Company
profile, assigned support/SLA workflow, filtered Customers/Insights and
scratch/wheel/prize controls. Run migration 018 before deploying.
