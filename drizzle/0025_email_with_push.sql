-- A member can have every restock alert emailed as well as pushed (2026-12-02, owner: the dashboard gets an
-- "Alerts by email" switch). Off by default: with a phone or tablet taking the pushes, email stays the fallback
-- until the member switches the copy on. A constant default makes this a catalog-only change on Postgres 11+
-- (no table rewrite, no long lock).
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_with_push boolean NOT NULL DEFAULT false;
