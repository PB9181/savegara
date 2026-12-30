ALTER TABLE deals ADD COLUMN fee_model TEXT NOT NULL DEFAULT 'legacy';

ALTER TABLE claims ADD COLUMN fee_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE claims ADD COLUMN booking_fee_paisa INTEGER NOT NULL DEFAULT 0;
ALTER TABLE claims ADD COLUMN fee_rate_bps INTEGER;
ALTER TABLE claims ADD COLUMN fee_paid_at TEXT;
ALTER TABLE claims ADD COLUMN receipt_number TEXT;
ALTER TABLE claims ADD COLUMN fee_hold_expires_at TEXT;

CREATE TABLE IF NOT EXISTS vendor_fee_agreements (
  id TEXT PRIMARY KEY,
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  commission_rate_bps INTEGER NOT NULL,
  signer_name TEXT NOT NULL,
  accepted_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vendor_fee_agreements_vendor
  ON vendor_fee_agreements(vendor_id, accepted_at);

CREATE TABLE IF NOT EXISTS booking_receipts (
  id TEXT PRIMARY KEY,
  receipt_number TEXT NOT NULL UNIQUE,
  claim_id TEXT NOT NULL REFERENCES claims(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  amount_paisa INTEGER NOT NULL,
  vat_paisa INTEGER NOT NULL DEFAULT 0,
  provider TEXT,
  transaction_ref TEXT,
  title TEXT NOT NULL,
  issued_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_booking_receipts_claim ON booking_receipts(claim_id);
CREATE INDEX IF NOT EXISTS idx_booking_receipts_user ON booking_receipts(user_id, issued_at);
CREATE INDEX IF NOT EXISTS idx_claims_fee_status ON claims(fee_status, created_at);
