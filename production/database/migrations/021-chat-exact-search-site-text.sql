-- SaveGara migration 021 — exact chatbot search + admin site-text CMS.
-- Run ONCE on live D1 BEFORE deploying matching Worker code:
-- Studio -> paste -> Run dropdown -> "Run all in sequence" (5 statements).
-- Site-text overrides live in site_settings (already exists); this seeds
-- the empty override set and adds indexes the exact chat filters use
-- (price less/more/between, slot date/time, branch area).
INSERT OR IGNORE INTO site_settings (key, value_json, updated_by, updated_at)
VALUES ('site_texts', '{}', NULL, '2026-12-28T00:00:00Z');
CREATE INDEX IF NOT EXISTS idx_deals_live_price ON deals(status, deal_price_paisa);
CREATE INDEX IF NOT EXISTS idx_slots_date_time ON deal_slots(slot_date, starts_at);
CREATE INDEX IF NOT EXISTS idx_branches_area ON vendor_branches(area, city);
CREATE INDEX IF NOT EXISTS idx_deals_live_discount ON deals(status, normal_price_paisa, deal_price_paisa);
