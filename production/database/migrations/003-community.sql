-- SaveGara migration 003: saved deals, alerts, community, bill cashback.
-- Run ONCE in D1 Studio, Run all in sequence. Safe to re-run.
CREATE TABLE IF NOT EXISTS saved_deals (
  user_id TEXT NOT NULL REFERENCES users(id), deal_id TEXT NOT NULL REFERENCES deals(id),
  target_price_paisa INTEGER, created_at TEXT NOT NULL, PRIMARY KEY (user_id, deal_id)
);
CREATE TABLE IF NOT EXISTS deal_alerts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  keyword TEXT, category_slug TEXT, max_price_paisa INTEGER,
  quiet_hours TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_alerts_user ON deal_alerts(user_id);
CREATE TABLE IF NOT EXISTS community_deals (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL, vendor_name TEXT NOT NULL, area TEXT, category_slug TEXT,
  normal_price_paisa INTEGER, deal_price_paisa INTEGER, details TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS community_votes (
  community_deal_id TEXT NOT NULL REFERENCES community_deals(id),
  user_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL,
  PRIMARY KEY (community_deal_id, user_id)
);
CREATE TABLE IF NOT EXISTS deal_reports (
  id TEXT PRIMARY KEY, deal_id TEXT REFERENCES deals(id),
  community_deal_id TEXT REFERENCES community_deals(id),
  user_id TEXT NOT NULL REFERENCES users(id), reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bill_cashback_claims (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  vendor_id TEXT NOT NULL REFERENCES vendors(id), bill_ref TEXT NOT NULL,
  bill_amount_paisa INTEGER NOT NULL, photo_url TEXT,
  points_awarded INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewed_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE (vendor_id, bill_ref)
);
CREATE INDEX IF NOT EXISTS idx_bill_cashback_vendor ON bill_cashback_claims(vendor_id, status);
