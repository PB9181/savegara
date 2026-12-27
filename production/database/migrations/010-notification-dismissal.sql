-- SaveGara migration 010 — dismissible informational notifications.
-- Run once on live D1 BEFORE deploying the matching Worker code.
-- Informational notices (password/security, approval, offer copied) can be
-- dismissed and are auto-removed after 7 days by GET /notifications.
-- Important sales/refund/payout/booking notices are never auto-removed.
ALTER TABLE notifications ADD COLUMN dismissed_at TEXT;
CREATE INDEX IF NOT EXISTS idx_notifications_visible
  ON notifications(recipient_kind, recipient_id, dismissed_at, created_at);
