-- A NULL ceiling keeps the original unrestricted watch. Prices are in US cents.
ALTER TABLE pokemon_watches ADD COLUMN max_price_cents integer
  CHECK (max_price_cents BETWEEN 1 AND 999999);

-- Pokémon email is a separate opt-in from Apple pickup and device permissions.
CREATE TABLE pokemon_preferences (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email_enabled boolean NOT NULL DEFAULT false
);

-- Existing deliveries (including writes by the previous worker during rollout)
-- are push only. New opted-in deliveries explicitly start email_attempts at 0.
ALTER TABLE pokemon_deliveries
  ADD COLUMN push_sent_at timestamptz,
  ADD COLUMN email_sent_at timestamptz,
  ADD COLUMN email_attempts integer NOT NULL DEFAULT 3,
  ADD COLUMN email_retry_at timestamptz NOT NULL DEFAULT now();
