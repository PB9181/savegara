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
| **Customers** | Customer list (claims, points, verified mobile) + password-reset tokens; SaveGara Plus payments to verify/reject; lucky draws + scratch counts | Plus payment submitted; customer locked out; run a draw |
| **Money** | All cash through SaveGara. Payouts & refunds: released vendor payouts (mark paid with method + reference), customer refund queue. Invoices: Nepali-standard vendor invoices (create/issue/email PDF, payments received, credit notes). Exports: claims/payouts CSV+PDF | Pay a vendor, refund a customer, bill a vendor, month-end accounting |
| **Support** | Support tickets, Purchase Guarantee cases (refund/rebook/points/reject), community spotted deals moderation, reported reviews/deal reports | Customer/vendor complains; guarantee claim |
| **Insights** | Trends only: revenue (gross/commission/payable/refunds due), daily claims & redemptions, popular deals, top vendors, Plus members, open guarantees | Weekly check — headline numbers live on Today, not repeated here |
| **Settings** | Categories & subcategories; Nexus team & roles (create/disable admins); My account (change own password, team password resets); Audit log (every sensitive admin action) | Setup changes only |
| **Dev / QA** (owner) | Coming Soon gate, homepage site text, system checks, launch gates, QA checklist, playbooks, vendor API keys & call logs | Launch control; not daily business |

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

No data or API changed — this was navigation/UI only. No D1 migration.
