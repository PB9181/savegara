# SaveGara comprehensive audit overhaul — 28 Dec 2026

Scope: customer marketplace, Vendor Portal, Nexus Admin, server/API,
design system, responsive behaviour, performance and security. Business
logic and Silver's settled indigo/lavender design were preserved.

## Implemented
- Route-level lazy loading (customer/vendor/Nexus) and CSS split; public
  sourcemaps off. One 672 kB JS bundle became entry + per-surface chunks.
- Unified tokens/focus/reduced-motion/44px controls/16px inputs.
- Customer: ScrollRail render-loop fix, saved-heart hydration, deal-detail
  state isolation + dialog accessibility, Nearby/detail race guards,
  totalMatching + Load more, honest API errors, tablet nav, sold-out and
  member-price states, Plus payment details, Wallet QR gating, auth form
  semantics, honest scratch/wheel.
- Vendor: server-enforced role matrix (viewer read-only; staff bookings;
  manager offers/business; owner contract), atomic accept/decline/check-in,
  offer-edit hydration (token/early-access/peak/expiry), clearable fields,
  safer photo save order, explicit redeem mode, bookings race guard,
  notification read/restore fixes, Pause/Resume, commission shown before
  publishing and in Payouts, pin-picker mobile height/outside-Nepal guard.
- Nexus/server: takeover no longer overwrites Nexus cookie (60-minute
  token, restricted end), document-download permission + audit, default-deny
  unmapped Nexus mutations, activity-archive permission, custom-permission
  handler fixes, permission-gated Nexus tabs, invoice search debounce,
  atomic payout/refund/guarantee/community/invoice payment+credit,
  guarantee refund guard, settings mass-assignment allowlist, vendor
  approve guard, login throttling (migration 024), disabled/blocked session
  checks, CSRF origin check, API + static security headers/CSP, API timeouts.

## Migration
Run `database/migrations/024_audit_overhaul.sql` in D1 **before** deploy.
It adds `auth_attempts` (login throttling) and scale indexes only.

## Honest remaining gaps
- Provider-dependent: SMS OTP, push, automatic eSewa/Khalti/FonePay
  checkout/refunds, SSR/prerender, delivery partner APIs.
- Contract remains v2.1-draft pending Nepal lawyer review; real company,
  PAN/VAT, bank and payment details still to enter.
- Deeper refactors still worthwhile later: SQL pagination for vendor
  registry/invoices/support at large scale, shared useLoad hook, CSS
  selector consolidation, home rail de-duplication at low inventory,
  behavioural component tests. These were not rushed where regression risk
  outweighed launch benefit.
