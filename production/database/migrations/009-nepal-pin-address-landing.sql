-- 009: Nepal free-pin addressing (no postcode): municipality/ward/tole/
-- landmark/directions/Plus Code on vendor branches, customer saved
-- addresses, delivery snapshot; category consistency backfill so every
-- live deal appears under a real category. Run once, Run all, BEFORE deploy.
ALTER TABLE vendor_branches ADD COLUMN municipality TEXT;
ALTER TABLE vendor_branches ADD COLUMN ward TEXT;
ALTER TABLE vendor_branches ADD COLUMN tole TEXT;
ALTER TABLE vendor_branches ADD COLUMN landmark TEXT;
ALTER TABLE vendor_branches ADD COLUMN directions_note TEXT;
ALTER TABLE vendor_branches ADD COLUMN plus_code TEXT;

CREATE TABLE IF NOT EXISTS customer_addresses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  label TEXT NOT NULL DEFAULT 'Home',
  recipient TEXT, mobile TEXT,
  municipality TEXT, ward TEXT, tole TEXT, area TEXT,
  city TEXT NOT NULL DEFAULT 'Kathmandu Valley',
  landmark TEXT, directions_note TEXT, address TEXT,
  lat REAL, lng REAL, plus_code TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_customer_addresses_user ON customer_addresses(user_id, is_default);

ALTER TABLE claim_deliveries ADD COLUMN address_id TEXT;
ALTER TABLE claim_deliveries ADD COLUMN landmark TEXT;
ALTER TABLE claim_deliveries ADD COLUMN ward TEXT;
ALTER TABLE claim_deliveries ADD COLUMN tole TEXT;
ALTER TABLE claim_deliveries ADD COLUMN plus_code TEXT;
ALTER TABLE claim_deliveries ADD COLUMN lat REAL;
ALTER TABLE claim_deliveries ADD COLUMN lng REAL;

-- Every default category exists with an icon (taxonomy consistency).
INSERT OR IGNORE INTO categories (id, name, slug, sort_order, is_hero, icon, is_active) VALUES
  ('cat_dental','Dental','dental',1,1,'🦷',1),('cat_health','Health','health',2,1,'🩺',1),
  ('cat_food','Food & Drink','food',3,0,'🍽️',1),('cat_spa','Spa & Wellness','spa',4,0,'💆',1),
  ('cat_stays','Stays','stays',5,0,'🏨',1),('cat_education','Education','education',6,1,'🎓',1),
  ('cat_schools','Schools','schools',7,1,'🏫',1),('cat_recreation','Recreation','recreation',8,0,'🎡',1),
  ('cat_groceries','Groceries','groceries',9,0,'🛒',1),('cat_salon','Salon','salon',10,0,'💇',1),
  ('cat_fitness','Fitness','fitness',11,0,'🏋️',1),('cat_transport','Bus & Airlines','transport',12,0,'✈️',1),
  ('cat_lifestyle','Lifestyle','lifestyle',13,0,'✨',1),('cat_fashion','Fashion','fashion',14,0,'👗',1),
  ('cat_beauty','Beauty','beauty',15,0,'💄',1),('cat_electronics','Electronics','electronics',16,0,'📱',1),
  ('cat_entertainment','Entertainment','entertainment',17,0,'🎬',1),('cat_travel','Travel','travel',18,0,'🧳',1);

-- Uncategorised deals (category_id NULL or a bogus 'all' row) get a real
-- category from their title, so e.g. a massage shows under Spa & Wellness.
UPDATE deals SET category_id = CASE
  WHEN lower(title) LIKE '%dental%' OR lower(title) LIKE '%teeth%' THEN 'cat_dental'
  WHEN lower(title) LIKE '%massage%' OR lower(title) LIKE '%spa%' OR lower(title) LIKE '%sauna%' THEN 'cat_spa'
  WHEN lower(title) LIKE '%salon%' OR lower(title) LIKE '%haircut%' OR lower(title) LIKE '%barber%' THEN 'cat_salon'
  WHEN lower(title) LIKE '%gym%' OR lower(title) LIKE '%fitness%' OR lower(title) LIKE '%yoga%' THEN 'cat_fitness'
  WHEN lower(title) LIKE '%hotel%' OR lower(title) LIKE '%stay%' OR lower(title) LIKE '%resort%' THEN 'cat_stays'
  WHEN lower(title) LIKE '%school%' THEN 'cat_schools'
  WHEN lower(title) LIKE '%course%' OR lower(title) LIKE '%tuition%' OR lower(title) LIKE '%education%' THEN 'cat_education'
  WHEN lower(title) LIKE '%clinic%' OR lower(title) LIKE '%checkup%' OR lower(title) LIKE '%health%' THEN 'cat_health'
  WHEN lower(title) LIKE '%restaurant%' OR lower(title) LIKE '%food%' OR lower(title) LIKE '%cafe%' OR lower(title) LIKE '%momo%' THEN 'cat_food'
  WHEN lower(title) LIKE '%grocery%' OR lower(title) LIKE '%mart%' THEN 'cat_groceries'
  WHEN lower(title) LIKE '%flight%' OR lower(title) LIKE '%bus %' OR lower(title) LIKE '%airline%' THEN 'cat_transport'
  ELSE 'cat_lifestyle' END
WHERE category_id IS NULL
   OR category_id NOT IN (SELECT id FROM categories)
   OR category_id IN (SELECT id FROM categories WHERE slug = 'all');
INSERT OR IGNORE INTO deal_categories (deal_id, category_id, is_primary, created_at)
  SELECT id, category_id, 1, created_at FROM deals WHERE category_id IS NOT NULL;
