-- "Still listed" reminders now run for the rest of the store's day (owner, 2026-11-25; until then 2 hours). Every 15 s
-- the relay asks for the alerts sent since the store's last 9 PM (src/lib/stock/reminders.ts dueQuery).
-- notifications had no index that leads with created_at, so that question read the whole table each time.
CREATE INDEX IF NOT EXISTS notifications_at_idx ON notifications (created_at);
