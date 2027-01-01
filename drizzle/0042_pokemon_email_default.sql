-- Only Pokémon stock alerts. Keep every saved choice, including email off.
SET LOCAL lock_timeout = '3s';
ALTER TABLE pokemon_preferences ALTER COLUMN email_enabled SET DEFAULT true;

-- Some old paid plans predate the preferences table. No queued deliveries
-- are changed, and unpaid drafts do not get notification settings.
INSERT INTO pokemon_preferences (user_id)
SELECT DISTINCT user_id FROM pokemon_subscriptions
WHERE status = 'active' AND until_at > now()
ON CONFLICT (user_id) DO NOTHING;
