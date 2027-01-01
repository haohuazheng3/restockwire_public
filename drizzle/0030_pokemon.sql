CREATE TABLE pokemon_subscriptions (
 id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 customer text NOT NULL, status text NOT NULL, usd int NOT NULL CHECK(usd IN (5,10,20,30)),
 until_at timestamptz NOT NULL, canceling boolean NOT NULL DEFAULT false,
 next_usd int, synced_at bigint NOT NULL DEFAULT 0
);
CREATE INDEX pokemon_subscription_user ON pokemon_subscriptions(user_id);
CREATE TABLE pokemon_checkouts(
 user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 session_id text NOT NULL, url text NOT NULL, expires_at timestamptz NOT NULL, usd int NOT NULL
);
CREATE TABLE pokemon_watches (
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE, product text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id,product)
);
CREATE TABLE pokemon_stock (
 listing text PRIMARY KEY, state text NOT NULL, price int, checked_at timestamptz NOT NULL,
 candidate text NOT NULL, streak int NOT NULL, last_restock timestamptz
);
CREATE TABLE pokemon_deliveries (
 id bigserial PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 listing text NOT NULL, appeared timestamptz NOT NULL, attempts int NOT NULL DEFAULT 0,
 retry_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz, UNIQUE(user_id,listing,appeared)
);
CREATE INDEX pokemon_pending ON pokemon_deliveries(retry_at) WHERE sent_at IS NULL;
