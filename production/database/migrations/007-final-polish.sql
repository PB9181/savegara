-- SaveGara migration 007: final parity polish.
-- Run ONCE on live D1 savegara-db: Studio -> paste -> Run dropdown ->
-- "Run all in sequence" (5 statements). Points redeemed on a claim,
-- webhook delivery attempts with retry/backoff. Coming Soon / QA checklist
-- live in existing site_settings; push needs no table until a provider
-- (VAPID/FCM) is connected, so none is faked here.
ALTER TABLE claims ADD COLUMN points_redeemed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE claims ADD COLUMN points_discount_paisa INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  webhook_id TEXT NOT NULL REFERENCES webhooks(id),
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  event TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','delivered','failed','dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_status_code INTEGER,
  last_error TEXT,
  next_retry_at TEXT,
  delivered_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_due
  ON webhook_deliveries(status, next_retry_at);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_vendor
  ON webhook_deliveries(vendor_id, created_at);
