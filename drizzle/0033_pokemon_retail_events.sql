-- Event opt-in is independent from restocks, shared devices and email consent.
ALTER TABLE pokemon_preferences ADD COLUMN events_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE pokemon_retail_events (
  id text PRIMARY KEY,
  listing text NOT NULL,
  product text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('drawing','invitation','preorder','release','queue')),
  source text NOT NULL CHECK (source IN ('calendar','catalog','amazon')),
  release_date date,
  starts_at timestamptz,
  ends_at timestamptz,
  price integer CHECK (price BETWEEN 1 AND 999999),
  url text NOT NULL,
  checked_at timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,
  confirmed boolean NOT NULL,
  CHECK (ends_at IS NULL OR starts_at IS NULL OR starts_at < ends_at)
);
CREATE INDEX pokemon_retail_event_listing ON pokemon_retail_events(listing,valid_until);
-- A price crossing is independent of last_restock and public samples.
ALTER TABLE pokemon_stock
  ADD COLUMN stable_price integer,
  ADD COLUMN price_changed_at timestamptz;
ALTER TABLE pokemon_deliveries
  ADD COLUMN price_from integer CHECK (price_from>0),
  ADD COLUMN event_id text REFERENCES pokemon_retail_events(id) ON DELETE CASCADE,
  ADD COLUMN event_phase text CHECK (event_phase IN ('scheduled','open')),
  ADD CONSTRAINT pokemon_event_phase_pair CHECK ((event_id IS NULL) = (event_phase IS NULL));
CREATE UNIQUE INDEX pokemon_one_event_notice ON pokemon_deliveries(user_id,event_id,event_phase)
  WHERE event_id IS NOT NULL;
