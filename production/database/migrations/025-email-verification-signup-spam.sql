-- SaveGara migration 025: email verification + signup spam protection.
-- Run ONCE on live D1 BEFORE deploying matching Worker code:
-- Studio -> paste -> Run dropdown -> "Run all in sequence" (12 statements).
-- Both email + mobile are now required at signup. Email is verified by a
-- one-time link (24h, SHA-256 hash only). Mobile OTP verification waits
-- for an SMS provider (vendors.mobile_verified_at is ready for it).
-- Existing accounts are grandfathered as email-verified (they signed up
-- before verification existed); every NEW signup must verify.
ALTER TABLE users ADD COLUMN email_canonical TEXT;
ALTER TABLE vendors ADD COLUMN email_canonical TEXT;
ALTER TABLE vendors ADD COLUMN email_verified_at TEXT;
ALTER TABLE vendors ADD COLUMN mobile_verified_at TEXT;
UPDATE users SET email_canonical = lower(email) WHERE email IS NOT NULL AND email_canonical IS NULL;
UPDATE vendors SET email_canonical = lower(email) WHERE email IS NOT NULL AND email_canonical IS NULL;
UPDATE users SET email_verified_at = created_at WHERE email IS NOT NULL AND email_verified_at IS NULL;
UPDATE vendors SET email_verified_at = created_at WHERE email IS NOT NULL AND email_verified_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_canonical ON users(email_canonical) WHERE email_canonical IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_vendors_email_canonical ON vendors(email_canonical) WHERE email_canonical IS NOT NULL;
CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id TEXT PRIMARY KEY,
  account_kind TEXT NOT NULL CHECK (account_kind IN ('customer','vendor')),
  account_id TEXT NOT NULL,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  invalidated_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_verification_account
  ON email_verification_tokens(account_kind, account_id, created_at);
