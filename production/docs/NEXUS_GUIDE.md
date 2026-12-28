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

Money is SaveGara's **cash desk**: every rupee SaveGara must hold, pay, refund,
verify or collect. It does not move money itself — Admin sends bank/wallet
money first, then records method + reference.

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
purpose). Scale is handled with search, category/severity/action/person/date
filters, day grouping, pagination and filtered CSV export. Critical rows are
red, important amber, routine quiet. Export/archive outside SaveGara only if a
lawyer/accountant asks for a copy — the in-app record stays.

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
