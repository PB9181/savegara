-- SaveGara migration 019 — profile/rewards cleanup (28 Dec 2026).
-- Run ONCE on live D1 BEFORE deploying matching Worker code:
-- Studio -> paste -> Run dropdown -> "Run all in sequence" (5 statements).
-- Weekly/monthly drops become explicit lucky-draw cadences. Bill cashback
-- is retired completely, including its table and old notifications.
ALTER TABLE lucky_draws ADD COLUMN cadence TEXT NOT NULL DEFAULT 'special';
CREATE INDEX IF NOT EXISTS idx_draws_cadence_status ON lucky_draws(cadence, status, ends_at);
DELETE FROM notifications WHERE kind IN ('bill_cashback', 'bill_cashback_reviewed')
  OR entity_kind = 'bill_cashback';
DROP INDEX IF EXISTS idx_bill_cashback_vendor;
DROP TABLE IF EXISTS bill_cashback_claims;
