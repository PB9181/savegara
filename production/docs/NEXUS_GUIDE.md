# Nexus Admin — where is everything? (28 Dec 2026)

Nexus = `https://app.savegara.com/nexus` (alias `/admin`). Business admin
only; development tooling stays in the owner-only **Dev / QA** tab.

Rule after the 27 Dec cleanup: **one list, one place.** Nothing is listed
twice; every tab says its purpose in one line under the navigation, and
**Settings → “Where is everything?”** repeats this map in-app.

## The 8 tabs

| Tab | Use it for | When |
|---|---|---|
| **Today** | Headline numbers, pending vendor approvals, Live activity exceptions inbox, notifications inbox/archive (seen 24h, unseen info 72h, unseen important 7d; restore anytime) | Every morning; approve new vendors here |
| **Vendors** | Registry with permanent numbers `SG-V-0001…` (search/filter/sort/CSV). **Manage** on a row = CRM stage + notes, suspend/reactivate, secure takeover, vendor password reset, vendor-visible audit. Subtabs: Review (vendor documents + price-proof verification), Duplicate offer (copy offer to a vendor as paused draft) | Onboarding, vendor problems, checking contract signed |
| **Customers** | Separate desks: **Customers** (compact KPIs, search/filters, points/password/block), **Plus payments**, **Scratch, wheel & prizes** (collapsed odds/budget/drop/fulfilment sections) | Plus payment; customer locked out; decide prizes |
| **Money** | Professional accounting: period KPIs, cash-through-SaveGara chart, ledger movement, accounts summary, receivables aging, Nepal VAT panel, vendor payables/refunds, general ledger. Invoices & VAT and Exports are separate desks | Pay a vendor, refund a customer, bill a vendor, month-end accounting |
| **Support** | Desks: Customers, Vendors, Deals & bookings, Payments & refunds, Account & password, Webpage & app, Guarantee, Community & reports. Assigned SLA queue, public reply vs internal note, resolution required | Customer/vendor complains; guarantee claim |
| **Insights** | Filtered insights: period/category/vendor/payment/status/place, previous-period comparison, category/daily/deal/vendor breakdowns aggregated in SQL | Weekly check; investigate one vendor/category |
| **Settings** | Company profile, **Site text** (search “Nexus account” for My-account lines), categories, **Team & roles** (built-in presets + custom tick-permission roles), My account (collapsed 2FA/sessions/team resets), organised Audit log, Where is everything? | First setup; company/contact/bank/role changes |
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

## Contract signed → acknowledge → park Business Partner (28 Dec 2026)

When a company signs in the Vendor Portal, Nexus gets one action in
**Today → 🤝 Contract signed — acknowledge & park partner** and the vendor is
marked **Signed — needs acknowledgement** in Vendors. Admin's only job:

1. Open/download the **signed copy PDF** (signer, date, version, hash, clauses).
2. Click **Acknowledge & park partner** (optional note).
3. Follow the shown **Next step**: approve/reject if still pending; otherwise
   finish map pin / first live offer / payout details; then the partner is
   active and Nexus handles exceptions only.

The signed copy is parked permanently in **Vendors → Manage → Business Partner
contract**, filterable as Needs acknowledgement / Acknowledged & parked /
Not signed. The vendor can download their own signed copy and is notified when
SaveGara acknowledges. Unsigned vendors get **Remind vendor to sign** (in-app,
plus email when Resend is configured). Existing signatures from before this
feature correctly wait for acknowledgement until checked once.

## Money — what it is and how to use it

Money is SaveGara's **accounting desk**: payables, held liability, refunds
payable, invoices receivable/aging, commission income, VAT payable, daily
cash chart, ledger movement and general ledger. It does not move money
itself — Admin sends bank/wallet money first, then records method + reference.

**Nepal VAT:** yes, Nepal's standard VAT rate is **13%** on most services.
Charge it only when SaveGara is VAT-registered; then invoices say TAX
INVOICE. If SaveGara is PAN-only/not VAT-registered, charge no VAT and do
not call the document a tax invoice. Confirm registration threshold/status
with a Nepal accountant/IRD before live statutory use.

- **Token/prepay:** customer pays SaveGara → money is **Held** → customer
  redeems → vendor share becomes **Released** → Admin pays vendor → **Paid
  out**. Commission is separated when the claim is created.
- **Pay at venue:** customer pays the shop directly. No commission, no payout,
  nothing for Admin to send. It never enters the payout queue.
- **Refund:** prepaid cancelled/declined → **Refund due** → Admin sends money
  back → **Refunded**.
- **Plus:** customer submits transaction ID → verify in Customers.
- **Invoices:** SaveGara charges a vendor only when Admin creates an invoice →
  issue/email PDF → record payments. Pay-at-venue is never invoiced for
  commission.
- **Daily rule:** clear **Pay vendors** and **Refund customers** first, then
  Plus verification and overdue invoices. Never mark paid/refunded before the
  money actually moved.

Money shows action cards, held/released/refund/commission/Plus/invoice totals,
search, ledger filters and pagination so it stays usable at scale.

## Audit log — why it grows and how to read it

Settings → Audit log is **evidence**, not a message inbox: who did what for
money, contracts, takeover, passwords/2FA, vendor status and sensitive Admin
actions. Rows are **never auto-deleted** (deleting proof would defeat the
purpose). Scale is handled with summary first, category/severity chips, collapsed
search/detailed filters (default last 30 days), day grouping, pagination and
filtered CSV export. It stays in the database, not Git: Git is code history,
cannot prove live money/contract/security actions, and would expose sensitive
operational data.

## My account — company-standard admin security

- Each admin has their own account and personal password (12+). Nobody,
  including Super Admin, can see another admin's password.
- A new team admin starts with a **temporary password** and cannot open Nexus
  until they replace it at first sign-in.
- Admins change their own password internally in Settings → My account with
  their current password. Other sessions are signed out.
- No routine calendar password expiry (modern company practice): change it if
  temporary, shared, reused elsewhere, or possibly compromised.
- **2FA:** authenticator app (Google/Microsoft/Authy/1Password) + 10 one-time
  recovery codes shown once. Password alone no longer opens Nexus.
- **Sessions:** see signed-in devices, sign out one or all others. Password
  change, 2FA change and account disable revoke sessions.
- Lost phone: use a recovery code. Team member locked out: another Super Admin
  resets their 2FA after identity check (audited, sessions revoked). Sole owner
  break-glass resets password only — 2FA/recovery is still required.
- 2FA secrets are encrypted with `ACCOUNT_ENCRYPTION_KEY` if set, otherwise the
  existing `PAYOUT_ENCRYPTION_KEY`. If neither 32+ character secret exists,
  setup refuses honestly instead of storing an unprotected secret.


## Nexus cleanup (28 Dec 2026, migration 023)

Run `023-nexus-roles-support-archive.sql` in D1 before deploying this code.

- **Site text:** Nexus Admin lines are registered and consumed. Search
  **“Nexus account”** in Settings → Site text to edit the heading/intro,
  change-password, sessions and audit wording.
- **Vendor registry:** acknowledged contracts show only **“🤝 Partner
  parked ✓”** in the list. Signer/date/full history stay in Manage.
- **Review:** Vendors → Review explains when documents vs price proof are
  used. Empty queues mean no action.
- **Notifications:** seen → archive after 24 hours; unseen information →
  72 hours; unseen important → 7 days. Archive is recoverable from Archived
  → Restore. Bookings/sales/refunds themselves remain in their own records.
- **Custom roles:** Settings → Team & roles. Create a role, tick only needed
  permissions, assign it to a member. The API enforces permissions; a
  deactivated custom role grants nothing. Built-in presets cannot be edited.
- **My account:** password policy, 2FA, sessions/devices and team resets are
  collapsed until needed.
