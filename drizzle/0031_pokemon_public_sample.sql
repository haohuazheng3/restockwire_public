-- Independent 20-second public reading and confirmation state for each retailer SKU.
-- Leave empty until sampled by the worker. Never backfill from accelerated stock.
ALTER TABLE pokemon_stock ADD COLUMN public_sample jsonb;
