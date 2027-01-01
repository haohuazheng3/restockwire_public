-- Observed public offers and flags, independent of stock, release and delivery eligibility.
-- A new run starts on a seller, quote, availability, route or event window change.
CREATE TABLE pokemon_listing_history (
  listing text NOT NULL CHECK (listing ~ '^(amazon|target|walmart|gamestop|costco)-[A-Z0-9]{1,16}$'),
  track text NOT NULL CHECK (track IN ('listing','invitation','drawing','queue','signal')),
  first_at timestamptz NOT NULL,
  last_at timestamptz NOT NULL CHECK (last_at >= first_at),
  route text NOT NULL CHECK (route IN ('shipping','preorder','store','invitation','drawing','queue')),
  state text NOT NULL CHECK (state IN ('available','unavailable','no_offer','marketplace','store','unverified',
    'invitation','no_invitation','preorder','drawing','scheduled','ended','listed','not_listed')),
  merchant text NOT NULL CHECK (merchant IN ('direct','marketplace','unspecified')),
  seller text CHECK (length(seller) BETWEEN 1 AND 120),
  cents integer CHECK (cents BETWEEN 1 AND 999999),
  starts_at timestamptz,
  ends_at timestamptz,
  PRIMARY KEY(listing,track,first_at)
);
CREATE INDEX pokemon_listing_timeline ON pokemon_listing_history(listing,first_at DESC,track);
-- Keep a high-water mark rather than copying each identical poll into Postgres.
CREATE TABLE pokemon_archive_offsets (
  segment text PRIMARY KEY,
  bytes bigint NOT NULL CHECK (bytes>=0)
);
CREATE TABLE pokemon_route_checks (
  source text PRIMARY KEY CHECK (source IN ('walmart-drawing','walmart-queue','costco-queue')),
  first_at timestamptz NOT NULL,
  last_at timestamptz NOT NULL CHECK (last_at >= first_at)
);
DO $$
BEGIN
  IF current_database()='restockwire' AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='restockwire_poller') THEN
    GRANT SELECT,INSERT,UPDATE ON pokemon_listing_history,pokemon_archive_offsets,pokemon_route_checks TO restockwire_poller;
  END IF;
END $$;
