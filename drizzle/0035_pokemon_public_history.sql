-- Only observations already published by the Pokémon worker. No accelerated
-- readings, customers, raw supplier data, changes to delivery or extra polling.
SET LOCAL lock_timeout = '3s';
CREATE TABLE pokemon_online_returns (
  listing text NOT NULL,
  confirmed_at timestamptz NOT NULL,
  price_cents integer CHECK (price_cents > 0),
  last_positive timestamptz,
  first_negative timestamptz,
  outcome text NOT NULL CHECK (outcome IN ('watching','interrupted','out','prior')),
  PRIMARY KEY (listing,confirmed_at)
);
CREATE INDEX pokemon_online_returns_date ON pokemon_online_returns (confirmed_at DESC);
CREATE UNIQUE INDEX pokemon_online_returns_live ON pokemon_online_returns(listing) WHERE outcome='watching';

-- One previous public confirmation per listing is all the old table retained.
-- Its current price and last check cannot tell us anything about its duration.
INSERT INTO pokemon_online_returns(listing,confirmed_at,outcome)
SELECT listing,(public_sample->>'last_restock')::timestamptz,'prior'
FROM pokemon_stock
WHERE listing ~ '^(amazon|target|walmart|gamestop)-[A-Z0-9]+$'
  AND public_sample->>'listing'=listing AND public_sample->>'last_restock' IS NOT NULL
  AND (public_sample->>'last_restock')::timestamptz BETWEEN now()-interval '30 days' AND now();

CREATE FUNCTION pokemon_log_online() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  a jsonb := OLD.public_sample;
  b jsonb := NEW.public_sample;
  t timestamptz;
  prev timestamptz;
  direct boolean := NEW.listing LIKE 'costco-%';
  gap boolean;
  cents integer;
BEGIN
  t := (b->>'checked_at')::timestamptz;
  prev := (a->>'checked_at')::timestamptz;
  gap := t-prev > interval '45 seconds';
  IF t IS NULL OR prev IS NULL OR t<=prev OR b->>'listing' IS DISTINCT FROM NEW.listing THEN RETURN NULL; END IF;
  -- A gap, seller switch, invitation, missing offer or one-off reversal
  -- cannot establish when the store sold out.
  IF a->>'state'='available' THEN
    IF gap OR b->>'candidate' IS DISTINCT FROM 'unavailable' THEN
      IF gap OR b->>'candidate' IS DISTINCT FROM 'available' OR a->>'candidate' IS DISTINCT FROM 'available' THEN
        UPDATE public.pokemon_online_returns SET outcome='interrupted'
        WHERE listing=NEW.listing AND outcome='watching';
      END IF;
    ELSIF direct AND b->>'state'='unavailable' THEN
      UPDATE public.pokemon_online_returns SET last_positive=prev, first_negative=t, outcome='out'
      WHERE listing=NEW.listing AND outcome='watching';
    ELSIF a->>'candidate'='available' THEN
      UPDATE public.pokemon_online_returns SET last_positive=prev, first_negative=t
      WHERE listing=NEW.listing AND outcome='watching';
    ELSIF a->>'candidate'='unavailable' AND b->>'state'='unavailable' AND b->>'streak'='2' THEN
      UPDATE public.pokemon_online_returns SET outcome='out'
      WHERE listing=NEW.listing AND outcome='watching' AND first_negative=prev;
    END IF;
  END IF;
  IF b->>'state'='available' AND b->>'candidate'='available' AND b->>'streak'='2'
     AND a->>'state' IN ('unavailable','store','invitation','marketplace','no_offer','preorder','drawing')
     AND (b->>'last_restock')::timestamptz=t AND NOT gap THEN
    -- Costco's worker verifies the return separately and publishes no price.
    IF NOT direct THEN
      cents := (b->>'price')::integer;
      IF cents IS NULL OR cents<=0 OR a->>'price' IS DISTINCT FROM b->>'price'
        OR a->>'candidate' IS DISTINCT FROM 'available' OR t-prev<interval '1 second' THEN RETURN NULL; END IF;
    END IF;
    UPDATE public.pokemon_online_returns SET outcome='interrupted' WHERE listing=NEW.listing AND outcome='watching';
    INSERT INTO public.pokemon_online_returns(listing,confirmed_at,price_cents,outcome)
      VALUES (NEW.listing,t,cents,'watching') ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Pokémon online history skipped (%)',SQLSTATE;
  RETURN NULL;
END $$;
CREATE TRIGGER pokemon_online_observed AFTER UPDATE OF public_sample ON pokemon_stock
  FOR EACH ROW WHEN (NEW.public_sample IS DISTINCT FROM OLD.public_sample
    AND NEW.listing ~ '^(amazon|target|walmart|gamestop|costco)-[A-Z0-9]+$')
  EXECUTE FUNCTION pokemon_log_online();

-- The existing warehouse feed only publishes verified readings for 2007495.
-- Store changes, never every poll. Unknown/pending leaves the last known state
-- alone. Only a transition from a known negative counts as a return.
CREATE TABLE pokemon_warehouse_history (
  warehouse text NOT NULL,
  checked_at timestamptz NOT NULL,
  status text NOT NULL CHECK(status IN ('INSTOCK','LOWSTOCK','NOSTOCK')),
  restocked boolean NOT NULL DEFAULT false,
  PRIMARY KEY(warehouse,checked_at)
);
CREATE INDEX pokemon_warehouse_history_date ON pokemon_warehouse_history(checked_at DESC);
CREATE FUNCTION pokemon_log_warehouse() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  id text := NEW.value->>'warehouse';
  t timestamptz;
  s text := NEW.value->>'status';
  prior public.pokemon_warehouse_history%ROWTYPE;
BEGIN
  t := (NEW.value->>'checkedAt')::timestamptz;
  IF NEW.key IS DISTINCT FROM 'pokemon:costco:warehouse:2007495:'||id OR NEW.value->>'sku' IS DISTINCT FROM '2007495'
    OR t IS NULL OR s IS NULL OR s NOT IN ('INSTOCK','LOWSTOCK','NOSTOCK') THEN RETURN NULL; END IF;
  SELECT * INTO prior FROM public.pokemon_warehouse_history WHERE warehouse=id ORDER BY checked_at DESC LIMIT 1;
  IF prior.status IS DISTINCT FROM s AND (prior.checked_at IS NULL OR prior.checked_at<t) THEN
    INSERT INTO public.pokemon_warehouse_history VALUES
      (id,t,s,coalesce(prior.status='NOSTOCK' AND s IN ('INSTOCK','LOWSTOCK'),false)) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Pokémon warehouse history skipped (%)',SQLSTATE;
  RETURN NULL;
END $$;
CREATE TRIGGER pokemon_local_observed AFTER INSERT OR UPDATE OF value ON poller_state
  FOR EACH ROW WHEN (NEW.key ~ '^pokemon:costco:warehouse:2007495:[1-9][0-9]{0,5}$')
  EXECUTE FUNCTION pokemon_log_warehouse();

INSERT INTO pokemon_warehouse_history(warehouse,checked_at,status)
SELECT value->>'warehouse',(value->>'checkedAt')::timestamptz,value->>'status' FROM poller_state
WHERE key ~ '^pokemon:costco:warehouse:2007495:[1-9][0-9]{0,5}$'
  AND key='pokemon:costco:warehouse:2007495:'||(value->>'warehouse') AND value->>'sku'='2007495'
  AND value->>'status' IN ('INSTOCK','LOWSTOCK','NOSTOCK')
  AND (value->>'checkedAt')::timestamptz BETWEEN now()-interval '30 minutes' AND now()
ON CONFLICT DO NOTHING;

-- Only the existing writer on this site needs these table privileges. Test and
-- preview environments may run with one role and have no production writer.
DO $$
BEGIN
  IF current_database()='restockwire' AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='restockwire_poller') THEN
    GRANT SELECT,INSERT,UPDATE ON pokemon_online_returns TO restockwire_poller;
    GRANT SELECT,INSERT ON pokemon_warehouse_history TO restockwire_poller;
  END IF;
END $$;
