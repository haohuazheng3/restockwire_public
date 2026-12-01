-- "Still in stock" reminders (owner, 2026-11-22, for both sites: 「每半个小时一次吧」「加，以及之前的优化也同步」): while an
-- alerted pair stays listed, a push every 30 minutes for up to 2 hours, 8 AM to 9 PM at the store
-- (src/lib/stock/reminders.ts, sent by the relay).
-- A table of their own, not more rows in notifications: the alert log keeps one row per rule and restock, so delivery
-- stats, the hourly flood guard and the published alert counts still count restock alerts only.
-- (notification_id, seq) is the claim: a restart or a second sender can never send the same reminder twice.
CREATE TABLE IF NOT EXISTS stock_reminders (
  notification_id bigint NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  user_id text NOT NULL,
  status text NOT NULL DEFAULT 'sending', -- sending | sent | failed
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (notification_id, seq)
);
CREATE INDEX IF NOT EXISTS stock_reminders_at_idx ON stock_reminders (created_at);
