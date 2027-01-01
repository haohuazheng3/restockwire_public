-- Existing subscriptions keep their release opt-in. New checkouts also carry
-- an explicit per-route choice. Public observations never consult this table.
ALTER TABLE pokemon_preferences
  ADD COLUMN IF NOT EXISTS excluded_routes text[] NOT NULL DEFAULT '{}'
    CHECK (excluded_routes <@ ARRAY['shipping','preorder','drawing','queue','invitation']::text[]);
