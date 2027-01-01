-- One unactivated product/price selection per signed-in account. It is never
-- joined by a poller, email job or push worker. Activation removes the draft.
CREATE TABLE pokemon_setup_drafts (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  selection text NOT NULL CHECK (length(selection) BETWEEN 1 AND 4096),
  updated_at timestamptz NOT NULL DEFAULT now()
);
