-- 0002_events — the site's measurement record (owner-accounts.md: the Worker keeps
-- the browser's POST /api/_site/events rows in the D1 bound as DB, table shipsite_events).
-- id "evt_" + 16 lowercase hex; purchase, refund, checkout_started and
-- checkout_completed are the Worker's own (prefix "evs_") and never accepted here.
CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT,
  props TEXT,
  occurred_at TEXT,
  sid TEXT
);
CREATE INDEX IF NOT EXISTS idx_shipsite_events_at ON shipsite_events(occurred_at);
CREATE INDEX IF NOT EXISTS idx_shipsite_events_name ON shipsite_events(name, occurred_at);
