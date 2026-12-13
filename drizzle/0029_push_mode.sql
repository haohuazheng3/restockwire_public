-- 2026-12-13: which push format each device gets (src/lib/push/payload.ts pushModeFor, nextPushMode):
--   0  the site's default: a classic push, which our service worker turns into the banner;
--   1  declarative: an iPhone Home Screen app on Safari 26+ shows the banner itself, the app never has to start;
--   2  declarative, plus a quiet classic companion now and then whose only job is the delivery receipt;
--   9  classic, whatever the default becomes.
-- Rows move between 0 and 2 by themselves (receipts, the app being opened). A row on 0 whose phone has confirmed
-- nothing for a week is sent as 1 without the row changing. 1 and 9 are only ever written by hand.
-- A constant default with NOT NULL is a catalog-only change on Postgres 11+: no table rewrite. Safe to run twice.
ALTER TABLE "push_subscriptions" ADD COLUMN IF NOT EXISTS "push_mode" integer NOT NULL DEFAULT 0;
