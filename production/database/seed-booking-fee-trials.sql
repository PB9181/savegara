-- SaveGara BOOKING-FEE TRIAL SEED
-- 18 categories x 1 [TEST] vendor x 2 deals = 36 booking-fee deals.
-- Each vendor has its own agreed discount and SaveGara commission.
-- Deal 2 on each vendor uses a different commission (deal override).
-- Trial vendors skip the partnership contract and the fee-rate acceptance.
-- IDs stay test_vendor_% / test_deal_% so seed-placeholder-test-cleanup.sql removes them.
--
-- Paste this whole file in Cloudflare D1 -> savegara-db -> Console -> Run.
-- Safe to paste again. Does not change real vendors or New Test: Post trekking message.
-- Remove later with seed-placeholder-test-cleanup.sql.
-- Do not run migrations 026 or 027 again.

INSERT OR IGNORE INTO categories (id,name,slug,sort_order,is_hero,is_active) VALUES
('cat_dental', 'Dental', 'dental', 1, 1, 1),
('cat_health', 'Health', 'health', 2, 1, 1),
('cat_food', 'Food & Drink', 'food', 3, 0, 1),
('cat_spa', 'Spa & Wellness', 'spa', 4, 0, 1),
('cat_stays', 'Stays', 'stays', 5, 0, 1),
('cat_education', 'Education', 'education', 6, 1, 1),
('cat_schools', 'Schools', 'schools', 7, 1, 1),
('cat_recreation', 'Recreation', 'recreation', 8, 0, 1),
('cat_groceries', 'Groceries', 'groceries', 9, 0, 1),
('cat_salon', 'Salon', 'salon', 10, 0, 1),
('cat_fitness', 'Fitness', 'fitness', 11, 0, 1),
('cat_transport', 'Bus & Airlines', 'transport', 12, 0, 1),
('cat_lifestyle', 'Lifestyle', 'lifestyle', 13, 0, 1),
('cat_fashion', 'Fashion', 'fashion', 14, 0, 1),
('cat_beauty', 'Beauty', 'beauty', 15, 0, 1),
('cat_electronics', 'Electronics', 'electronics', 16, 0, 1),
('cat_entertainment', 'Entertainment', 'entertainment', 17, 0, 1),
('cat_travel', 'Travel', 'travel', 18, 0, 1);

-- Contract bypass: accept the current vendor agreement if that row already exists.
-- This does not create or replace the real contract text.
-- 1. dental — Baneshwor: agreed 20%, commission 5%, deal 2 commission 8%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_dental',NULL,'[TEST] Baneshwor Dental Studio','test-dental','[TEST] Owner Baneshwor Dental Studio','test-dental@test.savegara.invalid','test-dental@test.savegara.invalid',datetime('now'),'9800000001',NULL,'dental','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),500,2000,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=500, agreed_discount_bps=2000,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_dental';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_dental','test_vendor_dental','[TEST] Owner Baneshwor Dental Studio','test-dental@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_dental','test_vendor_dental','[TEST] Baneshwor Dental Studio','Baneshwor','Kathmandu Valley','[TEST] Baneshwor, Baneshwor, Kathmandu Metropolitan City','Kathmandu Metropolitan City','10','Baneshwor','near Baneshwor Chowk','[TEST] Placeholder pin for Nearby/map testing only.','7MV7M8RP+JQ',27.6915,85.337,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_dental';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_dental','test_vendor_dental',500,2000,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_dental','test_vendor_dental', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_dental_1','test_vendor_dental','cat_dental','[TEST] Dental checkup + cleaning','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',250000,200000,40,0,'pay_at_venue',500,2000,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1588776814546-1ffcf47267a5?auto=format&fit=crop&w=1200&q=80"]','["test_branch_dental"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_dental', category_id='cat_dental', title='[TEST] Dental checkup + cleaning',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=250000, deal_price_paisa=200000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=500, agreed_discount_bps=2000, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1588776814546-1ffcf47267a5?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_dental"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_dental_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_dental_1','cat_dental',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_dental_1_1','test_deal_dental_1','test_branch_dental',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_dental_1_2','test_deal_dental_1','test_branch_dental',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_dental_2','test_vendor_dental','cat_dental','[TEST] Teeth whitening session','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',1200000,960000,40,0,'pay_at_venue',800,2000,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1606811841689-23dfddce3e95?auto=format&fit=crop&w=1200&q=80"]','["test_branch_dental"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_dental', category_id='cat_dental', title='[TEST] Teeth whitening session',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=1200000, deal_price_paisa=960000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=800, agreed_discount_bps=2000, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1606811841689-23dfddce3e95?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_dental"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_dental_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_dental_2','cat_dental',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_dental_2_1','test_deal_dental_2','test_branch_dental',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_dental_2_2','test_deal_dental_2','test_branch_dental',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 2. health — Maharajgunj: agreed 25%, commission 8%, deal 2 commission 12%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_health',NULL,'[TEST] Maharajgunj Health Clinic','test-health','[TEST] Owner Maharajgunj Health Clinic','test-health@test.savegara.invalid','test-health@test.savegara.invalid',datetime('now'),'9800000002',NULL,'health','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),800,2500,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=800, agreed_discount_bps=2500,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_health';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_health','test_vendor_health','[TEST] Owner Maharajgunj Health Clinic','test-health@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_health','test_vendor_health','[TEST] Maharajgunj Health Clinic','Maharajgunj','Kathmandu Valley','[TEST] Maharajgunj, Maharajgunj, Kathmandu Metropolitan City','Kathmandu Metropolitan City','3','Maharajgunj','near Teaching Hospital gate','[TEST] Placeholder pin for Nearby/map testing only.','7MV7P8PJ+CC',27.736,85.331,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_health';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_health','test_vendor_health',800,2500,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_health','test_vendor_health', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_health_1','test_vendor_health','cat_health','[TEST] Full body health checkup','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',650000,487500,40,0,'pay_at_venue',800,2500,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1200&q=80"]','["test_branch_health"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_health', category_id='cat_health', title='[TEST] Full body health checkup',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=650000, deal_price_paisa=487500,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=800, agreed_discount_bps=2500, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_health"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_health_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_health_1','cat_health',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_health_1_1','test_deal_health_1','test_branch_health',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_health_1_2','test_deal_health_1','test_branch_health',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_health_2','test_vendor_health','cat_health','[TEST] Vitamin D + thyroid test pack','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',420000,315000,40,0,'pay_at_venue',1200,2500,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1579684385127-1ef15d508118?auto=format&fit=crop&w=1200&q=80"]','["test_branch_health"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_health', category_id='cat_health', title='[TEST] Vitamin D + thyroid test pack',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=420000, deal_price_paisa=315000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=1200, agreed_discount_bps=2500, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1579684385127-1ef15d508118?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_health"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_health_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_health_2','cat_health',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_health_2_1','test_deal_health_2','test_branch_health',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_health_2_2','test_deal_health_2','test_branch_health',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 3. food — Jhamsikhel: agreed 15%, commission 5%, deal 2 commission 7%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_food',NULL,'[TEST] Jhamsikhel Kitchen','test-food','[TEST] Owner Jhamsikhel Kitchen','test-food@test.savegara.invalid','test-food@test.savegara.invalid',datetime('now'),'9800000003',NULL,'food','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),500,1500,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=500, agreed_discount_bps=1500,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_food';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_food','test_vendor_food','[TEST] Owner Jhamsikhel Kitchen','test-food@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_food','test_vendor_food','[TEST] Jhamsikhel Kitchen','Jhamsikhel','Kathmandu Valley','[TEST] Jhamsikhel, Jhamsikhel, Lalitpur Metropolitan City','Lalitpur Metropolitan City','2','Jhamsikhel','near Jhamsikhel chowk','[TEST] Placeholder pin for Nearby/map testing only.','7MV7M8G7+Q5',27.677,85.313,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_food';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_food','test_vendor_food',500,1500,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_food','test_vendor_food', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_food_1','test_vendor_food','cat_food','[TEST] Momo + thukpa combo for two','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',180000,153000,40,0,'pay_at_venue',500,1500,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1200&q=80"]','["test_branch_food"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_food', category_id='cat_food', title='[TEST] Momo + thukpa combo for two',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=180000, deal_price_paisa=153000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=500, agreed_discount_bps=1500, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_food"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_food_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_food_1','cat_food',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_food_1_1','test_deal_food_1','test_branch_food',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_food_1_2','test_deal_food_1','test_branch_food',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_food_2','test_vendor_food','cat_food','[TEST] Family dinner set for four','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',450000,382500,40,0,'pay_at_venue',700,1500,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1200&q=80"]','["test_branch_food"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_food', category_id='cat_food', title='[TEST] Family dinner set for four',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=450000, deal_price_paisa=382500,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=700, agreed_discount_bps=1500, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_food"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_food_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_food_2','cat_food',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_food_2_1','test_deal_food_2','test_branch_food',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_food_2_2','test_deal_food_2','test_branch_food',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 4. spa — Lazimpat: agreed 25%, commission 10%, deal 2 commission 6%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_spa',NULL,'[TEST] Lazimpat Wellness Spa','test-spa','[TEST] Owner Lazimpat Wellness Spa','test-spa@test.savegara.invalid','test-spa@test.savegara.invalid',datetime('now'),'9800000004',NULL,'spa','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),1000,2500,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=1000, agreed_discount_bps=2500,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_spa';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_spa','test_vendor_spa','[TEST] Owner Lazimpat Wellness Spa','test-spa@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_spa','test_vendor_spa','[TEST] Lazimpat Wellness Spa','Lazimpat','Kathmandu Valley','[TEST] Lazimpat, Lazimpat, Kathmandu Metropolitan City','Kathmandu Metropolitan City','2','Lazimpat','near Lazimpat','[TEST] Placeholder pin for Nearby/map testing only.','7MV7P8CC+RR',27.722,85.322,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_spa';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_spa','test_vendor_spa',1000,2500,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_spa','test_vendor_spa', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_spa_1','test_vendor_spa','cat_spa','[TEST] 60-minute relaxation massage','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',500000,375000,40,0,'pay_at_venue',1000,2500,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1544161515-4ab6ce6db874?auto=format&fit=crop&w=1200&q=80"]','["test_branch_spa"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_spa', category_id='cat_spa', title='[TEST] 60-minute relaxation massage',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=500000, deal_price_paisa=375000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=1000, agreed_discount_bps=2500, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1544161515-4ab6ce6db874?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_spa"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_spa_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_spa_1','cat_spa',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_spa_1_1','test_deal_spa_1','test_branch_spa',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_spa_1_2','test_deal_spa_1','test_branch_spa',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_spa_2','test_vendor_spa','cat_spa','[TEST] Steam + sauna session','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',220000,165000,40,0,'pay_at_venue',600,2500,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1600334129128-685c5582fd35?auto=format&fit=crop&w=1200&q=80"]','["test_branch_spa"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_spa', category_id='cat_spa', title='[TEST] Steam + sauna session',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=220000, deal_price_paisa=165000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=600, agreed_discount_bps=2500, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1600334129128-685c5582fd35?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_spa"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_spa_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_spa_2','cat_spa',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_spa_2_1','test_deal_spa_2','test_branch_spa',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_spa_2_2','test_deal_spa_2','test_branch_spa',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 5. stays — Bhaktapur Durbar Square: agreed 30%, commission 12%, deal 2 commission 9%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_stays',NULL,'[TEST] Bhaktapur Heritage Stay','test-stays','[TEST] Owner Bhaktapur Heritage Stay','test-stays@test.savegara.invalid','test-stays@test.savegara.invalid',datetime('now'),'9800000005',NULL,'stays','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),1200,3000,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=1200, agreed_discount_bps=3000,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_stays';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_stays','test_vendor_stays','[TEST] Owner Bhaktapur Heritage Stay','test-stays@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_stays','test_vendor_stays','[TEST] Bhaktapur Heritage Stay','Bhaktapur Durbar Square','Kathmandu Valley','[TEST] Bhaktapur Durbar Square, Bhaktapur Durbar Square, Bhaktapur Municipality','Bhaktapur Municipality','8','Bhaktapur Durbar Square','near Bhaktapur Durbar Square','[TEST] Placeholder pin for Nearby/map testing only.','7MV7MCCH+9H',27.671,85.429,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_stays';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_stays','test_vendor_stays',1200,3000,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_stays','test_vendor_stays', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_stays_1','test_vendor_stays','cat_stays','[TEST] One-night heritage room for two','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',850000,595000,40,0,'pay_at_venue',1200,3000,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80"]','["test_branch_stays"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_stays', category_id='cat_stays', title='[TEST] One-night heritage room for two',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=850000, deal_price_paisa=595000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=1200, agreed_discount_bps=3000, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_stays"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_stays_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_stays_1','cat_stays',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_stays_1_1','test_deal_stays_1','test_branch_stays',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_stays_1_2','test_deal_stays_1','test_branch_stays',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_stays_2','test_vendor_stays','cat_stays','[TEST] Weekend stay + breakfast','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',1600000,1120000,40,0,'pay_at_venue',900,3000,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&w=1200&q=80"]','["test_branch_stays"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_stays', category_id='cat_stays', title='[TEST] Weekend stay + breakfast',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=1600000, deal_price_paisa=1120000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=900, agreed_discount_bps=3000, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_stays"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_stays_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_stays_2','cat_stays',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_stays_2_1','test_deal_stays_2','test_branch_stays',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_stays_2_2','test_deal_stays_2','test_branch_stays',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 6. education — Bagbazar: agreed 20%, commission 6%, deal 2 commission 10%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_education',NULL,'[TEST] Bagbazar Learning Centre','test-education','[TEST] Owner Bagbazar Learning Centre','test-education@test.savegara.invalid','test-education@test.savegara.invalid',datetime('now'),'9800000006',NULL,'education','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),600,2000,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=600, agreed_discount_bps=2000,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_education';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_education','test_vendor_education','[TEST] Owner Bagbazar Learning Centre','test-education@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_education','test_vendor_education','[TEST] Bagbazar Learning Centre','Bagbazar','Kathmandu Valley','[TEST] Bagbazar, Bagbazar, Kathmandu Metropolitan City','Kathmandu Metropolitan City','28','Bagbazar','near Bagbazar','[TEST] Placeholder pin for Nearby/map testing only.','7MV7P827+QX',27.702,85.315,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_education';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_education','test_vendor_education',600,2000,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_education','test_vendor_education', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_education_1','test_vendor_education','cat_education','[TEST] IELTS preparation crash course','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',1800000,1440000,40,0,'pay_at_venue',600,2000,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=1200&q=80"]','["test_branch_education"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_education', category_id='cat_education', title='[TEST] IELTS preparation crash course',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=1800000, deal_price_paisa=1440000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=600, agreed_discount_bps=2000, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_education"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_education_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_education_1','cat_education',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_education_1_1','test_deal_education_1','test_branch_education',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_education_1_2','test_deal_education_1','test_branch_education',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_education_2','test_vendor_education','cat_education','[TEST] Spoken English 4-week class','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',750000,600000,40,0,'pay_at_venue',1000,2000,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1503676260728-1c00da094a0b?auto=format&fit=crop&w=1200&q=80"]','["test_branch_education"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_education', category_id='cat_education', title='[TEST] Spoken English 4-week class',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=750000, deal_price_paisa=600000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=1000, agreed_discount_bps=2000, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1503676260728-1c00da094a0b?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_education"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_education_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_education_2','cat_education',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_education_2_1','test_deal_education_2','test_branch_education',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_education_2_2','test_deal_education_2','test_branch_education',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 7. schools — Budhanilkantha: agreed 18%, commission 4%, deal 2 commission 8%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_schools',NULL,'[TEST] Budhanilkantha Kids School','test-schools','[TEST] Owner Budhanilkantha Kids School','test-schools@test.savegara.invalid','test-schools@test.savegara.invalid',datetime('now'),'9800000007',NULL,'schools','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),400,1800,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=400, agreed_discount_bps=1800,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_schools';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_schools','test_vendor_schools','[TEST] Owner Budhanilkantha Kids School','test-schools@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_schools','test_vendor_schools','[TEST] Budhanilkantha Kids School','Budhanilkantha','Kathmandu Valley','[TEST] Budhanilkantha, Budhanilkantha, Budhanilkantha Municipality','Budhanilkantha Municipality','4','Budhanilkantha','near Budhanilkantha temple','[TEST] Placeholder pin for Nearby/map testing only.','7MV7Q9G7+95',27.776,85.363,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_schools';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_schools','test_vendor_schools',400,1800,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_schools','test_vendor_schools', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_schools_1','test_vendor_schools','cat_schools','[TEST] Admission fee waiver week','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',1500000,1230000,40,0,'pay_at_venue',400,1800,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1580582932707-520aed937b7b?auto=format&fit=crop&w=1200&q=80"]','["test_branch_schools"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_schools', category_id='cat_schools', title='[TEST] Admission fee waiver week',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=1500000, deal_price_paisa=1230000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=400, agreed_discount_bps=1800, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1580582932707-520aed937b7b?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_schools"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_schools_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_schools_1','cat_schools',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_schools_1_1','test_deal_schools_1','test_branch_schools',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_schools_1_2','test_deal_schools_1','test_branch_schools',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_schools_2','test_vendor_schools','cat_schools','[TEST] After-school art + coding club','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',600000,492000,40,0,'pay_at_venue',800,1800,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1509062522246-3755977927d7?auto=format&fit=crop&w=1200&q=80"]','["test_branch_schools"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_schools', category_id='cat_schools', title='[TEST] After-school art + coding club',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=600000, deal_price_paisa=492000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=800, agreed_discount_bps=1800, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1509062522246-3755977927d7?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_schools"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_schools_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_schools_2','cat_schools',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_schools_2_1','test_deal_schools_2','test_branch_schools',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_schools_2_2','test_deal_schools_2','test_branch_schools',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 8. recreation — Kirtipur: agreed 22%, commission 7%, deal 2 commission 11%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_recreation',NULL,'[TEST] Kirtipur Adventure Park','test-recreation','[TEST] Owner Kirtipur Adventure Park','test-recreation@test.savegara.invalid','test-recreation@test.savegara.invalid',datetime('now'),'9800000008',NULL,'recreation','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),700,2200,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=700, agreed_discount_bps=2200,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_recreation';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_recreation','test_vendor_recreation','[TEST] Owner Kirtipur Adventure Park','test-recreation@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_recreation','test_vendor_recreation','[TEST] Kirtipur Adventure Park','Kirtipur','Kathmandu Valley','[TEST] Kirtipur, Kirtipur, Kirtipur Municipality','Kirtipur Municipality','5','Kirtipur','near Kirtipur','[TEST] Placeholder pin for Nearby/map testing only.','7MV7M7HG+JQ',27.679,85.277,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_recreation';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_recreation','test_vendor_recreation',700,2200,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_recreation','test_vendor_recreation', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_recreation_1','test_vendor_recreation','cat_recreation','[TEST] Zipline + rope course pass','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',320000,249600,40,0,'pay_at_venue',700,2200,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?auto=format&fit=crop&w=1200&q=80"]','["test_branch_recreation"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_recreation', category_id='cat_recreation', title='[TEST] Zipline + rope course pass',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=320000, deal_price_paisa=249600,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=700, agreed_discount_bps=2200, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_recreation"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_recreation_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_recreation_1','cat_recreation',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_recreation_1_1','test_deal_recreation_1','test_branch_recreation',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_recreation_1_2','test_deal_recreation_1','test_branch_recreation',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_recreation_2','test_vendor_recreation','cat_recreation','[TEST] Family recreation day pass','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',480000,374400,40,0,'pay_at_venue',1100,2200,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?auto=format&fit=crop&w=1200&q=80"]','["test_branch_recreation"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_recreation', category_id='cat_recreation', title='[TEST] Family recreation day pass',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=480000, deal_price_paisa=374400,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=1100, agreed_discount_bps=2200, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_recreation"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_recreation_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_recreation_2','cat_recreation',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_recreation_2_1','test_deal_recreation_2','test_branch_recreation',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_recreation_2_2','test_deal_recreation_2','test_branch_recreation',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 9. groceries — Kalanki: agreed 12%, commission 3%, deal 2 commission 5%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_groceries',NULL,'[TEST] Kalanki Fresh Mart','test-groceries','[TEST] Owner Kalanki Fresh Mart','test-groceries@test.savegara.invalid','test-groceries@test.savegara.invalid',datetime('now'),'9800000009',NULL,'groceries','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),300,1200,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=300, agreed_discount_bps=1200,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_groceries';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_groceries','test_vendor_groceries','[TEST] Owner Kalanki Fresh Mart','test-groceries@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_groceries','test_vendor_groceries','[TEST] Kalanki Fresh Mart','Kalanki','Kathmandu Valley','[TEST] Kalanki, Kalanki, Kathmandu Metropolitan City','Kathmandu Metropolitan City','14','Kalanki','near Kalanki chowk','[TEST] Placeholder pin for Nearby/map testing only.','7MV7M7VJ+5C',27.693,85.281,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_groceries';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_groceries','test_vendor_groceries',300,1200,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_groceries','test_vendor_groceries', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_groceries_1','test_vendor_groceries','cat_groceries','[TEST] Weekly vegetable basket','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',150000,132000,40,0,'pay_at_venue',300,1200,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=1200&q=80"]','["test_branch_groceries"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_groceries', category_id='cat_groceries', title='[TEST] Weekly vegetable basket',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=150000, deal_price_paisa=132000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=300, agreed_discount_bps=1200, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_groceries"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_groceries_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_groceries_1','cat_groceries',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_groceries_1_1','test_deal_groceries_1','test_branch_groceries',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_groceries_1_2','test_deal_groceries_1','test_branch_groceries',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_groceries_2','test_vendor_groceries','cat_groceries','[TEST] Rice + lentil family pack','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',280000,246400,40,0,'pay_at_venue',500,1200,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1578911373434-0cb395d2cbfb?auto=format&fit=crop&w=1200&q=80"]','["test_branch_groceries"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_groceries', category_id='cat_groceries', title='[TEST] Rice + lentil family pack',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=280000, deal_price_paisa=246400,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=500, agreed_discount_bps=1200, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1578911373434-0cb395d2cbfb?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_groceries"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_groceries_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_groceries_2','cat_groceries',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_groceries_2_1','test_deal_groceries_2','test_branch_groceries',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_groceries_2_2','test_deal_groceries_2','test_branch_groceries',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 10. salon — Durbar Marg: agreed 25%, commission 9%, deal 2 commission 4%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_salon',NULL,'[TEST] Durbar Marg Salon','test-salon','[TEST] Owner Durbar Marg Salon','test-salon@test.savegara.invalid','test-salon@test.savegara.invalid',datetime('now'),'9800000010',NULL,'salon','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),900,2500,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=900, agreed_discount_bps=2500,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_salon';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_salon','test_vendor_salon','[TEST] Owner Durbar Marg Salon','test-salon@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_salon','test_vendor_salon','[TEST] Durbar Marg Salon','Durbar Marg','Kathmandu Valley','[TEST] Durbar Marg, Durbar Marg, Kathmandu Metropolitan City','Kathmandu Metropolitan City','1','Durbar Marg','near Durbar Marg','[TEST] Placeholder pin for Nearby/map testing only.','7MV7P869+95',27.711,85.318,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_salon';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_salon','test_vendor_salon',900,2500,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_salon','test_vendor_salon', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_salon_1','test_vendor_salon','cat_salon','[TEST] Haircut + beard styling','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',120000,90000,40,0,'pay_at_venue',900,2500,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1560066984-138dadb4c035?auto=format&fit=crop&w=1200&q=80"]','["test_branch_salon"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_salon', category_id='cat_salon', title='[TEST] Haircut + beard styling',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=120000, deal_price_paisa=90000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=900, agreed_discount_bps=2500, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1560066984-138dadb4c035?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_salon"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_salon_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_salon_1','cat_salon',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_salon_1_1','test_deal_salon_1','test_branch_salon',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_salon_1_2','test_deal_salon_1','test_branch_salon',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_salon_2','test_vendor_salon','cat_salon','[TEST] Keratin treatment session','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',900000,675000,40,0,'pay_at_venue',400,2500,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1522337660859-02fbefca4702?auto=format&fit=crop&w=1200&q=80"]','["test_branch_salon"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_salon', category_id='cat_salon', title='[TEST] Keratin treatment session',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=900000, deal_price_paisa=675000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=400, agreed_discount_bps=2500, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1522337660859-02fbefca4702?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_salon"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_salon_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_salon_2','cat_salon',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_salon_2_1','test_deal_salon_2','test_branch_salon',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_salon_2_2','test_deal_salon_2','test_branch_salon',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 11. fitness — Pulchowk: agreed 20%, commission 8%, deal 2 commission 5%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_fitness',NULL,'[TEST] Pulchowk Fitness Club','test-fitness','[TEST] Owner Pulchowk Fitness Club','test-fitness@test.savegara.invalid','test-fitness@test.savegara.invalid',datetime('now'),'9800000011',NULL,'fitness','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),800,2000,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=800, agreed_discount_bps=2000,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_fitness';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_fitness','test_vendor_fitness','[TEST] Owner Pulchowk Fitness Club','test-fitness@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_fitness','test_vendor_fitness','[TEST] Pulchowk Fitness Club','Pulchowk','Kathmandu Valley','[TEST] Pulchowk, Pulchowk, Lalitpur Metropolitan City','Lalitpur Metropolitan City','3','Pulchowk','near Pulchowk campus','[TEST] Placeholder pin for Nearby/map testing only.','7MV7M8H8+RC',27.6795,85.316,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_fitness';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_fitness','test_vendor_fitness',800,2000,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_fitness','test_vendor_fitness', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_fitness_1','test_vendor_fitness','cat_fitness','[TEST] One-month gym membership','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',450000,360000,40,0,'pay_at_venue',800,2000,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1534438327276-14e5300c3a48?auto=format&fit=crop&w=1200&q=80"]','["test_branch_fitness"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_fitness', category_id='cat_fitness', title='[TEST] One-month gym membership',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=450000, deal_price_paisa=360000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=800, agreed_discount_bps=2000, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1534438327276-14e5300c3a48?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_fitness"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_fitness_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_fitness_1','cat_fitness',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_fitness_1_1','test_deal_fitness_1','test_branch_fitness',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_fitness_1_2','test_deal_fitness_1','test_branch_fitness',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_fitness_2','test_vendor_fitness','cat_fitness','[TEST] Personal training trial pack','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',700000,560000,40,0,'pay_at_venue',500,2000,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1571019613454-1cb2f99b2d8b?auto=format&fit=crop&w=1200&q=80"]','["test_branch_fitness"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_fitness', category_id='cat_fitness', title='[TEST] Personal training trial pack',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=700000, deal_price_paisa=560000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=500, agreed_discount_bps=2000, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1571019613454-1cb2f99b2d8b?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_fitness"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_fitness_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_fitness_2','cat_fitness',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_fitness_2_1','test_deal_fitness_2','test_branch_fitness',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_fitness_2_2','test_deal_fitness_2','test_branch_fitness',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 12. transport — Gongabu: agreed 10%, commission 4%, deal 2 commission 6%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_transport',NULL,'[TEST] Gongabu Travel Desk','test-transport','[TEST] Owner Gongabu Travel Desk','test-transport@test.savegara.invalid','test-transport@test.savegara.invalid',datetime('now'),'9800000012',NULL,'transport','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),400,1000,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=400, agreed_discount_bps=1000,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_transport';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_transport','test_vendor_transport','[TEST] Owner Gongabu Travel Desk','test-transport@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_transport','test_vendor_transport','[TEST] Gongabu Travel Desk','Gongabu','Kathmandu Valley','[TEST] Gongabu, Gongabu, Kathmandu Metropolitan City','Kathmandu Metropolitan City','29','Gongabu','near Gongabu bus park','[TEST] Placeholder pin for Nearby/map testing only.','7MV7P8M6+XR',27.735,85.312,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_transport';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_transport','test_vendor_transport',400,1000,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_transport','test_vendor_transport', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_transport_1','test_vendor_transport','cat_transport','[TEST] Kathmandu–Pokhara tourist bus seat','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',180000,162000,40,0,'pay_at_venue',400,1000,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&w=1200&q=80"]','["test_branch_transport"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_transport', category_id='cat_transport', title='[TEST] Kathmandu–Pokhara tourist bus seat',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=180000, deal_price_paisa=162000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=400, agreed_discount_bps=1000, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_transport"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_transport_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_transport_1','cat_transport',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_transport_1_1','test_deal_transport_1','test_branch_transport',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_transport_1_2','test_deal_transport_1','test_branch_transport',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_transport_2','test_vendor_transport','cat_transport','[TEST] Airport pickup ride voucher','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',250000,225000,40,0,'pay_at_venue',600,1000,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1436491865332-7a61a109cc05?auto=format&fit=crop&w=1200&q=80"]','["test_branch_transport"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_transport', category_id='cat_transport', title='[TEST] Airport pickup ride voucher',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=250000, deal_price_paisa=225000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=600, agreed_discount_bps=1000, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1436491865332-7a61a109cc05?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_transport"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_transport_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_transport_2','cat_transport',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_transport_2_1','test_deal_transport_2','test_branch_transport',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_transport_2_2','test_deal_transport_2','test_branch_transport',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 13. lifestyle — Boudha: agreed 28%, commission 11%, deal 2 commission 7%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_lifestyle',NULL,'[TEST] Boudha Lifestyle Studio','test-lifestyle','[TEST] Owner Boudha Lifestyle Studio','test-lifestyle@test.savegara.invalid','test-lifestyle@test.savegara.invalid',datetime('now'),'9800000013',NULL,'lifestyle','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),1100,2800,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=1100, agreed_discount_bps=2800,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_lifestyle';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_lifestyle','test_vendor_lifestyle','[TEST] Owner Boudha Lifestyle Studio','test-lifestyle@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_lifestyle','test_vendor_lifestyle','[TEST] Boudha Lifestyle Studio','Boudha','Kathmandu Valley','[TEST] Boudha, Boudha, Kathmandu Metropolitan City','Kathmandu Metropolitan City','6','Boudha','near Boudha stupa','[TEST] Placeholder pin for Nearby/map testing only.','7MV7P9C6+CQ',27.721,85.362,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_lifestyle';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_lifestyle','test_vendor_lifestyle',1100,2800,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_lifestyle','test_vendor_lifestyle', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_lifestyle_1','test_vendor_lifestyle','cat_lifestyle','[TEST] Pottery workshop for two','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',350000,252000,40,0,'pay_at_venue',1100,2800,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=1200&q=80"]','["test_branch_lifestyle"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_lifestyle', category_id='cat_lifestyle', title='[TEST] Pottery workshop for two',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=350000, deal_price_paisa=252000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=1100, agreed_discount_bps=2800, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_lifestyle"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_lifestyle_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_lifestyle_1','cat_lifestyle',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_lifestyle_1_1','test_deal_lifestyle_1','test_branch_lifestyle',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_lifestyle_1_2','test_deal_lifestyle_1','test_branch_lifestyle',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_lifestyle_2','test_vendor_lifestyle','cat_lifestyle','[TEST] Weekend photography walk','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',240000,172800,40,0,'pay_at_venue',700,2800,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1471341971476-ae15ff5dd4ea?auto=format&fit=crop&w=1200&q=80"]','["test_branch_lifestyle"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_lifestyle', category_id='cat_lifestyle', title='[TEST] Weekend photography walk',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=240000, deal_price_paisa=172800,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=700, agreed_discount_bps=2800, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1471341971476-ae15ff5dd4ea?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_lifestyle"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_lifestyle_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_lifestyle_2','cat_lifestyle',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_lifestyle_2_1','test_deal_lifestyle_2','test_branch_lifestyle',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_lifestyle_2_2','test_deal_lifestyle_2','test_branch_lifestyle',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 14. fashion — New Road: agreed 30%, commission 10%, deal 2 commission 14%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_fashion',NULL,'[TEST] New Road Fashion House','test-fashion','[TEST] Owner New Road Fashion House','test-fashion@test.savegara.invalid','test-fashion@test.savegara.invalid',datetime('now'),'9800000014',NULL,'fashion','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),1000,3000,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=1000, agreed_discount_bps=3000,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_fashion';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_fashion','test_vendor_fashion','[TEST] Owner New Road Fashion House','test-fashion@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_fashion','test_vendor_fashion','[TEST] New Road Fashion House','New Road','Kathmandu Valley','[TEST] New Road, New Road, Kathmandu Metropolitan City','Kathmandu Metropolitan City','22','New Road','near New Road gate','[TEST] Placeholder pin for Nearby/map testing only.','7MV7P836+22',27.7025,85.31,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_fashion';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_fashion','test_vendor_fashion',1000,3000,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_fashion','test_vendor_fashion', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_fashion_1','test_vendor_fashion','cat_fashion','[TEST] Festive kurta set','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',550000,385000,40,0,'pay_at_venue',1000,3000,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=1200&q=80"]','["test_branch_fashion"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_fashion', category_id='cat_fashion', title='[TEST] Festive kurta set',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=550000, deal_price_paisa=385000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=1000, agreed_discount_bps=3000, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_fashion"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_fashion_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_fashion_1','cat_fashion',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_fashion_1_1','test_deal_fashion_1','test_branch_fashion',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_fashion_1_2','test_deal_fashion_1','test_branch_fashion',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_fashion_2','test_vendor_fashion','cat_fashion','[TEST] Sneakers clearance pair','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',420000,294000,40,0,'pay_at_venue',1400,3000,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1445205170230-053b83016050?auto=format&fit=crop&w=1200&q=80"]','["test_branch_fashion"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_fashion', category_id='cat_fashion', title='[TEST] Sneakers clearance pair',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=420000, deal_price_paisa=294000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=1400, agreed_discount_bps=3000, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1445205170230-053b83016050?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_fashion"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_fashion_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_fashion_2','cat_fashion',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_fashion_2_1','test_deal_fashion_2','test_branch_fashion',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_fashion_2_2','test_deal_fashion_2','test_branch_fashion',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 15. beauty — Kumaripati: agreed 24%, commission 8%, deal 2 commission 12%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_beauty',NULL,'[TEST] Kumaripati Beauty Bar','test-beauty','[TEST] Owner Kumaripati Beauty Bar','test-beauty@test.savegara.invalid','test-beauty@test.savegara.invalid',datetime('now'),'9800000015',NULL,'beauty','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),800,2400,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=800, agreed_discount_bps=2400,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_beauty';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_beauty','test_vendor_beauty','[TEST] Owner Kumaripati Beauty Bar','test-beauty@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_beauty','test_vendor_beauty','[TEST] Kumaripati Beauty Bar','Kumaripati','Kathmandu Valley','[TEST] Kumaripati, Kumaripati, Lalitpur Metropolitan City','Lalitpur Metropolitan City','15','Kumaripati','near Kumaripati','[TEST] Placeholder pin for Nearby/map testing only.','7MV7M8F9+6J',27.673,85.319,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_beauty';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_beauty','test_vendor_beauty',800,2400,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_beauty','test_vendor_beauty', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_beauty_1','test_vendor_beauty','cat_beauty','[TEST] Facial + cleanup session','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',280000,212800,40,0,'pay_at_venue',800,2400,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1596462502278-27bfdc403348?auto=format&fit=crop&w=1200&q=80"]','["test_branch_beauty"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_beauty', category_id='cat_beauty', title='[TEST] Facial + cleanup session',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=280000, deal_price_paisa=212800,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=800, agreed_discount_bps=2400, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1596462502278-27bfdc403348?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_beauty"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_beauty_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_beauty_1','cat_beauty',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_beauty_1_1','test_deal_beauty_1','test_branch_beauty',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_beauty_1_2','test_deal_beauty_1','test_branch_beauty',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_beauty_2','test_vendor_beauty','cat_beauty','[TEST] Bridal makeup trial','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',1400000,1064000,40,0,'pay_at_venue',1200,2400,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?auto=format&fit=crop&w=1200&q=80"]','["test_branch_beauty"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_beauty', category_id='cat_beauty', title='[TEST] Bridal makeup trial',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=1400000, deal_price_paisa=1064000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=1200, agreed_discount_bps=2400, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_beauty"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_beauty_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_beauty_2','cat_beauty',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_beauty_2_1','test_deal_beauty_2','test_branch_beauty',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_beauty_2_2','test_deal_beauty_2','test_branch_beauty',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 16. electronics — Sankhamul: agreed 15%, commission 6%, deal 2 commission 9%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_electronics',NULL,'[TEST] Sankhamul Gadget Store','test-electronics','[TEST] Owner Sankhamul Gadget Store','test-electronics@test.savegara.invalid','test-electronics@test.savegara.invalid',datetime('now'),'9800000016',NULL,'electronics','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),600,1500,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=600, agreed_discount_bps=1500,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_electronics';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_electronics','test_vendor_electronics','[TEST] Owner Sankhamul Gadget Store','test-electronics@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_electronics','test_vendor_electronics','[TEST] Sankhamul Gadget Store','Sankhamul','Kathmandu Valley','[TEST] Sankhamul, Sankhamul, Kathmandu Metropolitan City','Kathmandu Metropolitan City','10','Sankhamul','near Sankhamul','[TEST] Placeholder pin for Nearby/map testing only.','7MV7M8PV+26',27.685,85.343,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_electronics';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_electronics','test_vendor_electronics',600,1500,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_electronics','test_vendor_electronics', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_electronics_1','test_vendor_electronics','cat_electronics','[TEST] Wireless earbuds deal','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',650000,552500,40,0,'pay_at_venue',600,1500,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1590658268037-6bf12165a8df?auto=format&fit=crop&w=1200&q=80"]','["test_branch_electronics"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_electronics', category_id='cat_electronics', title='[TEST] Wireless earbuds deal',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=650000, deal_price_paisa=552500,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=600, agreed_discount_bps=1500, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1590658268037-6bf12165a8df?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_electronics"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_electronics_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_electronics_1','cat_electronics',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_electronics_1_1','test_deal_electronics_1','test_branch_electronics',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_electronics_1_2','test_deal_electronics_1','test_branch_electronics',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_electronics_2','test_vendor_electronics','cat_electronics','[TEST] Phone screen guard + cover pack','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',180000,153000,40,0,'pay_at_venue',900,1500,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1601784551446-20c9e07cdbdb?auto=format&fit=crop&w=1200&q=80"]','["test_branch_electronics"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_electronics', category_id='cat_electronics', title='[TEST] Phone screen guard + cover pack',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=180000, deal_price_paisa=153000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=900, agreed_discount_bps=1500, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1601784551446-20c9e07cdbdb?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_electronics"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_electronics_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_electronics_2','cat_electronics',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_electronics_2_1','test_deal_electronics_2','test_branch_electronics',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_electronics_2_2','test_deal_electronics_2','test_branch_electronics',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 17. entertainment — Sundhara: agreed 20%, commission 7%, deal 2 commission 3%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_entertainment',NULL,'[TEST] Sundhara Cinema Club','test-entertainment','[TEST] Owner Sundhara Cinema Club','test-entertainment@test.savegara.invalid','test-entertainment@test.savegara.invalid',datetime('now'),'9800000017',NULL,'entertainment','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),700,2000,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=700, agreed_discount_bps=2000,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_entertainment';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_entertainment','test_vendor_entertainment','[TEST] Owner Sundhara Cinema Club','test-entertainment@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_entertainment','test_vendor_entertainment','[TEST] Sundhara Cinema Club','Sundhara','Kathmandu Valley','[TEST] Sundhara, Sundhara, Kathmandu Metropolitan City','Kathmandu Metropolitan City','11','Sundhara','near Sundhara','[TEST] Placeholder pin for Nearby/map testing only.','7MV7P827+2H',27.7,85.314,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_entertainment';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_entertainment','test_vendor_entertainment',700,2000,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_entertainment','test_vendor_entertainment', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_entertainment_1','test_vendor_entertainment','cat_entertainment','[TEST] Two movie tickets + popcorn','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',160000,128000,40,0,'pay_at_venue',700,2000,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=1200&q=80"]','["test_branch_entertainment"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_entertainment', category_id='cat_entertainment', title='[TEST] Two movie tickets + popcorn',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=160000, deal_price_paisa=128000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=700, agreed_discount_bps=2000, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_entertainment"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_entertainment_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_entertainment_1','cat_entertainment',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_entertainment_1_1','test_deal_entertainment_1','test_branch_entertainment',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_entertainment_1_2','test_deal_entertainment_1','test_branch_entertainment',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_entertainment_2','test_vendor_entertainment','cat_entertainment','[TEST] Weekday matinee ticket pair','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',90000,72000,40,0,'pay_at_venue',300,2000,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1478720568477-152d9b164e26?auto=format&fit=crop&w=1200&q=80"]','["test_branch_entertainment"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_entertainment', category_id='cat_entertainment', title='[TEST] Weekday matinee ticket pair',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=90000, deal_price_paisa=72000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=300, agreed_discount_bps=2000, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1478720568477-152d9b164e26?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_entertainment"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_entertainment_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_entertainment_2','cat_entertainment',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_entertainment_2_1','test_deal_entertainment_2','test_branch_entertainment',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_entertainment_2_2','test_deal_entertainment_2','test_branch_entertainment',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

-- 18. travel — Patan Dhoka: agreed 18%, commission 5%, deal 2 commission 9%
INSERT OR IGNORE INTO vendors
 (id,vendor_number,business_name,slug,owner_name,email,email_canonical,email_verified_at,mobile,mobile_verified_at,category,description,status,approval_note,approved_at,commission_rate_bps,agreed_discount_bps,opening_hours_json,created_at,updated_at)
 VALUES ('test_vendor_travel',NULL,'[TEST] Patan Travel Studio','test-travel','[TEST] Owner Patan Travel Studio','test-travel@test.savegara.invalid','test-travel@test.savegara.invalid',datetime('now'),'9800000018',NULL,'travel','[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.','active','[TEST] booking-fee trial seed',datetime('now'),500,1800,'{"mon":{"open":"09:00","close":"20:00"},"tue":{"open":"09:00","close":"20:00"},"wed":{"open":"09:00","close":"20:00"},"thu":{"open":"09:00","close":"20:00"},"fri":{"open":"09:00","close":"20:00"},"sun":{"open":"09:00","close":"20:00"},"sat":{"open":"10:00","close":"18:00"}}',datetime('now'),datetime('now'));
UPDATE vendors SET status='active', deleted_at=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')),
  commission_rate_bps=500, agreed_discount_bps=1800,
  description='[TEST] Trial vendor for SaveGara booking-fee testing only. Not a real business; do not visit, call or pay.',
  approval_note='[TEST] booking-fee trial seed', updated_at=datetime('now')
 WHERE id='test_vendor_travel';
INSERT OR IGNORE INTO vendor_staff (id,vendor_id,name,email,password_hash,role,status,created_at,updated_at)
 VALUES ('test_staff_travel','test_vendor_travel','[TEST] Owner Patan Travel Studio','test-travel@test.savegara.invalid','TEST_DISABLED_NO_LOGIN','owner','active',datetime('now'),datetime('now'));
INSERT OR IGNORE INTO vendor_branches
 (id,vendor_id,name,area,city,address,municipality,ward,tole,landmark,directions_note,plus_code,lat,lng,phone,is_primary,created_at,updated_at)
 VALUES ('test_branch_travel','test_vendor_travel','[TEST] Patan Travel Studio','Patan Dhoka','Kathmandu Valley','[TEST] Patan Dhoka, Patan Dhoka, Lalitpur Metropolitan City','Lalitpur Metropolitan City','16','Patan Dhoka','near Patan Dhoka','[TEST] Placeholder pin for Nearby/map testing only.','7MV7M8GF+CJ',27.676,85.324,NULL,1,datetime('now'),datetime('now'));
DELETE FROM vendor_fee_agreements WHERE vendor_id='test_vendor_travel';
INSERT INTO vendor_fee_agreements (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at)
 VALUES ('test_feeagr_travel','test_vendor_travel',500,1800,'[TEST] Trial bypass',datetime('now'));
INSERT OR IGNORE INTO contract_acceptances
 (id,vendor_id,contract_id,signer_name,content_hash,device_info,session_ref,accepted_at,acknowledged_at,acknowledged_by,acknowledgement_note)
SELECT 'test_acceptance_travel','test_vendor_travel', c.id,
 '[TEST] Trial signer','TEST_PLACEHOLDER_NOT_A_REAL_SIGNATURE','trial-seed','trial-seed',
 datetime('now'),datetime('now'),NULL,'[TEST] trial seed — contract bypass, not a real partner'
FROM contracts c WHERE c.kind='vendor_agreement' AND c.version='2.1-draft';

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_travel_1','test_vendor_travel','cat_travel','[TEST] Nagarkot sunrise day trip','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',450000,369000,40,0,'pay_at_venue',500,1800,0,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1506905925346-21bda4d32df4?auto=format&fit=crop&w=1200&q=80"]','["test_branch_travel"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_travel', category_id='cat_travel', title='[TEST] Nagarkot sunrise day trip',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=450000, deal_price_paisa=369000,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=500, agreed_discount_bps=1800, fee_override=0, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1506905925346-21bda4d32df4?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_travel"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_travel_1';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_travel_1','cat_travel',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_travel_1_1','test_deal_travel_1','test_branch_travel',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_travel_1_2','test_deal_travel_1','test_branch_travel',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));

INSERT OR IGNORE INTO deals
 (id,vendor_id,category_id,title,description,deal_type,status,normal_price_paisa,deal_price_paisa,quantity_total,quantity_claimed,payment_mode,commission_rate_bps,agreed_discount_bps,fee_override,fee_model,terms_inclusions,redemption_method,cancellation_policy,photo_keys_json,branch_ids_json,delivery_mode,bookable,accept_required,plus_early_access_minutes,plus_member_only,starts_at,expires_at,created_at,updated_at)
 VALUES ('test_deal_travel_2','test_vendor_travel','cat_travel','[TEST] Kathmandu heritage walking tour','[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.','discount','live',280000,229600,40,0,'pay_at_venue',900,1800,1,'booking_fee','[TEST] Trial inclusion. Venue bill is separate from the SaveGara deposit.','[TEST] Show the SaveGara claim code only after the deposit is confirmed.','[TEST] Trial cancellation wording.','["https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=1200&q=80"]','["test_branch_travel"]','visit',1,0,0,0,datetime('now','-1 day'),datetime('now','+30 days'),datetime('now'),datetime('now'));
UPDATE deals SET vendor_id='test_vendor_travel', category_id='cat_travel', title='[TEST] Kathmandu heritage walking tour',
  description='[TEST] Trial booking-fee deal. Customer pays SaveGara the deposit, then the venue price at the premises. Not a real offer — do not pay or travel for it.',
  status='live', deleted_at=NULL, paused_reason=NULL,
  normal_price_paisa=280000, deal_price_paisa=229600,
  payment_mode='pay_at_venue', token_amount_paisa=NULL,
  commission_rate_bps=900, agreed_discount_bps=1800, fee_override=1, fee_model='booking_fee',
  photo_keys_json='["https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=1200&q=80"]', branch_ids_json='["test_branch_travel"]',
  expires_at=datetime('now','+30 days'), updated_at=datetime('now')
 WHERE id='test_deal_travel_2';
INSERT OR IGNORE INTO deal_categories (deal_id,category_id,is_primary,created_at) VALUES ('test_deal_travel_2','cat_travel',1,datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_travel_2_1','test_deal_travel_2','test_branch_travel',date('now','+1 days'),'10:00','11:00',6,0,0,datetime('now'),datetime('now'));
INSERT OR IGNORE INTO deal_slots (id,deal_id,branch_id,slot_date,starts_at,ends_at,capacity,booked,is_peak,created_at,updated_at)
 VALUES ('test_slot_travel_2_2','test_deal_travel_2','test_branch_travel',date('now','+2 days'),'13:00','14:00',8,0,0,datetime('now'),datetime('now'));


-- Check (optional, run separately):
-- SELECT COUNT(*) FROM vendors WHERE id LIKE 'test_vendor_%';  -- 18
-- SELECT COUNT(*) FROM deals WHERE id LIKE 'test_deal_%' AND fee_model='booking_fee' AND status='live';  -- 36
-- SELECT business_name, commission_rate_bps, agreed_discount_bps FROM vendors WHERE id LIKE 'test_vendor_%' ORDER BY business_name;
