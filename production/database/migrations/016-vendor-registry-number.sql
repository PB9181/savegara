-- SaveGara migration 016 — vendor registry number (SG-V-0001…).
-- Run ONCE on live D1 BEFORE deploying matching Worker code:
-- Studio -> paste -> Run dropdown -> "Run all in sequence" (3 statements).
-- Existing vendors are numbered in joining order (oldest = SG-V-0001).
-- New signups get MAX+1 automatically. Numbers are unique and never reused.
ALTER TABLE vendors ADD COLUMN vendor_number INTEGER;
UPDATE vendors SET vendor_number = (
  SELECT COUNT(*) FROM vendors v2 WHERE v2.rowid <= vendors.rowid
) WHERE vendor_number IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_vendors_number ON vendors(vendor_number);
