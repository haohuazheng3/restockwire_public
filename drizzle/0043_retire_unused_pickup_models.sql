-- Deactivate abandoned drafts only. Preserve their rows for reversibility.
-- A current, past or pending subscription keeps its records untouched.
SET LOCAL lock_timeout = '3s';
UPDATE watches AS w
   SET active = false,
       deactivated_reason = 'model_retired',
       updated_at = now()
 WHERE w.model IN ('18-pro', '18-pro-max')
   AND w.active AND w.subscription_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = w.user_id);
