-- SaveGara migration 001: Plus rewards (scratch / lucky draw / points).
-- Run ONCE on live D1 savegara-db: Studio -> paste -> Run dropdown ->
-- "Run all in sequence". Safe to re-run (IF NOT EXISTS everywhere).
-- Plus subscriptions/payments/support tables already exist in schema.sql.

CREATE TABLE IF NOT EXISTS points_ledger (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  delta       INTEGER NOT NULL,
  reason      TEXT NOT NULL,              -- scratch_win, referral, cashback...
  entity_kind TEXT,
  entity_id   TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_points_user ON points_ledger(user_id, created_at);

CREATE TABLE IF NOT EXISTS scratch_plays (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  play_date   TEXT NOT NULL,              -- YYYY-MM-DD Asia/Kathmandu
  prize_kind  TEXT NOT NULL CHECK (prize_kind IN ('points','draw_entry','none')),
  points_awarded INTEGER NOT NULL DEFAULT 0,
  draw_entries_awarded INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  UNIQUE (user_id, play_date)              -- one free scratch per day
);

CREATE TABLE IF NOT EXISTS lucky_draws (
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
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS draw_entries (
  id          TEXT PRIMARY KEY,
  draw_id     TEXT NOT NULL REFERENCES lucky_draws(id),
  user_id     TEXT NOT NULL REFERENCES users(id),
  source      TEXT NOT NULL CHECK (source IN ('free','scratch','plus','claim')),
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_draw_entries ON draw_entries(draw_id, user_id);
