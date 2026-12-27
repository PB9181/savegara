-- SaveGara migration 018 — central company operations, support assignment/SLA,
-- moderation ownership, customer/insight scale indexes, rewards controls.
-- Run ONCE on live D1 BEFORE deploying matching Worker code:
-- Studio -> paste -> Run dropdown -> "Run all in sequence".
-- Company profile + rewards config live in existing site_settings
-- (keys company_profile / rewards_config); legacy invoice_profile and
-- payment_details are read as fallbacks and merged on first save.

ALTER TABLE support_tickets ADD COLUMN category TEXT NOT NULL DEFAULT 'general';
ALTER TABLE support_tickets ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal';
ALTER TABLE support_tickets ADD COLUMN assigned_to TEXT REFERENCES nexus_users(id);
ALTER TABLE support_tickets ADD COLUMN due_at TEXT;
ALTER TABLE support_tickets ADD COLUMN first_response_at TEXT;
ALTER TABLE support_tickets ADD COLUMN resolved_at TEXT;
ALTER TABLE support_tickets ADD COLUMN closed_at TEXT;
ALTER TABLE support_tickets ADD COLUMN resolution TEXT;
CREATE TABLE IF NOT EXISTS support_ticket_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id),
  author_kind TEXT NOT NULL CHECK (author_kind IN ('nexus','customer','vendor','system')),
  author_id TEXT,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','internal')),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_queue
  ON support_tickets(status, priority, assigned_to, due_at, created_at);
CREATE INDEX IF NOT EXISTS idx_support_category
  ON support_tickets(category, status, created_at);
CREATE INDEX IF NOT EXISTS idx_support_messages_ticket
  ON support_ticket_messages(ticket_id, created_at);

ALTER TABLE guarantee_cases ADD COLUMN priority TEXT NOT NULL DEFAULT 'high';
ALTER TABLE guarantee_cases ADD COLUMN assigned_to TEXT REFERENCES nexus_users(id);
ALTER TABLE guarantee_cases ADD COLUMN due_at TEXT;
ALTER TABLE guarantee_cases ADD COLUMN resolution_note TEXT;
ALTER TABLE guarantee_cases ADD COLUMN vendor_response TEXT;
CREATE INDEX IF NOT EXISTS idx_guarantee_queue
  ON guarantee_cases(status, priority, assigned_to, due_at, created_at);

ALTER TABLE community_deals ADD COLUMN assigned_to TEXT REFERENCES nexus_users(id);
ALTER TABLE community_deals ADD COLUMN reviewed_by TEXT REFERENCES nexus_users(id);
ALTER TABLE community_deals ADD COLUMN review_reason TEXT;
ALTER TABLE community_deals ADD COLUMN reviewed_at TEXT;
CREATE INDEX IF NOT EXISTS idx_community_queue
  ON community_deals(status, assigned_to, created_at);

ALTER TABLE reviews ADD COLUMN reported_at TEXT;
ALTER TABLE reviews ADD COLUMN report_reason TEXT;
ALTER TABLE reviews ADD COLUMN assigned_to TEXT REFERENCES nexus_users(id);
ALTER TABLE reviews ADD COLUMN moderated_by TEXT REFERENCES nexus_users(id);
ALTER TABLE reviews ADD COLUMN moderation_reason TEXT;
ALTER TABLE reviews ADD COLUMN moderated_at TEXT;
CREATE INDEX IF NOT EXISTS idx_reviews_moderation
  ON reviews(status, assigned_to, reported_at, created_at);

ALTER TABLE deal_reports ADD COLUMN assigned_to TEXT REFERENCES nexus_users(id);
ALTER TABLE deal_reports ADD COLUMN resolved_by TEXT REFERENCES nexus_users(id);
ALTER TABLE deal_reports ADD COLUMN resolution TEXT;
ALTER TABLE deal_reports ADD COLUMN resolved_at TEXT;
CREATE INDEX IF NOT EXISTS idx_deal_reports_queue
  ON deal_reports(status, assigned_to, created_at);

ALTER TABLE lucky_draws ADD COLUMN sponsor_name TEXT;
ALTER TABLE lucky_draws ADD COLUMN prize_value_paisa INTEGER;
ALTER TABLE lucky_draws ADD COLUMN terms TEXT;
ALTER TABLE lucky_draws ADD COLUMN max_entries_per_user INTEGER;
ALTER TABLE lucky_draws ADD COLUMN fulfilment_status TEXT NOT NULL DEFAULT 'not_started';
ALTER TABLE lucky_draws ADD COLUMN fulfilment_note TEXT;
ALTER TABLE lucky_draws ADD COLUMN fulfilled_at TEXT;
CREATE INDEX IF NOT EXISTS idx_draws_status_ends ON lucky_draws(status, ends_at, created_at);
CREATE INDEX IF NOT EXISTS idx_draw_entries_user ON draw_entries(user_id, draw_id, created_at);
CREATE INDEX IF NOT EXISTS idx_scratch_date ON scratch_plays(play_date, prize_kind);

CREATE INDEX IF NOT EXISTS idx_users_admin_list
  ON users(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_points ON users(points_balance DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_claims_user_status_created
  ON claims(user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_claims_insights
  ON claims(created_at, status, vendor_id, deal_id);
CREATE INDEX IF NOT EXISTS idx_plus_user_status_expiry
  ON plus_subscriptions(user_id, status, expires_at);
