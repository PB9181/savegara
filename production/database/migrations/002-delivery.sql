-- SaveGara migration 002: delivery settings + claim deliveries.
-- Run ONCE on live D1 savegara-db: Studio -> paste -> Run dropdown ->
-- "Run all in sequence". Safe to re-run (IF NOT EXISTS everywhere).
CREATE TABLE IF NOT EXISTS vendor_delivery_settings (
  vendor_id TEXT PRIMARY KEY REFERENCES vendors(id),
  partners_json TEXT NOT NULL DEFAULT '["pathao","indrive","business_rider"]',
  areas TEXT, prep_minutes INTEGER NOT NULL DEFAULT 30,
  free_threshold_paisa INTEGER, base_fee_paisa INTEGER NOT NULL DEFAULT 8000,
  included_km REAL NOT NULL DEFAULT 2, per_km_paisa INTEGER NOT NULL DEFAULT 2500,
  peak_surcharge_paisa INTEGER NOT NULL DEFAULT 3000,
  express_surcharge_paisa INTEGER NOT NULL DEFAULT 5000, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS claim_deliveries (
  id TEXT PRIMARY KEY, claim_id TEXT NOT NULL UNIQUE REFERENCES claims(id),
  partner TEXT NOT NULL CHECK (partner IN ('pathao','indrive','business_rider')),
  address TEXT NOT NULL, distance_km REAL NOT NULL,
  speed TEXT NOT NULL DEFAULT 'standard' CHECK (speed IN ('standard','express')),
  fee_paisa INTEGER NOT NULL, estimate_json TEXT,
  status TEXT NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested','accepted','dispatched','delivered','cancelled')),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_claim_deliveries_status ON claim_deliveries(status, created_at);
