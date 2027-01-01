-- Opt out by retailer. Existing watches and newly supported retailers stay on by default.
ALTER TABLE pokemon_preferences
  ADD COLUMN excluded_retailers text[] NOT NULL DEFAULT '{}';
