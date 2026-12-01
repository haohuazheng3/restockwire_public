-- quiet_phone_mail.event_id was created as integer (0023), but this site's own events take ids from 5e9 up
-- (migrations 0015/0016), so every queued line for such an event failed with "out of range for type integer"
-- and the merged email for quiet phones was never queued (2026-11-27 ops review). Widening int4 -> int8 rewrites
-- the table, which holds a few dozen rows at most (kept 14 days), so the lock is momentary.
ALTER TABLE "quiet_phone_mail" ALTER COLUMN "event_id" TYPE bigint;
