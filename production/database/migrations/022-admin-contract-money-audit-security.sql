-- SaveGara migration 022 — admin contract acknowledgement, Money/audit
-- scale indexes, Nexus sessions + TOTP 2FA.
-- Run ONCE on live D1 BEFORE deploying matching Worker code:
-- Studio -> paste -> Run dropdown -> "Run all in sequence".
-- Existing signed contracts intentionally remain "needs acknowledgement"
-- until a Nexus admin checks and parks each business partner in Vendors.
ALTER TABLE contract_acceptances ADD COLUMN acknowledged_at TEXT;
ALTER TABLE contract_acceptances ADD COLUMN acknowledged_by TEXT;
ALTER TABLE contract_acceptances ADD COLUMN acknowledgement_note TEXT;
ALTER TABLE sessions ADD COLUMN last_seen_at TEXT;
ALTER TABLE sessions ADD COLUMN ip_hash TEXT;
ALTER TABLE nexus_users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
ALTER TABLE nexus_users ADD COLUMN password_changed_at TEXT;
ALTER TABLE nexus_users ADD COLUMN totp_secret_encrypted TEXT;
ALTER TABLE nexus_users ADD COLUMN totp_pending_secret_encrypted TEXT;
ALTER TABLE nexus_users ADD COLUMN totp_enabled_at TEXT;
ALTER TABLE nexus_users ADD COLUMN totp_last_used_step INTEGER;
UPDATE sessions SET last_seen_at = created_at WHERE last_seen_at IS NULL;
UPDATE nexus_users SET password_changed_at = created_at WHERE password_changed_at IS NULL;
CREATE TABLE IF NOT EXISTS nexus_recovery_codes (
  id TEXT PRIMARY KEY,
  nexus_user_id TEXT NOT NULL REFERENCES nexus_users(id),
  code_hash TEXT NOT NULL UNIQUE,
  used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS nexus_login_challenges (
  id TEXT PRIMARY KEY,
  nexus_user_id TEXT NOT NULL REFERENCES nexus_users(id),
  token_hash TEXT NOT NULL UNIQUE,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contract_ack_queue
  ON contract_acceptances(acknowledged_at, accepted_at);
CREATE INDEX IF NOT EXISTS idx_sessions_nexus_active
  ON sessions(nexus_user_id, revoked_at, expires_at, last_seen_at);
CREATE INDEX IF NOT EXISTS idx_nexus_recovery_user
  ON nexus_recovery_codes(nexus_user_id, used_at);
CREATE INDEX IF NOT EXISTS idx_nexus_login_challenge_user
  ON nexus_login_challenges(nexus_user_id, consumed_at, expires_at);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_action_created ON audit_log(action, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_entity_created ON audit_log(entity_kind, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor_created ON audit_log(actor_kind, actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_claims_payout_status ON claims(payout_status, redeemed_at, created_at);
CREATE INDEX IF NOT EXISTS idx_payout_ledger_created ON payout_ledger(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payout_ledger_kind_created ON payout_ledger(entry_kind, created_at DESC);
