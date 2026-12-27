-- SaveGara migration 013 — Live activity triage at scale.
-- Run ONCE on live D1 BEFORE deploying matching Worker code.
-- Priority: critical (never auto-archives) / important (30d) /
-- routine (7d) / noise (2d). Archived non-critical deleted after 180d.
ALTER TABLE activity_events ADD COLUMN priority TEXT NOT NULL DEFAULT 'routine';
ALTER TABLE activity_events ADD COLUMN category TEXT NOT NULL DEFAULT 'system';
ALTER TABLE activity_events ADD COLUMN vendor_id TEXT;
ALTER TABLE activity_events ADD COLUMN expires_at TEXT;
ALTER TABLE activity_events ADD COLUMN archived_at TEXT;
ALTER TABLE activity_events ADD COLUMN archived_by TEXT;
UPDATE activity_events SET priority = CASE
  WHEN event_kind IN ('support_escalated','claim_declined','claim_no_show','plus_rejected','nexus_password_reset_break_glass','vendor_suspended','guarantee_opened','refund_queued','payment_rejected') THEN 'critical'
  WHEN event_kind IN ('vendor_joined','deal_published','price_proof_attested','document_uploaded','plus_subscribe_pending','password_reset_token_issued','payout_details_viewed','draw_winner','contract_accepted') THEN 'important'
  WHEN event_kind IN ('scratch_played','draw_entered','password_reset_email_sent','deal_photo_uploaded','profile_details_updated','plus_card_verified') THEN 'noise'
  ELSE 'routine' END;
UPDATE activity_events SET category = CASE
  WHEN priority = 'critical' THEN 'exceptions'
  WHEN event_kind LIKE 'payout%' OR event_kind LIKE 'plus_%' OR event_kind LIKE 'payment%' OR event_kind LIKE 'refund%' THEN 'money'
  WHEN event_kind LIKE 'vendor%' OR event_kind LIKE 'deal%' OR event_kind LIKE 'contract%' OR event_kind LIKE 'document%' OR event_kind LIKE 'price_proof%' OR event_kind LIKE 'profile%' THEN 'vendors'
  WHEN event_kind LIKE 'claim%' OR event_kind LIKE 'redeem%' THEN 'bookings'
  WHEN event_kind LIKE 'password%' THEN 'security'
  WHEN event_kind LIKE 'customer%' OR event_kind LIKE 'scratch%' OR event_kind LIKE 'draw%' THEN 'customers'
  ELSE 'system' END;
UPDATE activity_events SET vendor_id = CASE
  WHEN actor_kind = 'vendor' THEN actor_id
  WHEN entity_kind = 'vendor' THEN entity_id
  WHEN entity_kind = 'deal' THEN (SELECT vendor_id FROM deals WHERE deals.id = activity_events.entity_id)
  WHEN entity_kind = 'claim' THEN (SELECT vendor_id FROM claims WHERE claims.id = activity_events.entity_id)
  ELSE NULL END;
UPDATE activity_events SET expires_at = CASE priority
  WHEN 'critical' THEN NULL
  WHEN 'important' THEN strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+30 days')
  WHEN 'noise' THEN strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+2 days')
  ELSE strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+7 days') END;
CREATE INDEX IF NOT EXISTS idx_activity_live ON activity_events(archived_at, priority, created_at);
CREATE INDEX IF NOT EXISTS idx_activity_vendor ON activity_events(vendor_id, archived_at, created_at);
CREATE INDEX IF NOT EXISTS idx_activity_kind ON activity_events(event_kind, created_at);
