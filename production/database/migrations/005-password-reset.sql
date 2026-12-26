-- SaveGara migration 005: one-time password reset tokens.
-- Run ONCE on live D1 savegara-db: Studio -> paste -> Run dropdown ->
-- "Run all in sequence". Safe to re-run (IF NOT EXISTS everywhere).
-- No email/SMS provider is connected yet: a Nexus Super Admin verifies the
-- person's identity out of band, issues a token (shown once in Nexus), and
-- gives it to the account holder through a trusted channel. Only the
-- SHA-256 hash is stored; tokens expire in 30 minutes and are single-use.
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY,
  account_kind TEXT NOT NULL CHECK (account_kind IN ('customer','vendor','nexus')),
  account_id TEXT NOT NULL,              -- users.id / vendor_staff.id / nexus_users.id
  vendor_id TEXT REFERENCES vendors(id), -- set for vendor staff (audit/notify)
  token_hash TEXT NOT NULL UNIQUE,       -- SHA-256 of normalised token, never plain
  created_by_nexus_id TEXT REFERENCES nexus_users(id),
  reason TEXT,                           -- identity-verification note from Nexus
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  invalidated_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_password_reset_account
  ON password_reset_tokens(account_kind, account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_password_reset_expiry
  ON password_reset_tokens(expires_at);
