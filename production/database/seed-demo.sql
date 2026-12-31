-- DEMO SEED — LOCAL DEVELOPMENT ONLY. Never run against production.
-- Demo logins (local only):
--   Vendor:  demo-vendor@savegara.local / demo-vendor-password
--   Nexus:   demo-nexus@savegara.local  / demo-nexus-password
--   Customer mobile 9812345678 / demo-customer-password (already verified)
-- All rows are labelled demo_* and business name carries [DEMO].

INSERT OR IGNORE INTO categories (id, name, slug, sort_order, is_hero) VALUES
  ('cat_dental','Dental','dental',1,1), ('cat_health','Health','health',2,1),
  ('cat_food','Food & Drink','food',3,0), ('cat_spa','Spa & Wellness','spa',4,0),
  ('cat_stays','Stays','stays',5,0), ('cat_education','Education','education',6,1),
  ('cat_schools','Schools','schools',7,1), ('cat_recreation','Recreation','recreation',8,0),
  ('cat_groceries','Groceries','groceries',9,0), ('cat_salon','Salon','salon',10,0),
  ('cat_fitness','Fitness','fitness',11,0), ('cat_transport','Bus & Airlines','transport',12,0),
  ('cat_lifestyle','Lifestyle','lifestyle',13,0), ('cat_fashion','Fashion','fashion',14,0),
  ('cat_beauty','Beauty','beauty',15,0), ('cat_electronics','Electronics','electronics',16,0),
  ('cat_entertainment','Entertainment','entertainment',17,0), ('cat_travel','Travel','travel',18,0);

INSERT OR IGNORE INTO nexus_users (id, name, email, password_hash, role, created_at, updated_at) VALUES
  ('demo_nexus', '[DEMO] Nexus Admin', 'demo-nexus@savegara.local',
   'pbkdf2$100000$230d6e2f6111a539eefcd416b80d52c1$4c3219c75011649df5ab357a47954f2cc2731bef1fb7f0124d54ee980a6daef9',
   'nexus_super_admin', '2026-12-26T00:00:00Z', '2026-12-26T00:00:00Z');

INSERT OR IGNORE INTO vendors (id, vendor_number, business_name, slug, owner_name, email, email_canonical, email_verified_at, mobile, category, status, created_at, updated_at) VALUES
  ('demo_vendor', 1, '[DEMO] Thamel Spa', 'demo-thamel-spa', 'Demo Owner',
   'demo-vendor@savegara.local', 'demo-vendor@savegara.local', '2026-12-26T00:00:00Z', '9811111111', 'spa', 'active',
   '2026-12-26T00:00:00Z', '2026-12-26T00:00:00Z');

INSERT OR IGNORE INTO vendor_staff (id, vendor_id, name, email, password_hash, role, created_at, updated_at) VALUES
  ('demo_staff', 'demo_vendor', 'Demo Owner', 'demo-vendor@savegara.local',
   'pbkdf2$100000$94a10fb4bd49ab2a429d0b1e246abc03$c2850c6da869bb997b148480cc56cfc846bd5e39b0238a3ae5214a4c5e633c35',
   'owner', '2026-12-26T00:00:00Z', '2026-12-26T00:00:00Z');

INSERT OR IGNORE INTO vendor_branches (id, vendor_id, name, area, city, lat, lng, is_primary, created_at, updated_at) VALUES
  ('demo_branch', 'demo_vendor', '[DEMO] Thamel Spa', 'Thamel', 'Kathmandu Valley', 27.7154, 85.3123, 1,
   '2026-12-26T00:00:00Z', '2026-12-26T00:00:00Z');

INSERT OR IGNORE INTO users (id, name, mobile, mobile_verified_at, email, email_canonical, email_verified_at, password_hash, consent_at, created_at, updated_at) VALUES
  ('demo_customer', '[DEMO] Customer', '9812345678', '2026-12-26T00:00:00Z',
   'demo-customer@savegara.local', 'demo-customer@savegara.local', '2026-12-26T00:00:00Z',
   'pbkdf2$100000$0b2d142e7f41a53830ae1a02f13efd0c$7870815b002f173e5ddd6f783a14aec52f2436835db04f3466b8fedb8cb89a75',
   '2026-12-26T00:00:00Z', '2026-12-26T00:00:00Z', '2026-12-26T00:00:00Z');

INSERT OR IGNORE INTO deals (id, vendor_id, category_id, title, description, status,
  normal_price_paisa, deal_price_paisa, quantity_total, quantity_claimed, payment_mode,
  token_amount_paisa, terms_inclusions, redemption_method, bookable, expires_at, created_at, updated_at) VALUES
  ('demo_deal', 'demo_vendor', 'cat_spa', '[DEMO] Post-Trekking Massage in Thamel',
   'Demo deal for local API testing only.', 'live', 300000, 149900, 20, 0, 'token', 50000,
   '60-minute massage, towel and tea included.', 'Show claim code at reception.',
   1, '2099-01-01T00:00:00Z', '2026-12-26T00:00:00Z', '2026-12-26T00:00:00Z');

INSERT OR IGNORE INTO deal_slots (id, deal_id, branch_id, slot_date, starts_at, ends_at, capacity, booked, is_peak, created_at, updated_at) VALUES
  ('demo_slot_1', 'demo_deal', 'demo_branch', '2099-01-01', '17:00', '18:00', 4, 0, 1,
   '2026-12-26T00:00:00Z', '2026-12-26T00:00:00Z'),
  ('demo_slot_2', 'demo_deal', 'demo_branch', '2099-01-01', '13:00', '14:00', 4, 0, 0,
   '2026-12-26T00:00:00Z', '2026-12-26T00:00:00Z');

-- Demo vendor has signed the current agreement (publish gate: approved + signed).
INSERT OR IGNORE INTO contracts (id, kind, version, title, body, created_at) VALUES
  ('contract_vendor_agreement_2.1-draft', 'vendor_agreement', '2.1-draft',
   '[DEMO] Vendor agreement', 'Demo seed only.', '2026-12-26T00:00:00Z');
INSERT OR IGNORE INTO contract_acceptances
  (id, vendor_id, contract_id, signer_name, content_hash, accepted_at) VALUES
  ('demo_acceptance', 'demo_vendor', 'contract_vendor_agreement_2.1-draft',
   'Demo Owner', 'demo', '2026-12-26T00:00:00Z');

-- Demo booking-fee deal. The original demo_deal stays a token deal so the
-- existing claim and redeem path is unchanged.
-- Split: agreed discount 25%, SaveGara commission 10%, customer discount 15%.
-- Normal NPR 1,000 → fee NPR 100 to SaveGara, venue NPR 750, customer total NPR 850.
UPDATE vendors SET commission_rate_bps = 1000, agreed_discount_bps = 2500 WHERE id = 'demo_vendor';
INSERT OR IGNORE INTO vendor_fee_agreements
  (id, vendor_id, commission_rate_bps, agreed_discount_bps, signer_name, accepted_at) VALUES
  ('demo_fee_agreement', 'demo_vendor', 1000, 2500, 'Demo Owner', '2026-12-26T00:00:00Z');
INSERT OR IGNORE INTO deals (id, vendor_id, category_id, title, description, status,
  normal_price_paisa, deal_price_paisa, quantity_total, quantity_claimed, payment_mode,
  commission_rate_bps, agreed_discount_bps, fee_override, fee_model, terms_inclusions, redemption_method, bookable, expires_at, created_at, updated_at) VALUES
  ('demo_fee_deal', 'demo_vendor', 'cat_spa', '[DEMO] Booking-fee massage in Thamel',
   'Demo booking-fee deal. Customer pays SaveGara NPR 100, then NPR 750 at the venue. Customer discount 15% versus NPR 1,000.',
   'live', 100000, 75000, 10, 0, 'pay_at_venue', 1000, 2500, 0, 'booking_fee',
   '60-minute massage. Venue bill is separate from the SaveGara booking fee.',
   'Show the claim QR only after the booking fee is confirmed.',
   0, '2099-01-01T00:00:00Z', '2026-12-26T00:00:00Z', '2026-12-26T00:00:00Z');
INSERT OR IGNORE INTO site_settings (key, value_json, updated_by, updated_at) VALUES
  ('company_profile', '{"tradingName":"SaveGara","esewa":"9800000000","khalti":"9800000000","fonepay":"SAVEGARA-DEMO","bankName":"Demo Bank","accountName":"SaveGara Demo","accountNumber":"000111222","paymentInstructions":"Local demo payment details only. Pay the booking fee, then submit the transaction ID."}', 'seed', '2026-12-26T00:00:00Z');

