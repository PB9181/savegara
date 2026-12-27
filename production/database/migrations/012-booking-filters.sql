-- SaveGara migration 012 — Bookings date/offering filters at scale.
-- Index only; safe to run any time (before or after deploying the code).
CREATE INDEX IF NOT EXISTS idx_claims_vendor_deal_status
  ON claims(vendor_id, deal_id, status, created_at);
