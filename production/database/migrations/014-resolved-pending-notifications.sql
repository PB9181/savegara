-- SaveGara migration 014 — clear stale "Pending Nexus approval" notices.
-- The Pending approval counter counts vendors waiting NOW; the notification
-- was history from signup day and stayed after approval, so the two looked
-- contradictory. Dismiss every vendor_joined notice whose vendor is no
-- longer pending (approved / rejected / suspended / deleted). Notices for
-- vendors still waiting are untouched. Safe to run once; app code also
-- sweeps these automatically from now on.
UPDATE notifications
SET dismissed_at = COALESCE(dismissed_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    read_at = COALESCE(read_at, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
WHERE recipient_kind = 'nexus' AND kind = 'vendor_joined' AND dismissed_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM vendors v WHERE v.id = notifications.entity_id
    AND v.status = 'pending_approval' AND v.deleted_at IS NULL);
