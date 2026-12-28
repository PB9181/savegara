-- SaveGara migration 024: comprehensive audit overhaul.
-- Login throttling + scale indexes. No business-data changes.
CREATE TABLE IF NOT EXISTS auth_attempts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  identifier_hash TEXT NOT NULL,
  ip_hash TEXT,
  success INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_attempts_lookup
  ON auth_attempts(kind, identifier_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_auth_attempts_ip
  ON auth_attempts(ip_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_claims_vendor_status_created
  ON claims(vendor_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_claims_payout_status
  ON claims(payout_status, created_at);
CREATE INDEX IF NOT EXISTS idx_deals_status_category_created
  ON deals(status, category_id, created_at);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
  ON notifications(recipient_kind, recipient_id, archived_at, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_created
  ON audit_log(created_at);
CREATE INDEX IF NOT EXISTS idx_vendor_invoices_status_issue
  ON vendor_invoices(status, issue_date);
CREATE INDEX IF NOT EXISTS idx_support_status_created
  ON support_tickets(status, created_at);
