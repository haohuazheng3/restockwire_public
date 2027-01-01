-- ZIP and radius live in private RestockWire rows. Stripe, the public URL
-- and the stock archive never receive a member's postal code.
SET LOCAL lock_timeout = '3s';
ALTER TABLE pokemon_setup_drafts ADD COLUMN nearby jsonb;
ALTER TABLE pokemon_checkouts ADD COLUMN nearby jsonb;
ALTER TABLE pokemon_preferences ADD COLUMN nearby jsonb;
ALTER TABLE pokemon_deliveries ADD COLUMN warehouse_id text,
  ADD CONSTRAINT pokemon_warehouse_delivery CHECK (warehouse_id IS NULL OR
    (warehouse_id ~ '^[1-9][0-9]{0,5}$' AND listing='costco-2007495' AND event_id IS NULL AND price_from IS NULL));
CREATE INDEX pokemon_local_deliveries ON pokemon_deliveries(user_id, warehouse_id, appeared DESC)
  WHERE warehouse_id IS NOT NULL;

-- A witnessed Costco queue has no advertised drop time. Record the time it
-- was seen and allow a maximum one-minute dispatch window with no extensions.
ALTER TABLE pokemon_retail_events DROP CONSTRAINT pokemon_retail_events_source_check,
  ADD CONSTRAINT pokemon_retail_events_source_check CHECK (
    source IN ('calendar','catalog','amazon') OR
    (source='costco' AND kind='queue' AND listing ~ '^costco-[0-9]+$' AND price IS NULL
      AND starts_at IS NOT NULL AND starts_at = checked_at AND ends_at IS NULL
      AND valid_until <= checked_at + interval '1 minute')
  );
