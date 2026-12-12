-- 0001_init — the site's tables and the pricing seed (backend contract).
-- Sessions: the site's own Google sign-in cookie store.
CREATE TABLE sessions (id TEXT PRIMARY KEY, google_sub TEXT NOT NULL, email TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX idx_sessions_google ON sessions(google_sub);
-- Orders: one row per checkout, written by the payment webhook.
CREATE TABLE orders (id TEXT PRIMARY KEY, stripe_session_id TEXT UNIQUE NOT NULL, buyer_email TEXT NOT NULL, tier TEXT NOT NULL, billing_period TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL);
-- Tier allowances and prices, seeded from the pricing contract.
CREATE TABLE plans_allowances (tier TEXT PRIMARY KEY, metered_units_per_month INTEGER NOT NULL, price_usd REAL NOT NULL);
-- Metered use: one row per account and month (subscriptions) or 'pack' (pack-20).
CREATE TABLE usage_counters (account_email TEXT NOT NULL, period_month TEXT NOT NULL, cloud_tryons_used INTEGER NOT NULL DEFAULT 0, pack_credits_remaining INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (account_email, period_month));
-- Contact form messages, read by the owner's Studio inbox.
CREATE TABLE shipsite_contact_messages (id TEXT PRIMARY KEY, email TEXT NOT NULL, message TEXT NOT NULL, created_at INTEGER NOT NULL);
INSERT INTO plans_allowances (tier, metered_units_per_month, price_usd) VALUES ('free',0,0),('plus',40,9),('plus-annual',40,90),('pro',100,19),('pro-annual',100,200),('pack-20',20,6);
