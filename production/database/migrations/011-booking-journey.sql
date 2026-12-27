-- SaveGara migration 011 — dynamic booking journey + Money clarity.
-- Run ONCE on live D1 BEFORE deploying matching Worker code:
-- Studio -> paste -> Run dropdown -> "Run all in sequence" (6 statements).
-- Stage shown everywhere: awaiting_acceptance -> confirmed -> checked_in
-- -> redeemed (cancelled/no_show/expired/disputed are endings). Stored
-- claim status is unchanged; checked_in_at adds the optional middle step
-- and booking_events is the one timeline vendor/customer/Nexus share.
ALTER TABLE claims ADD COLUMN checked_in_at TEXT;
ALTER TABLE claims ADD COLUMN checked_in_by_staff_id TEXT;
ALTER TABLE claims ADD COLUMN no_show_at TEXT;
CREATE TABLE IF NOT EXISTS booking_events (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id),
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('customer','vendor','nexus','system')),
  actor_id TEXT,
  event TEXT NOT NULL,
  from_stage TEXT,
  to_stage TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_booking_events_claim
  ON booking_events(claim_id, created_at);
CREATE INDEX IF NOT EXISTS idx_claims_vendor_stage
  ON claims(vendor_id, status, checked_in_at, created_at);
