-- SaveGara migration 023 — custom Nexus roles/permissions, support desks,
-- notification archive (seen 24h / info 72h / important 7d, recoverable).
-- Run ONCE on live D1 BEFORE deploying matching Worker code:
-- Studio -> paste -> Run dropdown -> "Run all in sequence".
ALTER TABLE notifications ADD COLUMN archived_at TEXT;
ALTER TABLE notifications ADD COLUMN archive_reason TEXT;
CREATE INDEX IF NOT EXISTS idx_notifications_archive
  ON notifications(recipient_kind, recipient_id, archived_at, read_at, created_at);
CREATE TABLE IF NOT EXISTS nexus_roles (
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
ALTER TABLE nexus_users ADD COLUMN role_id TEXT REFERENCES nexus_roles(id);
CREATE INDEX IF NOT EXISTS idx_nexus_users_role_id ON nexus_users(role_id, status);
CREATE INDEX IF NOT EXISTS idx_support_section
  ON support_tickets(category, user_id, vendor_id, status, created_at);
-- Built-in presets (API also seeds these; INSERT OR IGNORE is safe to repeat).
INSERT OR IGNORE INTO nexus_roles (id, slug, name, description, permissions_json, is_system, is_active, created_at, updated_at) VALUES
  ('role_nexus_super_admin','nexus_super_admin','Super Admin','Owner. Everything, including team, roles and break-glass decisions.','["dashboard.view","vendors.view","vendors.manage","vendors.approve","vendors.review","customers.view","customers.manage","plus.verify","rewards.manage","money.view","money.payouts","money.refunds","money.invoices","money.exports","support.view","support.reply","support.resolve","insights.view","settings.company","settings.site_text","settings.categories","settings.team","audit.view","dev.view"]',1,1,datetime('now'),datetime('now')),
  ('role_platform_admin','platform_admin','Platform Admin','Runs the platform day to day; no team/role management.','["dashboard.view","vendors.view","vendors.manage","vendors.approve","vendors.review","customers.view","customers.manage","plus.verify","rewards.manage","money.view","money.payouts","money.refunds","money.invoices","money.exports","support.view","support.reply","support.resolve","insights.view","settings.company","settings.site_text","settings.categories","audit.view","dev.view"]',1,1,datetime('now'),datetime('now')),
  ('role_vendor_manager','vendor_manager','Vendor Manager','Vendors, review, customers and support.','["dashboard.view","vendors.view","vendors.manage","vendors.approve","vendors.review","customers.view","support.view","support.reply","insights.view","settings.categories"]',1,1,datetime('now'),datetime('now')),
  ('role_finance_admin','finance_admin','Finance Admin','Money, invoices, refunds, exports and audit.','["dashboard.view","vendors.view","customers.view","plus.verify","money.view","money.payouts","money.refunds","money.invoices","money.exports","support.view","insights.view","audit.view"]',1,1,datetime('now'),datetime('now')),
  ('role_support_admin','support_admin','Support Admin','Support desks and customer/vendor lookup.','["dashboard.view","vendors.view","customers.view","support.view","support.reply","support.resolve"]',1,1,datetime('now'),datetime('now'));
