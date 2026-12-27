-- SaveGara migration 015 — clear shop pins outside Nepal.
-- Run ONCE on live D1 (safe any time; code also rejects new outside pins).
-- Cause: GPS dropped where the owner physically was (e.g. Plus Code
-- 9FFW822P+JR = Stockholm, Sweden) instead of at the Nepal shop, so the
-- deal was "pinned" thousands of km away and Nearby correctly showed
-- nothing. Clearing makes the deal honestly unpinned until the vendor
-- sets the pin on the shop (Vendor -> Business -> Branches -> search
-- area -> click shop). Nepal bounding box: lat 26-31, lng 80-89.
UPDATE vendor_branches
SET lat = NULL, lng = NULL, plus_code = NULL,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE lat IS NOT NULL AND lng IS NOT NULL
  AND (lat < 26 OR lat > 31 OR lng < 80 OR lng > 89);
