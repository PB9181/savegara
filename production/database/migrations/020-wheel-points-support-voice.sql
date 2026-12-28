-- SaveGara migration 020 — points ledger detail + clean support queue.
-- Run ONCE on live D1 BEFORE deploying matching Worker code:
-- Studio -> paste -> Run dropdown -> "Run all in sequence" (15 statements).
-- Wheel visibility and browser voice are UI-only; no tables are needed for them.
ALTER TABLE points_ledger ADD COLUMN balance_after INTEGER;
ALTER TABLE points_ledger ADD COLUMN note TEXT;
ALTER TABLE points_ledger ADD COLUMN actor_kind TEXT;
ALTER TABLE points_ledger ADD COLUMN actor_id TEXT;
CREATE INDEX IF NOT EXISTS idx_points_reason_date ON points_ledger(reason, created_at);
ALTER TABLE support_tickets ADD COLUMN contact_name TEXT;
ALTER TABLE support_tickets ADD COLUMN contact_phone TEXT;
ALTER TABLE support_tickets ADD COLUMN contact_email TEXT;
ALTER TABLE support_tickets ADD COLUMN spam_score INTEGER NOT NULL DEFAULT 0;
ALTER TABLE support_tickets ADD COLUMN spam_flags_json TEXT;
ALTER TABLE support_tickets ADD COLUMN deleted_at TEXT;
ALTER TABLE support_tickets ADD COLUMN deleted_by TEXT;
ALTER TABLE support_tickets ADD COLUMN delete_reason TEXT;
CREATE INDEX IF NOT EXISTS idx_support_deleted_queue
  ON support_tickets(deleted_at, status, created_at);
CREATE INDEX IF NOT EXISTS idx_support_contact_recent
  ON support_tickets(contact_phone, source, created_at);
