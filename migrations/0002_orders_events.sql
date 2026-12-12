-- 0002 — buyer identity columns and funnel-event storage (the selling
-- contract). Orders keep the provider's own ids so the billing portal,
-- cancellations and refunds can find the purchase without a sign-in (a guest
-- buyer's device cookie names the order; the order names its customer).
ALTER TABLE orders ADD COLUMN stripe_customer_id TEXT;
ALTER TABLE orders ADD COLUMN stripe_subscription_id TEXT;
ALTER TABLE orders ADD COLUMN payment_intent TEXT;
ALTER TABLE orders ADD COLUMN updated_at INTEGER;

-- The site's funnel events (price_view, paywall_shown, cta_click from the
-- pages; checkout_started and purchase written by the Worker itself). The
-- table keeps 90 days; the Worker sweeps older rows on each write.
CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT,
  props TEXT,
  occurred_at TEXT NOT NULL,
  sid TEXT
);
CREATE INDEX IF NOT EXISTS idx_shipsite_events_time ON shipsite_events(occurred_at);
