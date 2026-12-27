-- Upgrade: dynamic categories (tree/icons/images/active), multi-category
-- deals, referrals. Branch lat/lng already exist (vendor_branches).
ALTER TABLE categories ADD COLUMN parent_id TEXT REFERENCES categories(id);
ALTER TABLE categories ADD COLUMN icon TEXT;
ALTER TABLE categories ADD COLUMN image_url TEXT;
ALTER TABLE categories ADD COLUMN description TEXT;
ALTER TABLE categories ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE categories ADD COLUMN updated_at TEXT;

CREATE TABLE IF NOT EXISTS deal_categories (
  deal_id     TEXT NOT NULL REFERENCES deals(id),
  category_id TEXT NOT NULL REFERENCES categories(id),
  is_primary  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (deal_id, category_id)
);
CREATE INDEX IF NOT EXISTS idx_deal_categories_cat ON deal_categories(category_id, deal_id);

-- Backfill primary category from the existing single category_id.
INSERT OR IGNORE INTO deal_categories (deal_id, category_id, is_primary, created_at)
  SELECT id, category_id, 1, created_at FROM deals WHERE category_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS referrals (
  id               TEXT PRIMARY KEY,
  referrer_user_id TEXT NOT NULL REFERENCES users(id),
  referred_user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  code             TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','rewarded')),
  points_each      INTEGER NOT NULL DEFAULT 100,
  rewarded_at      TEXT,
  created_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_user_id, status);

-- Requested marketplace categories (existing slugs kept; icons for tiles).
INSERT OR IGNORE INTO categories (id, name, slug, sort_order, is_hero, icon, is_active) VALUES
  ('cat_lifestyle','Lifestyle','lifestyle',13,0,'✨',1),
  ('cat_fashion','Fashion','fashion',14,0,'👗',1),
  ('cat_beauty','Beauty','beauty',15,0,'💄',1),
  ('cat_electronics','Electronics','electronics',16,0,'📱',1),
  ('cat_entertainment','Entertainment','entertainment',17,0,'🎬',1),
  ('cat_travel','Travel','travel',18,0,'🧳',1);
UPDATE categories SET icon = CASE slug
  WHEN 'dental' THEN '🦷' WHEN 'health' THEN '🩺' WHEN 'food' THEN '🍽️'
  WHEN 'spa' THEN '💆' WHEN 'stays' THEN '🏨' WHEN 'education' THEN '🎓'
  WHEN 'schools' THEN '🏫' WHEN 'recreation' THEN '🎡' WHEN 'groceries' THEN '🛒'
  WHEN 'salon' THEN '💇' WHEN 'fitness' THEN '🏋️' WHEN 'transport' THEN '✈️'
  ELSE icon END
WHERE icon IS NULL;
