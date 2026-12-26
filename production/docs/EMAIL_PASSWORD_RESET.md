# Self-service password reset by email (Resend)

Vendors, customers and Nexus users reset their own password:
**Forgot password? → enter email → reset link arrives by email →
open link (`/reset-password`) → set new password → sign in.**
Nobody at SaveGara sees or handles the password.

Email is sent through the **Resend HTTPS API**
(`POST https://api.resend.com/emails`) from the Worker
(`src/server/email.ts`). **Gmail SMTP / Gmail app passwords are
deliberately not used** — a mailbox password in the Worker is a
security risk, consumer Gmail has low sending limits and no proper
domain authentication for app mail, and Google can lock the account.

Until Resend is configured (steps below), the app says so honestly and
falls back to the Nexus-issued one-time token flow. Nothing pretends
an email was sent.

## How it works (already built)

- `POST /api/v1/auth/password-reset/request` {kind, identifier} —
  customer (email or mobile; link goes to the email on the account),
  vendor (email), Nexus (email). **Always the same generic 202
  response** whether the account exists, has no email, or was
  rate-limited — no account enumeration.
- Token: 256-bit random, **SHA-256 hash only in D1**
  (`password_reset_tokens`, migration 005 — no new migration),
  **30-minute expiry**, **single use** (atomic consume), a new request
  invalidates older links, 60-second cooldown and max 5 links/hour
  per account so nobody can email-bomb a vendor.
- `POST /api/v1/auth/password-reset/redeem-link` {token, newPassword}
  — sets the password (Nexus 12+ chars, others 8+; must differ from
  the old one), revokes **all** sessions, audits
  `password_reset_email_sent` / `password_reset_redeemed`
  (method `email_link`), notifies the account in-app. The token/link
  is never logged or stored plain.
- Opening the link does **not** consume it (mail scanners prefetch
  links); only submitting a new password does. The reset page removes
  the token from the address bar immediately.
- Fallbacks stay: Nexus Super Admin one-time SGPR token (CRM /
  Customers / Account) for accounts with no email or no inbox access,
  and the SETUP_TOKEN break-glass for a sole Nexus owner.
- If Resend rejects a send, the fresh token is invalidated and a Nexus
  support ticket is recorded automatically.

## Setup — one time (Silver approves, ~15 minutes + DNS wait)

### 1. Resend account + domain

1. Create an account at resend.com (free tier is enough to start).
2. **Domains → Add domain → `savegara.com`** (root domain, so mail can
   come from `no-reply@savegara.com` — the address people trust).
   Resend shows the exact DNS records to add; they look like:

   | Type | Name | Value |
   | --- | --- | --- |
   | TXT | `resend._domainkey` | `p=…` (DKIM public key from Resend — copy exactly) |
   | TXT | `send` | `v=spf1 include:amazonses.com ~all` (SPF) |
   | MX | `send` | `feedback-smtp.<region>.amazonses.com`, priority 10 |

   Newer Resend domains may show CNAME records instead — **always copy
   exactly what your Resend dashboard shows**, not this table.
3. In **Cloudflare → savegara.com → DNS → Records**, add each record.
   For any CNAME record set **Proxy status: DNS only** (grey cloud),
   or verification will not complete. TXT/MX are never proxied.
4. Back in Resend, wait until the domain shows **Verified**
   (usually minutes, can take up to 72 hours).
5. Add a DMARC record in Cloudflare DNS (helps inbox placement and
   stops spoofing of @savegara.com):
   - Type `TXT`, Name `_dmarc`,
     Value `v=DMARC1; p=none; rua=mailto:dmarc@savegara.com`
   - Start at `p=none`, watch reports for a few weeks, then tighten
     to `p=quarantine` / `p=reject`. Only tighten once every sender
     of @savegara.com mail (Resend + any mailbox provider) passes
     SPF/DKIM alignment.

### 2. API key

Resend → **API Keys → Create API key**: permission **Sending access**,
restricted to the `savegara.com` domain if offered. Copy the `re_…`
key once — it is shown only at creation. Never put it in GitHub, chat
or email.

### 3. Cloudflare Worker config

Worker `savegara-app-test` → **Settings → Variables and Secrets**:

| Name | Type | Value |
| --- | --- | --- |
| `RESEND_API_KEY` | **Secret** | the `re_…` key from step 2 |
| `EMAIL_FROM` | Variable | `SaveGara <no-reply@savegara.com>` (already in `wrangler.toml`) |
| `APP_BASE_URL` | Variable | `https://app.savegara.com` (already in `wrangler.toml`; change to `https://savegara.com` at main-domain cutover) |

Then **Deployments → latest Build row → Retry build** so the secret
and vars take effect. (CLI equivalent: `wrangler secret put
RESEND_API_KEY` from `production/`.)

Check: open `https://app.savegara.com/api/v1/auth/password-reset/status`
— it should say `"emailResetAvailable": true`.

### 4. Test end to end (one account of each kind)

1. Vendor: `/vendor` → Forgot password? → vendor email →
   **Email me a reset link** → inbox (check spam/junk first time) →
   link opens `/reset-password` → set new password → sign in at
   `/vendor` with it. Old password must fail.
2. Same for a customer account (email on file) and Nexus (`/nexus`,
   12+ character password).
3. Open the same link again → “invalid, expired or already used”.
4. Request twice within a minute → only one email arrives.
5. Request with a made-up email → same generic message, no email.

## Troubleshooting

- **`emailResetAvailable: false`** — `RESEND_API_KEY` secret missing
  (or under 10 chars) or `EMAIL_FROM` missing/invalid in the Worker,
  or the build was not retried after adding them.
- **Resend 403 on send** — domain not verified yet, or `EMAIL_FROM`
  domain does not match the verified domain, or the key is restricted
  to another domain. The app invalidates the token and files a Nexus
  ticket automatically; fix Resend/DNS and ask the user to retry.
- **Link opens the coming-soon site** — `APP_BASE_URL` still points at
  `https://savegara.com` before cutover. Set it to
  `https://app.savegara.com` and redeploy.
- **Email in spam** — confirm DKIM/SPF show Verified in Resend and
  the DMARC record exists; mark “not spam” once; reputation builds
  with real sends. Never send marketing from `no-reply@savegara.com`.
- **Customer has no email on the account** — no link can be sent
  (generic response hides this). Nexus fallback: verify identity,
  issue a one-time token from Nexus → CRM/Customers. Encourage adding
  an email to the account afterwards.

## Later

- Email verification on signup (same Resend setup) so reset emails
  only go to proven inboxes.
- Resend webhooks for bounce/complaint handling.
- SMS OTP provider for customers with no email (separate decision).
