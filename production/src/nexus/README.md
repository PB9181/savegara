# Nexus Super Admin

Future business admin only. Development/launch tooling stays separate
(Dev page in the prototype; docs + checklists in this repo).

Modules to rebuild from the prototype, in order:

1. Today — exception dashboard, live activity triage inbox (needs-action first, auto-archive), KPIs
   (north star: redemptions/week), alerts only where action is needed
2. Vendors — CRM pipeline, onboarding approve/request-info/suspend,
   individual vendor dashboards, rankings/risk, contracts signed status
3. Deals — moderation, full editor, price-proof spot checks
4. Customers — verification status, block/unblock, Plus members
5. Money — payment verification queue, payout queue
   (held → released on redemption → paid out), refunds, settlement CSV
6. Trust & Support — duplicate/no-show flags, guarantee cases,
   support inbox, review moderation
7. API & Integrations — endpoint inventory, health/latency/errors,
   rate limits, webhook status; secrets never shown plain
8. Audit — immutable log, including vendor takeover
   (reason + typed confirmation, banner, vendor notified,
   vendor-visible interventions, exit restores Nexus)
9. Settings — coming soon, Plus prices, commission defaults,
   social/payment config, roles, auto-approval rules
