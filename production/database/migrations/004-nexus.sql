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
