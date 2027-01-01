-- Keep public, verified release facts independently from the short-lived
-- notification queue. No subscriber, request or supplier data enters this table.
SET LOCAL lock_timeout = '3s';
CREATE TABLE pokemon_release_history (
  id text PRIMARY KEY, listing text NOT NULL, kind text NOT NULL, source text NOT NULL,
  starts_at timestamptz, ends_at timestamptz, price integer, url text NOT NULL, release_date date,
  first_seen timestamptz NOT NULL, checked_at timestamptz NOT NULL, valid_until timestamptz NOT NULL,
  withdrawn boolean NOT NULL DEFAULT false
);
CREATE INDEX pokemon_release_history_date ON pokemon_release_history(checked_at DESC);
CREATE FUNCTION pokemon_log_release() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.confirmed THEN
    INSERT INTO public.pokemon_release_history AS h
      (id,listing,kind,source,starts_at,ends_at,price,url,release_date,first_seen,checked_at,valid_until)
    VALUES (NEW.id,NEW.listing,NEW.kind,NEW.source,NEW.starts_at,NEW.ends_at,NEW.price,NEW.url,
      NEW.release_date,NEW.checked_at,NEW.checked_at,NEW.valid_until)
    ON CONFLICT (id) DO UPDATE SET starts_at=excluded.starts_at,ends_at=excluded.ends_at,
      price=excluded.price,url=excluded.url,release_date=excluded.release_date,checked_at=excluded.checked_at,
      valid_until=excluded.valid_until,withdrawn=false WHERE h.checked_at<=excluded.checked_at;
  ELSIF TG_OP='UPDATE' AND OLD.confirmed THEN
    UPDATE public.pokemon_release_history SET valid_until=NEW.valid_until,
      withdrawn=coalesce(NEW.valid_until<NEW.starts_at,false) WHERE id=OLD.id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER pokemon_release_observed AFTER INSERT OR UPDATE ON pokemon_retail_events
  FOR EACH ROW EXECUTE FUNCTION pokemon_log_release();
INSERT INTO pokemon_release_history
  (id,listing,kind,source,starts_at,ends_at,price,url,release_date,first_seen,checked_at,valid_until)
  SELECT id,listing,kind,source,starts_at,ends_at,price,url,release_date,checked_at,checked_at,valid_until
  FROM pokemon_retail_events WHERE confirmed;
-- Last positive announcement observations recovered from the Dec 22 snapshot.
-- These two were previously pruned. This cannot enqueue notifications, imply a
-- confirmed open window, change a sellout statistic or set current availability.
DO $$
BEGIN
  IF current_database()='restockwire' THEN
    INSERT INTO pokemon_release_history
      (id,listing,kind,source,starts_at,ends_at,price,url,first_seen,checked_at,valid_until)
    SELECT 'walmart-'||sku||':drawing:1797894000000','walmart-'||sku,'drawing','calendar',
      '2026-12-21 22:00:00+00','2026-12-21 23:00:00+00',price,'https://www.walmart.com/shop/collectibles/draw',
      first_observed,'2026-12-21 21:59:56.844+00'::timestamptz,'2026-12-21 22:04:56.669+00'::timestamptz
    FROM (VALUES ('15718673510',6997,'2026-12-20 09:28:41.968+00'::timestamptz),
      ('20693210409',3997,'2026-12-21 21:59:56.844+00'::timestamptz)) AS recovered(sku,price,first_observed)
    ON CONFLICT DO NOTHING;
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='restockwire_poller') THEN
      GRANT SELECT,INSERT,UPDATE ON pokemon_release_history TO restockwire_poller;
    END IF;
  END IF;
END $$;

-- Preserve a compact timeline after the private request files rotate.
-- Changes only, from the public confirmation stream, never the paid feed.
CREATE TABLE pokemon_offer_changes (
  listing text NOT NULL, checked_at timestamptz NOT NULL,
  state text NOT NULL, price_cents integer CHECK(price_cents BETWEEN 1 AND 999999),
  PRIMARY KEY(listing,checked_at)
);
CREATE FUNCTION pokemon_log_offer_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  s jsonb := NEW.public_sample;
  st text := s->>'state';
  checked timestamptz;
  cents integer;
  prior public.pokemon_offer_changes%ROWTYPE;
BEGIN
  IF s IS NULL OR NEW.listing !~ '^(amazon|target|walmart|gamestop|costco)-[A-Z0-9]+$'
    OR s->>'listing' IS DISTINCT FROM NEW.listing OR s->>'candidate' IS DISTINCT FROM st
    OR s->>'streak' IS DISTINCT FROM '2' OR st IS NULL OR st IN ('unknown','unverified') THEN RETURN NULL; END IF;
  checked := (s->>'checked_at')::timestamptz;
  IF checked IS NULL OR checked>clock_timestamp()+interval '30 seconds' THEN RETURN NULL; END IF;
  IF st='available' AND NEW.listing NOT LIKE 'costco-%' THEN
    cents := (s->>'price')::integer;
    IF cents IS NULL OR cents<=0 OR cents>999999 THEN RETURN NULL; END IF;
  END IF;
  SELECT * INTO prior FROM public.pokemon_offer_changes WHERE listing=NEW.listing ORDER BY checked_at DESC LIMIT 1;
  IF prior.checked_at IS NULL OR (checked>prior.checked_at AND
    (prior.state IS DISTINCT FROM st OR prior.price_cents IS DISTINCT FROM cents)) THEN
    INSERT INTO public.pokemon_offer_changes VALUES(NEW.listing,checked,st,cents) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Pokémon offer history skipped (%)',SQLSTATE;
  RETURN NULL;
END $$;
CREATE TRIGGER pokemon_offer_observed AFTER INSERT OR UPDATE OF public_sample ON pokemon_stock
  FOR EACH ROW EXECUTE FUNCTION pokemon_log_offer_change();
DO $$
BEGIN
  IF current_database()='restockwire' AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='restockwire_poller') THEN
    GRANT SELECT,INSERT ON pokemon_offer_changes TO restockwire_poller;
  END IF;
END $$;
