-- SaveGara production schema (Cloudflare D1 / SQLite)
-- Money: integer paisa. Timestamps: ISO-8601 UTC text. IDs: text.
-- No secrets stored plain: password_hash / key_hash only.

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------- users
CREATE TABLE users (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  mobile          TEXT UNIQUE,            -- Nepal 98... or +<country>...
  mobile_verified_at TEXT,
  email           TEXT UNIQUE,
  email_canonical TEXT,                   -- +tag/Gmail-dot normalised (025)
  email_verified_at TEXT,
  password_hash   TEXT,
  status          TEXT NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active','blocked','deleted')),
  points_balance  INTEGER NOT NULL DEFAULT 0,
  referral_code   TEXT UNIQUE,
  referred_by     TEXT REFERENCES users(id),
  consent_at      TEXT,                   -- terms/privacy consent
  no_show_count   INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  deleted_at      TEXT
);

CREATE TABLE otp_codes (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id),
  destination TEXT NOT NULL,              -- mobile or email
  channel     TEXT NOT NULL CHECK (channel IN ('sms','email')),
  code_hash   TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  consumed_at TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_otp_destination ON otp_codes(destination, created_at);

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id),
  vendor_staff_id TEXT,                   -- FK added below via staff table
  nexus_user_id   TEXT,
  token_hash  TEXT NOT NULL UNIQUE,
  device_info TEXT,
  expires_at  TEXT NOT NULL,
  revoked_at  TEXT,
  created_at  TEXT NOT NULL,
  last_seen_at TEXT,
  ip_hash     TEXT                    -- SHA-256 only, never plain IP
);

-- -------------------------------------------------------------- vendors
CREATE TABLE vendors (
  id              TEXT PRIMARY KEY,
  vendor_number   INTEGER UNIQUE,          -- registry no. SG-V-0001, assigned at signup, never reused
  business_name   TEXT NOT NULL,
  slug            TEXT UNIQUE,
  owner_name      TEXT,
  email           TEXT UNIQUE,
  email_canonical TEXT,                   -- +tag/Gmail-dot normalised (025)
  email_verified_at TEXT,                 -- publish gate (025)
  mobile_verified_at TEXT,                -- ready for SMS provider (025)
  mobile          TEXT,
  category        TEXT,
  description     TEXT,
  logo_key        TEXT,                   -- R2 object key
  cover_key       TEXT,
  status          TEXT NOT NULL DEFAULT 'pending_approval'
                  CHECK (status IN ('pending_approval','active','suspended','rejected')),
  approval_note   TEXT,
  approved_by     TEXT,
  approved_at     TEXT,
  commission_rate_bps INTEGER,            -- basis points, NULL = category default
  agreed_discount_bps INTEGER,            -- vendor agreed customer discount, basis points of normal price
  payout_method   TEXT,                   -- bank / esewa / khalti / fonepay
  payout_details_encrypted TEXT,          -- AES-GCM ciphertext (PAYOUT_ENCRYPTION_KEY), masked in API
  payout_account_name TEXT,
  payout_masked   TEXT,                   -- e.g. ****1234, safe to show vendor/Nexus lists
  pan_or_registration TEXT,
  opening_hours_json TEXT,
  holidays_json   TEXT,
  automation_json TEXT,                   -- auto-accept, alerts, reports
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  deleted_at      TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_vendors_number ON vendors(vendor_number);

CREATE TABLE vendor_branches (
  id          TEXT PRIMARY KEY,
  vendor_id   TEXT NOT NULL REFERENCES vendors(id),
  name        TEXT NOT NULL,
  area        TEXT,                       -- e.g. Thamel
  city        TEXT NOT NULL DEFAULT 'Kathmandu Valley',
  address     TEXT,
  municipality TEXT, ward TEXT, tole TEXT, landmark TEXT,
  directions_note TEXT, plus_code TEXT, -- Nepal free-pin address (009)
  lat         REAL,
  lng         REAL,
  phone       TEXT,
  is_primary  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX idx_branches_vendor ON vendor_branches(vendor_id);
CREATE INDEX idx_branches_area ON vendor_branches(area, city);

CREATE TABLE vendor_staff (
  id            TEXT PRIMARY KEY,
  vendor_id     TEXT NOT NULL REFERENCES vendors(id),
  name          TEXT NOT NULL,
  email         TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'staff'
                CHECK (role IN ('owner','manager','staff','viewer')),
  status        TEXT NOT NULL DEFAULT 'active'
                CHECK (status IN ('active','disabled')),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  UNIQUE (vendor_id, email)
);
CREATE INDEX idx_staff_vendor ON vendor_staff(vendor_id);

CREATE TABLE vendor_documents (
  id          TEXT PRIMARY KEY,
  vendor_id   TEXT NOT NULL REFERENCES vendors(id),
  kind        TEXT NOT NULL,              -- registration, pan, citizenship, other
  file_key    TEXT NOT NULL,              -- R2 object key
  status      TEXT NOT NULL DEFAULT 'submitted'
              CHECK (status IN ('submitted','verified','rejected')),
  reviewed_by TEXT,
  original_name TEXT,
  content_type TEXT,
  size_bytes INTEGER,
  reviewed_at TEXT,
  review_note TEXT,
  created_at  TEXT NOT NULL
);

-- ---------------------------------------------------------------- deals
CREATE TABLE categories (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL UNIQUE,
  slug      TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_hero   INTEGER NOT NULL DEFAULT 0,   -- dental/health/education focus
  parent_id TEXT REFERENCES categories(id), -- subcategory tree (008)
  icon      TEXT,
  image_url TEXT,
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT
);

-- Multi-category deals (008); deals.category_id stays the primary category.
CREATE TABLE deal_categories (
  deal_id     TEXT NOT NULL REFERENCES deals(id),
  category_id TEXT NOT NULL REFERENCES categories(id),
  is_primary  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (deal_id, category_id)
);
CREATE INDEX idx_deal_categories_cat ON deal_categories(category_id, deal_id);

-- Referrals (008): pending until the referred customer's first redemption.
CREATE TABLE referrals (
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
CREATE INDEX idx_referrals_referrer ON referrals(referrer_user_id, status);

CREATE TABLE deals (
  id              TEXT PRIMARY KEY,
  vendor_id       TEXT NOT NULL REFERENCES vendors(id),
  category_id     TEXT REFERENCES categories(id),
  title           TEXT NOT NULL,
  description     TEXT,
  deal_type       TEXT NOT NULL DEFAULT 'discount'
                  CHECK (deal_type IN ('last_minute','coupon','discount','flash_sale','bundle')),
  status          TEXT NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft','paused','live','sold_out','expired','ended')),
  paused_reason   TEXT,                   -- plain-words reason + fix target
  normal_price_paisa INTEGER NOT NULL,
  deal_price_paisa   INTEGER NOT NULL,
  member_price_paisa INTEGER,             -- SaveGara Plus price
  peak_price_paisa   INTEGER,
  off_peak_price_paisa INTEGER,
  quantity_total  INTEGER,
  quantity_claimed INTEGER NOT NULL DEFAULT 0,
  payment_mode    TEXT NOT NULL DEFAULT 'pay_at_venue'
                  CHECK (payment_mode IN ('pay_at_venue','token','full_prepay')),
  token_amount_paisa INTEGER,
  commission_rate_bps INTEGER,
  agreed_discount_bps INTEGER,            -- agreed customer discount locked on this deal
  fee_override    INTEGER NOT NULL DEFAULT 0, -- 1 = Nexus overrode this deal's split
  fee_model       TEXT NOT NULL DEFAULT 'legacy', -- legacy | booking_fee
  terms_inclusions TEXT,                  -- go-live checklist required
  redemption_method TEXT,                 -- go-live checklist required
  cancellation_policy TEXT,
  photo_keys_json TEXT,                   -- R2 object keys
  video_key       TEXT,
  branch_ids_json TEXT,                   -- valid branches, NULL = all
  delivery_mode   TEXT NOT NULL DEFAULT 'visit'
                  CHECK (delivery_mode IN ('visit','delivery','both')),
  delivery_json   TEXT,                   -- partners, areas, prep, free threshold
  bookable        INTEGER NOT NULL DEFAULT 0,
  accept_required INTEGER NOT NULL DEFAULT 0,
  plus_early_access_minutes INTEGER NOT NULL DEFAULT 0,
  plus_member_only INTEGER NOT NULL DEFAULT 0,
  price_proof_attested_at TEXT,
  price_proof_verified_at TEXT,
  price_proof_source TEXT,               -- menu / price list / till / website…
  price_proof_evidence_url TEXT,
  price_proof_note TEXT,
  price_proof_by TEXT,                   -- signer name attesting normal price
  starts_at       TEXT,
  expires_at      TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  deleted_at      TEXT
);
CREATE INDEX idx_deals_vendor ON deals(vendor_id, status);
CREATE INDEX idx_deals_live ON deals(status, expires_at);
CREATE INDEX idx_deals_live_price ON deals(status, deal_price_paisa);
CREATE INDEX idx_deals_live_discount ON deals(status, normal_price_paisa, deal_price_paisa);

CREATE TABLE deal_slots (
  id          TEXT PRIMARY KEY,
  deal_id     TEXT NOT NULL REFERENCES deals(id),
  branch_id   TEXT REFERENCES vendor_branches(id),
  slot_date   TEXT NOT NULL,              -- YYYY-MM-DD
  starts_at   TEXT NOT NULL,              -- HH:MM local
  ends_at     TEXT,
  capacity    INTEGER NOT NULL,
  booked      INTEGER NOT NULL DEFAULT 0,
  is_peak     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  UNIQUE (deal_id, branch_id, slot_date, starts_at)
);
CREATE INDEX idx_slots_deal ON deal_slots(deal_id, slot_date);
CREATE INDEX idx_slots_date_time ON deal_slots(slot_date, starts_at);

-- --------------------------------------------------------------- claims
CREATE TABLE claims (
  id            TEXT PRIMARY KEY,
  deal_id       TEXT NOT NULL REFERENCES deals(id),
  vendor_id     TEXT NOT NULL REFERENCES vendors(id),
  user_id       TEXT NOT NULL REFERENCES users(id),
  branch_id     TEXT REFERENCES vendor_branches(id),
  slot_id       TEXT REFERENCES deal_slots(id),
  party_size    INTEGER NOT NULL DEFAULT 1,
  status        TEXT NOT NULL DEFAULT 'issued'
                CHECK (status IN ('pending_acceptance','issued','redeemed',
                                  'expired','cancelled','no_show','disputed')),
  claim_code    TEXT NOT NULL UNIQUE,     -- shown to customer, redeemed by vendor
  payment_mode  TEXT NOT NULL,
  amount_paid_paisa INTEGER NOT NULL DEFAULT 0,
  commission_paisa  INTEGER NOT NULL DEFAULT 0,
  vendor_payable_paisa INTEGER NOT NULL DEFAULT 0,
  balance_due_paisa INTEGER NOT NULL DEFAULT 0,
  payout_status TEXT NOT NULL DEFAULT 'none'
                CHECK (payout_status IN ('none','held','released','paid_out',
                                         'refund_due','refunded','forfeited')),
  accepted_at   TEXT,
  declined_at   TEXT,
  redeemed_at   TEXT,
  redeemed_by_staff_id TEXT REFERENCES vendor_staff(id),
  cancelled_at  TEXT,
  expires_at    TEXT,
  fee_status    TEXT NOT NULL DEFAULT 'none', -- none | awaiting_payment | pending_verification | paid | rejected | refund_due | refunded
  booking_fee_paisa INTEGER NOT NULL DEFAULT 0,
  fee_rate_bps  INTEGER,
  fee_paid_at   TEXT,
  receipt_number TEXT,
  fee_hold_expires_at TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX idx_claims_user ON claims(user_id, status);
CREATE INDEX idx_claims_vendor ON claims(vendor_id, created_at);
CREATE INDEX IF NOT EXISTS idx_claims_vendor_deal_status
  ON claims(vendor_id, deal_id, status, created_at);
-- One active claim per deal per customer (anti-misuse).
CREATE UNIQUE INDEX idx_claims_one_active
  ON claims(deal_id, user_id)
  WHERE status IN ('pending_acceptance','issued');

CREATE TABLE claim_messages (
  id          TEXT PRIMARY KEY,
  claim_id    TEXT NOT NULL REFERENCES claims(id),
  sender_kind TEXT NOT NULL CHECK (sender_kind IN ('customer','vendor','nexus')),
  sender_id   TEXT,
  body        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_claim_messages ON claim_messages(claim_id, created_at);

-- ------------------------------------------------------------- payments
CREATE TABLE payments (
  id            TEXT PRIMARY KEY,
  user_id       TEXT REFERENCES users(id),
  claim_id      TEXT REFERENCES claims(id),
  subscription_id TEXT,
  provider      TEXT NOT NULL
                CHECK (provider IN ('esewa','khalti','fonepay','bank','cash_at_venue')),
  amount_paisa  INTEGER NOT NULL,
  transaction_ref TEXT,                   -- customer-submitted txn ID / provider ref
  status        TEXT NOT NULL DEFAULT 'pending_verification'
                CHECK (status IN ('pending_verification','verified','rejected',
                                  'refunded','failed')),
  verified_by   TEXT,
  verified_at   TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX idx_payments_status ON payments(status, created_at);

CREATE TABLE payout_ledger (
  id            TEXT PRIMARY KEY,
  vendor_id     TEXT NOT NULL REFERENCES vendors(id),
  claim_id      TEXT REFERENCES claims(id),
  entry_kind    TEXT NOT NULL
                CHECK (entry_kind IN ('held','released','paid_out',
                                      'refund_due','refunded','forfeited','adjustment')),
  amount_paisa  INTEGER NOT NULL,
  method        TEXT,
  reference     TEXT,
  note          TEXT,
  created_by    TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX idx_payout_vendor ON payout_ledger(vendor_id, created_at);

CREATE TABLE plus_subscriptions (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id),
  plan          TEXT NOT NULL CHECK (plan IN ('monthly','yearly','trial')),
  price_paisa   INTEGER NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending_payment'
                CHECK (status IN ('pending_payment','active','expired','cancelled')),
  promo_code_id TEXT,
  starts_at     TEXT,
  expires_at    TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX idx_plus_user ON plus_subscriptions(user_id, status);

CREATE TABLE plus_promo_codes (
  id            TEXT PRIMARY KEY,
  code          TEXT NOT NULL UNIQUE,
  trial_days    INTEGER,
  percent_off   INTEGER,
  max_redemptions INTEGER,
  redeemed_count INTEGER NOT NULL DEFAULT 0,
  expires_at    TEXT,
  created_at    TEXT NOT NULL
);

-- --------------------------------------------------------- notifications
CREATE TABLE notifications (
  id            TEXT PRIMARY KEY,
  recipient_kind TEXT NOT NULL CHECK (recipient_kind IN ('customer','vendor','nexus')),
  recipient_id  TEXT NOT NULL,
  kind          TEXT NOT NULL,            -- claim_new, claim_accepted, payout, ...
  title         TEXT NOT NULL,
  body          TEXT,
  entity_kind   TEXT,
  entity_id     TEXT,
  read_at       TEXT,
  dismissed_at  TEXT,                    -- archived/dismissed alert (recoverable)
  archived_at   TEXT,                    -- seen 24h / info 72h / important 7d (023)
  archive_reason TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX idx_notifications_recipient
  ON notifications(recipient_kind, recipient_id, created_at);
CREATE INDEX idx_notifications_visible
  ON notifications(recipient_kind, recipient_id, dismissed_at, created_at);
CREATE INDEX idx_notifications_archive
  ON notifications(recipient_kind, recipient_id, archived_at, read_at, created_at);

CREATE TABLE activity_events (
  id          TEXT PRIMARY KEY,
  actor_kind  TEXT NOT NULL,              -- customer/vendor/nexus/system
  actor_id    TEXT,
  event_kind  TEXT NOT NULL,              -- vendor_joined, deal_published, claim, redeem...
  entity_kind TEXT,
  entity_id   TEXT,
  summary     TEXT,
  created_at  TEXT NOT NULL,
  priority    TEXT NOT NULL DEFAULT 'routine', -- critical/important/routine/noise
  category    TEXT NOT NULL DEFAULT 'system',  -- exceptions/money/vendors/bookings/security/customers/system
  vendor_id   TEXT,                       -- company attribution for filter/group
  expires_at  TEXT,                       -- auto-archive time (NULL = critical, never)
  archived_at TEXT,
  archived_by TEXT                        -- nexus user id or 'auto'
);
CREATE INDEX idx_activity_created ON activity_events(created_at);
CREATE INDEX idx_activity_live ON activity_events(archived_at, priority, created_at);
CREATE INDEX idx_activity_vendor ON activity_events(vendor_id, archived_at, created_at);
CREATE INDEX idx_activity_kind ON activity_events(event_kind, created_at);

-- ------------------------------------------------------------ contracts
CREATE TABLE contracts (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,              -- vendor_agreement, deal_terms, refund_token,
                                          -- commission_payout, privacy_data,
                                          -- price_proof, honour_claims
  version     TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,              -- draft pending Nepal lawyer review
  created_at  TEXT NOT NULL,
  UNIQUE (kind, version)
);

CREATE TABLE contract_acceptances (
  id            TEXT PRIMARY KEY,
  vendor_id     TEXT NOT NULL REFERENCES vendors(id),
  contract_id   TEXT NOT NULL REFERENCES contracts(id),
  signer_name   TEXT NOT NULL,
  content_hash  TEXT NOT NULL,            -- SHA-256 of accepted text
  device_info   TEXT,
  session_ref   TEXT,
  accepted_at   TEXT NOT NULL,
  acknowledged_at TEXT,               -- Nexus checked + parked partner (022)
  acknowledged_by TEXT,
  acknowledgement_note TEXT,
  UNIQUE (vendor_id, contract_id)
);
CREATE INDEX idx_acceptances_vendor ON contract_acceptances(vendor_id);

-- ------------------------------------------------------ reviews/support
CREATE TABLE reviews (
  id          TEXT PRIMARY KEY,
  claim_id    TEXT REFERENCES claims(id),
  deal_id     TEXT NOT NULL REFERENCES deals(id),
  vendor_id   TEXT NOT NULL REFERENCES vendors(id),
  user_id     TEXT NOT NULL REFERENCES users(id),
  rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body        TEXT,
  vendor_reply TEXT,
  status      TEXT NOT NULL DEFAULT 'published'
              CHECK (status IN ('published','hidden','reported')),
  reported_at TEXT, report_reason TEXT,
  assigned_to TEXT REFERENCES nexus_users(id),
  moderated_by TEXT REFERENCES nexus_users(id),
  moderation_reason TEXT, moderated_at TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_reviews_vendor ON reviews(vendor_id, status);

CREATE TABLE support_tickets (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id),
  vendor_id   TEXT REFERENCES vendors(id),
  claim_id    TEXT REFERENCES claims(id),
  source      TEXT NOT NULL DEFAULT 'in_app'
              CHECK (source IN ('in_app','chatbot','email','whatsapp')),
  subject     TEXT NOT NULL,
  body        TEXT,
  transcript  TEXT,                       -- chatbot escalation transcript
  status      TEXT NOT NULL DEFAULT 'open'
              CHECK (status IN ('open','in_progress','resolved','closed')),
  category TEXT NOT NULL DEFAULT 'general',
  priority TEXT NOT NULL DEFAULT 'normal',
  assigned_to TEXT REFERENCES nexus_users(id),
  due_at TEXT, first_response_at TEXT, resolved_at TEXT, closed_at TEXT, resolution TEXT,
  contact_name TEXT, contact_phone TEXT, contact_email TEXT,
  spam_score INTEGER NOT NULL DEFAULT 0, spam_flags_json TEXT,
  deleted_at TEXT, deleted_by TEXT, delete_reason TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE TABLE support_ticket_messages (
  id TEXT PRIMARY KEY, ticket_id TEXT NOT NULL REFERENCES support_tickets(id),
  author_kind TEXT NOT NULL CHECK (author_kind IN ('nexus','customer','vendor','system')),
  author_id TEXT, visibility TEXT NOT NULL DEFAULT 'public'
    CHECK (visibility IN ('public','internal')),
  body TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX idx_support_queue ON support_tickets(status, priority, assigned_to, due_at, created_at);
CREATE INDEX idx_support_category ON support_tickets(category, status, created_at);
CREATE INDEX idx_support_section ON support_tickets(category, user_id, vendor_id, status, created_at);
CREATE INDEX idx_support_messages_ticket ON support_ticket_messages(ticket_id, created_at);
CREATE INDEX idx_support_deleted_queue ON support_tickets(deleted_at, status, created_at);
CREATE INDEX idx_support_contact_recent ON support_tickets(contact_phone, source, created_at);

CREATE TABLE guarantee_cases (
  id          TEXT PRIMARY KEY,
  claim_id    TEXT NOT NULL REFERENCES claims(id),
  user_id     TEXT NOT NULL REFERENCES users(id),
  reason      TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open'
              CHECK (status IN ('open','refund','rebook','points_credit','rejected')),
  resolved_by TEXT,
  priority TEXT NOT NULL DEFAULT 'high',
  assigned_to TEXT REFERENCES nexus_users(id), due_at TEXT,
  resolution_note TEXT, vendor_response TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX idx_guarantee_queue ON guarantee_cases(status, priority, assigned_to, due_at, created_at);

-- ---------------------------------------------------- nexus / api / audit
CREATE TABLE nexus_roles (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  permissions_json TEXT NOT NULL DEFAULT '[]',
  is_system INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE nexus_users (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'support_admin'
                CHECK (role IN ('nexus_super_admin','platform_admin',
                                'vendor_manager','finance_admin','support_admin')),
  role_id       TEXT REFERENCES nexus_roles(id), -- custom role; NULL = built-in preset in role
  status        TEXT NOT NULL DEFAULT 'active'
                CHECK (status IN ('active','disabled')),
  must_change_password INTEGER NOT NULL DEFAULT 0,
  password_changed_at TEXT,
  totp_secret_encrypted TEXT,         -- AES-GCM, never plain (022)
  totp_pending_secret_encrypted TEXT,
  totp_enabled_at TEXT,
  totp_last_used_step INTEGER,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE audit_log (
  id            TEXT PRIMARY KEY,
  actor_kind    TEXT NOT NULL,            -- nexus/vendor/system
  actor_id      TEXT NOT NULL,
  action        TEXT NOT NULL,            -- takeover_start, deal_edit, payout_marked...
  entity_kind   TEXT,
  entity_id     TEXT,
  vendor_id     TEXT REFERENCES vendors(id), -- set for takeover/vendor-visible rows
  reason        TEXT,
  details_json  TEXT,
  vendor_visible INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL
);
CREATE INDEX idx_audit_vendor ON audit_log(vendor_id, created_at);
CREATE INDEX idx_audit_actor ON audit_log(actor_kind, actor_id, created_at);

CREATE TABLE api_keys (
  id            TEXT PRIMARY KEY,
  vendor_id     TEXT NOT NULL REFERENCES vendors(id),
  name          TEXT NOT NULL,
  key_prefix    TEXT NOT NULL,            -- display only, e.g. sg_live_ab12
  key_hash      TEXT NOT NULL,            -- full key shown once, never stored plain
  scopes_json   TEXT,
  rate_limit_per_minute INTEGER NOT NULL DEFAULT 60,
  last_used_at  TEXT,
  revoked_at    TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX idx_api_keys_vendor ON api_keys(vendor_id);

CREATE TABLE api_request_logs (
  id            TEXT PRIMARY KEY,
  api_key_id    TEXT REFERENCES api_keys(id),
  method        TEXT NOT NULL,
  path          TEXT NOT NULL,
  status_code   INTEGER,
  latency_ms    INTEGER,
  error         TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX idx_api_logs_created ON api_request_logs(created_at);

CREATE TABLE webhooks (
  id            TEXT PRIMARY KEY,
  vendor_id     TEXT NOT NULL REFERENCES vendors(id),
  url           TEXT NOT NULL,
  events_json   TEXT NOT NULL,
  secret_hash   TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'active'
                CHECK (status IN ('active','disabled','failing')),
  created_at    TEXT NOT NULL
);

CREATE TABLE site_settings (
  key         TEXT PRIMARY KEY,           -- coming_soon, plus_prices, commission_defaults...
  value_json  TEXT NOT NULL,
  updated_by  TEXT,
  updated_at  TEXT NOT NULL
);

-- ------------------------------------------------- rewards (migration 001)
CREATE TABLE points_ledger (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  delta       INTEGER NOT NULL,
  reason      TEXT NOT NULL,              -- scratch_win, referral...
  entity_kind TEXT,
  entity_id   TEXT,
  balance_after INTEGER,                 -- running balance after this entry (020)
  note        TEXT,
  actor_kind  TEXT,                      -- customer/vendor/nexus/system
  actor_id    TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_points_user ON points_ledger(user_id, created_at);
CREATE INDEX idx_points_reason_date ON points_ledger(reason, created_at);

CREATE TABLE scratch_plays (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  play_date   TEXT NOT NULL,              -- YYYY-MM-DD Asia/Kathmandu
  prize_kind  TEXT NOT NULL CHECK (prize_kind IN ('points','draw_entry','none')),
  points_awarded INTEGER NOT NULL DEFAULT 0,
  draw_entries_awarded INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  UNIQUE (user_id, play_date)              -- one free scratch per day
);

CREATE TABLE lucky_draws (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  prize_description TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open'
              CHECK (status IN ('open','closed','drawn')),
  starts_at   TEXT,
  ends_at     TEXT,
  winner_entry_id TEXT,
  winner_user_id  TEXT REFERENCES users(id),
  drawn_at    TEXT,
  drawn_by    TEXT,
  sponsor_name TEXT, prize_value_paisa INTEGER, terms TEXT,
  max_entries_per_user INTEGER,
  fulfilment_status TEXT NOT NULL DEFAULT 'not_started',
  fulfilment_note TEXT, fulfilled_at TEXT,
  cadence TEXT NOT NULL DEFAULT 'special' CHECK (cadence IN ('weekly','monthly','special')),
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_draws_cadence_status ON lucky_draws(cadence, status, ends_at);
CREATE INDEX idx_draws_status_ends ON lucky_draws(status, ends_at, created_at);
CREATE INDEX idx_scratch_date ON scratch_plays(play_date, prize_kind);

CREATE TABLE draw_entries (
  id          TEXT PRIMARY KEY,
  draw_id     TEXT NOT NULL REFERENCES lucky_draws(id),
  user_id     TEXT NOT NULL REFERENCES users(id),
  source      TEXT NOT NULL CHECK (source IN ('free','scratch','plus','claim')),
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_draw_entries ON draw_entries(draw_id, user_id);
CREATE INDEX idx_draw_entries_user ON draw_entries(user_id, draw_id, created_at);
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
  address_id TEXT, landmark TEXT, ward TEXT, tole TEXT, plus_code TEXT, lat REAL, lng REAL,
  status TEXT NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested','accepted','dispatched','delivered','cancelled')),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_claim_deliveries_status ON claim_deliveries(status, created_at);
-- SaveGara migration 003: saved deals, alerts, community. Bill cashback retired in 019.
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
  assigned_to TEXT REFERENCES nexus_users(id), reviewed_by TEXT REFERENCES nexus_users(id),
  review_reason TEXT, reviewed_at TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_community_queue ON community_deals(status, assigned_to, created_at);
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
  assigned_to TEXT REFERENCES nexus_users(id), resolved_by TEXT REFERENCES nexus_users(id),
  resolution TEXT, resolved_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_deal_reports_queue ON deal_reports(status, assigned_to, created_at);
-- SaveGara migration 004: Nexus CRM + takeover audit sessions.
-- Run ONCE in D1 Studio, Run all in sequence. Safe to re-run.
CREATE TABLE IF NOT EXISTS vendor_crm (
  vendor_id TEXT PRIMARY KEY REFERENCES vendors(id),
  stage TEXT NOT NULL DEFAULT 'lead'
    CHECK (stage IN ('lead','contacted','onboarded','active','at_risk','churned')),
  assignee TEXT, follow_up_at TEXT, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS crm_notes (
  id TEXT PRIMARY KEY, vendor_id TEXT REFERENCES vendors(id), user_id TEXT REFERENCES users(id),
  author TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_crm_notes_vendor ON crm_notes(vendor_id, created_at);
CREATE TABLE IF NOT EXISTS takeover_sessions (
  id TEXT PRIMARY KEY, nexus_user_id TEXT NOT NULL, vendor_id TEXT NOT NULL REFERENCES vendors(id),
  session_id TEXT, reason TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_takeover_vendor ON takeover_sessions(vendor_id, started_at);
-- SaveGara migration 005: one-time password reset tokens.
-- Run ONCE on live D1 savegara-db: Studio -> paste -> Run dropdown ->
-- "Run all in sequence". Safe to re-run (IF NOT EXISTS everywhere).
-- Two channels share this table: self-service emailed reset links via
-- Resend (reason='self_service_email', created_by_nexus_id NULL; see
-- docs/EMAIL_PASSWORD_RESET.md) and the Nexus fallback, where a Super
-- Admin verifies identity out of band and issues an SGPR token shown
-- once in Nexus. Only SHA-256 hashes are stored; tokens expire in
-- 30 minutes and are single-use.
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY,
  account_kind TEXT NOT NULL CHECK (account_kind IN ('customer','vendor','nexus')),
  account_id TEXT NOT NULL,              -- users.id / vendor_staff.id / nexus_users.id
  vendor_id TEXT REFERENCES vendors(id), -- set for vendor staff (audit/notify)
  token_hash TEXT NOT NULL UNIQUE,       -- SHA-256 of normalised token, never plain
  created_by_nexus_id TEXT REFERENCES nexus_users(id),
  reason TEXT,                           -- identity-verification note from Nexus
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  invalidated_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_password_reset_account
  ON password_reset_tokens(account_kind, account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_password_reset_expiry
  ON password_reset_tokens(expires_at);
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

-- Customer saved addresses: GPS pin + ward/tole/landmark + Plus Code (009).
CREATE TABLE IF NOT EXISTS customer_addresses (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  label TEXT NOT NULL DEFAULT 'Home', recipient TEXT, mobile TEXT,
  municipality TEXT, ward TEXT, tole TEXT, area TEXT,
  city TEXT NOT NULL DEFAULT 'Kathmandu Valley',
  landmark TEXT, directions_note TEXT, address TEXT,
  lat REAL, lng REAL, plus_code TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_customer_addresses_user ON customer_addresses(user_id, is_default);

-- Migration 011: dynamic booking journey (check-in/no-show + timeline).
ALTER TABLE claims ADD COLUMN checked_in_at TEXT;
ALTER TABLE claims ADD COLUMN checked_in_by_staff_id TEXT;
ALTER TABLE claims ADD COLUMN no_show_at TEXT;
CREATE TABLE IF NOT EXISTS booking_events (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id),
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('customer','vendor','nexus','system')),
  actor_id TEXT,
  event TEXT NOT NULL,
  from_stage TEXT,
  to_stage TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_booking_events_claim
  ON booking_events(claim_id, created_at);
CREATE INDEX IF NOT EXISTS idx_claims_vendor_stage
  ON claims(vendor_id, status, checked_in_at, created_at);

-- Migration 017: Nexus vendor invoicing / CRM receivables.
CREATE TABLE IF NOT EXISTS vendor_invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT UNIQUE,
  sequence_year INTEGER,
  sequence_number INTEGER,
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  vendor_number INTEGER,
  vendor_name TEXT NOT NULL,
  vendor_email TEXT,
  vendor_address TEXT,
  vendor_pan TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','issued','partially_paid','paid','void')),
  currency TEXT NOT NULL DEFAULT 'NPR',
  issue_date TEXT NOT NULL,
  supply_date TEXT,
  due_date TEXT NOT NULL,
  payment_terms_days INTEGER NOT NULL DEFAULT 30,
  reference TEXT,
  customer_reference TEXT,
  notes TEXT,
  payment_instructions TEXT,
  seller_profile_json TEXT NOT NULL DEFAULT '{}',
  subtotal_paisa INTEGER NOT NULL DEFAULT 0,
  discount_paisa INTEGER NOT NULL DEFAULT 0,
  taxable_paisa INTEGER NOT NULL DEFAULT 0,
  vat_paisa INTEGER NOT NULL DEFAULT 0,
  total_paisa INTEGER NOT NULL DEFAULT 0,
  paid_paisa INTEGER NOT NULL DEFAULT 0,
  credited_paisa INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT,
  email_provider_id TEXT,
  voided_at TEXT,
  void_reason TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(sequence_year, sequence_number)
);
CREATE INDEX IF NOT EXISTS idx_vendor_invoices_vendor ON vendor_invoices(vendor_id, issue_date DESC);
CREATE INDEX IF NOT EXISTS idx_vendor_invoices_status_due ON vendor_invoices(status, due_date);
CREATE TABLE IF NOT EXISTS vendor_invoice_lines (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES vendor_invoices(id),
  position INTEGER NOT NULL,
  description TEXT NOT NULL,
  category TEXT,
  quantity REAL NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT 'service',
  unit_price_paisa INTEGER NOT NULL,
  discount_paisa INTEGER NOT NULL DEFAULT 0,
  vat_rate_bps INTEGER NOT NULL DEFAULT 1300,
  taxable_paisa INTEGER NOT NULL,
  vat_paisa INTEGER NOT NULL,
  total_paisa INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vendor_invoice_lines_invoice ON vendor_invoice_lines(invoice_id, position);
CREATE TABLE IF NOT EXISTS vendor_invoice_payments (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES vendor_invoices(id),
  amount_paisa INTEGER NOT NULL CHECK(amount_paisa > 0),
  method TEXT NOT NULL,
  reference TEXT,
  received_at TEXT NOT NULL,
  note TEXT,
  recorded_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vendor_invoice_payments_invoice ON vendor_invoice_payments(invoice_id, received_at);
CREATE TABLE IF NOT EXISTS vendor_credit_notes (
  id TEXT PRIMARY KEY,
  credit_note_number TEXT NOT NULL UNIQUE,
  sequence_year INTEGER NOT NULL,
  sequence_number INTEGER NOT NULL,
  invoice_id TEXT NOT NULL REFERENCES vendor_invoices(id),
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  issue_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  taxable_paisa INTEGER NOT NULL,
  vat_paisa INTEGER NOT NULL,
  total_paisa INTEGER NOT NULL CHECK(total_paisa > 0),
  sent_at TEXT,
  email_provider_id TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(sequence_year, sequence_number)
);
CREATE INDEX IF NOT EXISTS idx_vendor_credit_notes_invoice ON vendor_credit_notes(invoice_id, issue_date);


-- Migration 018: admin scale indexes (company/rewards config in site_settings).
CREATE INDEX IF NOT EXISTS idx_reviews_moderation ON reviews(status, assigned_to, reported_at, created_at);
CREATE INDEX IF NOT EXISTS idx_users_admin_list ON users(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_points ON users(points_balance DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_claims_user_status_created ON claims(user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_claims_insights ON claims(created_at, status, vendor_id, deal_id);
CREATE INDEX IF NOT EXISTS idx_plus_user_status_expiry ON plus_subscriptions(user_id, status, expires_at);


-- Migration 022: Nexus 2FA recovery/login challenges + admin scale indexes.
CREATE TABLE IF NOT EXISTS nexus_recovery_codes (
  id TEXT PRIMARY KEY,
  nexus_user_id TEXT NOT NULL REFERENCES nexus_users(id),
  code_hash TEXT NOT NULL UNIQUE,
  used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS nexus_login_challenges (
  id TEXT PRIMARY KEY,
  nexus_user_id TEXT NOT NULL REFERENCES nexus_users(id),
  token_hash TEXT NOT NULL UNIQUE,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contract_ack_queue
  ON contract_acceptances(acknowledged_at, accepted_at);
CREATE INDEX IF NOT EXISTS idx_sessions_nexus_active
  ON sessions(nexus_user_id, revoked_at, expires_at, last_seen_at);
CREATE INDEX IF NOT EXISTS idx_nexus_recovery_user
  ON nexus_recovery_codes(nexus_user_id, used_at);
CREATE INDEX IF NOT EXISTS idx_nexus_login_challenge_user
  ON nexus_login_challenges(nexus_user_id, consumed_at, expires_at);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_action_created ON audit_log(action, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_entity_created ON audit_log(entity_kind, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor_created ON audit_log(actor_kind, actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_claims_payout_status ON claims(payout_status, redeemed_at, created_at);
CREATE INDEX IF NOT EXISTS idx_payout_ledger_created ON payout_ledger(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payout_ledger_kind_created ON payout_ledger(entry_kind, created_at DESC);
-- SaveGara migration 024: comprehensive audit overhaul.
-- Login throttling + scale indexes. No business-data changes.
CREATE TABLE IF NOT EXISTS auth_attempts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  identifier_hash TEXT NOT NULL,
  ip_hash TEXT,
  success INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_attempts_lookup
  ON auth_attempts(kind, identifier_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_auth_attempts_ip
  ON auth_attempts(ip_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_claims_vendor_status_created
  ON claims(vendor_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_claims_payout_status
  ON claims(payout_status, created_at);
CREATE INDEX IF NOT EXISTS idx_deals_status_category_created
  ON deals(status, category_id, created_at);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
  ON notifications(recipient_kind, recipient_id, archived_at, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_created
  ON audit_log(created_at);
CREATE INDEX IF NOT EXISTS idx_vendor_invoices_status_issue
  ON vendor_invoices(status, issue_date);
CREATE INDEX IF NOT EXISTS idx_support_status_created
  ON support_tickets(status, created_at);

-- Email verification links (025): one-time, 24h, SHA-256 hash only.
CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id TEXT PRIMARY KEY,
  account_kind TEXT NOT NULL CHECK (account_kind IN ('customer','vendor')),
  account_id TEXT NOT NULL,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  invalidated_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_verification_account
  ON email_verification_tokens(account_kind, account_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_canonical
  ON users(email_canonical) WHERE email_canonical IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_vendors_email_canonical
  ON vendors(email_canonical) WHERE email_canonical IS NOT NULL;

-- Booking fee (026): customer pays SaveGara only the locked fee.
-- Existing claims stay fee_status 'none' and keep the old redeem path.
-- Commission split (027): agreed_discount_bps is the vendor's agreed
-- customer discount. SaveGara commission is a slice of that discount.
CREATE TABLE IF NOT EXISTS vendor_fee_agreements (
  id TEXT PRIMARY KEY,
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  commission_rate_bps INTEGER NOT NULL,
  agreed_discount_bps INTEGER,
  signer_name TEXT NOT NULL,
  accepted_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vendor_fee_agreements_vendor
  ON vendor_fee_agreements(vendor_id, accepted_at);

CREATE TABLE IF NOT EXISTS booking_receipts (
  id TEXT PRIMARY KEY,
  receipt_number TEXT NOT NULL UNIQUE,
  claim_id TEXT NOT NULL REFERENCES claims(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  amount_paisa INTEGER NOT NULL,
  vat_paisa INTEGER NOT NULL DEFAULT 0,
  provider TEXT,
  transaction_ref TEXT,
  title TEXT NOT NULL,
  issued_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_booking_receipts_claim ON booking_receipts(claim_id);
CREATE INDEX IF NOT EXISTS idx_booking_receipts_user ON booking_receipts(user_id, issued_at);
CREATE INDEX IF NOT EXISTS idx_claims_fee_status ON claims(fee_status, created_at);
