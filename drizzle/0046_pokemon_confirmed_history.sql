-- Archive confirmed checks at the worker's actual cadence. Publication is a
-- separate, delayed snapshot. Do not replay previous samples or change alerts.
SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION pokemon_log_online() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  direct boolean := NEW.listing LIKE 'costco-%';
  elapsed interval := NEW.checked_at - OLD.checked_at;
  -- Match amazonContinuityMs. Main checks run every minute, sometimes followed
  -- by a five-second verification. Two discovery checks 120s apart are not a pair.
  gap boolean := CASE WHEN NEW.listing LIKE 'amazon-%' THEN elapsed >= interval '90 seconds'
                      ELSE elapsed > interval '45 seconds' END;
  cents integer;
BEGIN
  IF elapsed < interval '0 seconds' OR NEW.checked_at > clock_timestamp() + interval '30 seconds' THEN
    RETURN NULL;
  END IF;
  -- On transport failure interruptBatch clears candidate without moving checked_at.
  IF NEW.candidate = 'unknown' AND NEW.streak = 0 THEN
    UPDATE public.pokemon_online_returns SET outcome='interrupted'
      WHERE listing=NEW.listing AND outcome='watching';
    RETURN NULL;
  END IF;
  IF elapsed = interval '0 seconds' THEN RETURN NULL; END IF;
  IF NOT direct AND elapsed < interval '1 second' THEN gap := true; END IF;

  IF OLD.state='available' THEN
    IF NOT gap AND direct AND OLD.candidate='available' AND NEW.candidate='unavailable'
       AND NEW.state='unavailable' AND NEW.streak=2 THEN
      -- Costco's worker verifies the transition before writing a single row.
      UPDATE public.pokemon_online_returns
        SET last_positive=OLD.checked_at, first_negative=NEW.checked_at, outcome='out'
        WHERE listing=NEW.listing AND outcome='watching';
    ELSIF NOT gap AND NOT direct AND OLD.candidate='available' AND NEW.candidate='unavailable'
       AND NEW.state='available' AND NEW.streak=1 THEN
      UPDATE public.pokemon_online_returns SET last_positive=OLD.checked_at, first_negative=NEW.checked_at
        WHERE listing=NEW.listing AND outcome='watching';
    ELSIF NOT gap AND NOT direct AND OLD.candidate='unavailable' AND NEW.candidate='unavailable'
       AND NEW.state='unavailable' AND NEW.streak=2 THEN
      UPDATE public.pokemon_online_returns
        SET outcome=CASE WHEN first_negative=OLD.checked_at THEN 'out' ELSE 'interrupted' END
        WHERE listing=NEW.listing AND outcome='watching';
    ELSIF gap OR OLD.candidate<>'available' OR NEW.candidate<>'available' THEN
      -- A missing offer, seller switch or one-off reversal is not a sellout.
      UPDATE public.pokemon_online_returns SET outcome='interrupted'
        WHERE listing=NEW.listing AND outcome='watching';
    END IF;
  END IF;

  IF NOT gap AND NEW.state='available' AND NEW.candidate='available' AND NEW.streak=2
     AND OLD.state IN ('unavailable','store','invitation','marketplace','no_offer','preorder','drawing')
     AND NEW.last_restock=NEW.checked_at THEN
    IF direct THEN
      IF OLD.state<>'unavailable' THEN RETURN NULL; END IF;
    ELSE
      cents := NEW.price;
      IF cents IS NULL OR cents NOT BETWEEN 1 AND 999999 OR OLD.price IS DISTINCT FROM cents
         OR OLD.candidate<>'available' OR OLD.streak<1 THEN RETURN NULL; END IF;
    END IF;
    UPDATE public.pokemon_online_returns SET outcome='interrupted'
      WHERE listing=NEW.listing AND outcome='watching';
    INSERT INTO public.pokemon_online_returns(listing,confirmed_at,price_cents,outcome)
      VALUES (NEW.listing,NEW.checked_at,cents,'watching') ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Pokémon online history skipped (%)',SQLSTATE;
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER pokemon_online_observed AFTER UPDATE OF checked_at,candidate ON pokemon_stock
  FOR EACH ROW WHEN (NEW.listing ~ '^(amazon|target|walmart|gamestop|costco)-[A-Z0-9]+$'
    AND (NEW.checked_at>OLD.checked_at OR NEW.candidate IS DISTINCT FROM OLD.candidate))
  EXECUTE FUNCTION pokemon_log_online();

CREATE OR REPLACE FUNCTION pokemon_log_offer_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cents integer;
  prior public.pokemon_offer_changes%ROWTYPE;
BEGIN
  IF NEW.checked_at>clock_timestamp()+interval '30 seconds'
     OR (TG_OP='UPDATE' AND NEW.checked_at<=OLD.checked_at) THEN RETURN NULL; END IF;
  IF NEW.state='available' AND NEW.listing NOT LIKE 'costco-%' THEN
    cents := NEW.price;
    IF cents IS NULL OR cents NOT BETWEEN 1 AND 999999 THEN RETURN NULL; END IF;
  END IF;
  SELECT * INTO prior FROM public.pokemon_offer_changes
    WHERE listing=NEW.listing ORDER BY checked_at DESC LIMIT 1;
  IF prior.checked_at IS NULL OR (NEW.checked_at>prior.checked_at AND
    (prior.state IS DISTINCT FROM NEW.state OR prior.price_cents IS DISTINCT FROM cents)) THEN
    INSERT INTO public.pokemon_offer_changes(listing,checked_at,state,price_cents)
      VALUES(NEW.listing,NEW.checked_at,NEW.state,cents) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Pokémon offer history skipped (%)',SQLSTATE;
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER pokemon_offer_observed AFTER INSERT OR UPDATE OF checked_at ON pokemon_stock
  FOR EACH ROW WHEN (NEW.listing ~ '^(amazon|target|walmart|gamestop|costco)-[A-Z0-9]+$'
    AND NEW.state=NEW.candidate AND NEW.streak=2
    AND NEW.state IN ('available','unavailable','store','invitation','marketplace','no_offer','preorder','drawing'))
  EXECUTE FUNCTION pokemon_log_offer_change();
