-- 2026-12-07: the part list gains Apple HomeView (six versions) and Apple TV 4K (one) for US stores, the rows of
-- data/apple/gear.json. The table only feeds the admin's part list; status rows and events never join on it.
-- Safe to run twice: an existing part number is skipped.
INSERT INTO "skus" ("part_number", "sku", "model", "model_name", "storage", "color", "price_usd", "active") VALUES
  ('MDH14LL/A', 'MDH14', 'homeview', 'Apple HomeView', 'Tabletop', 'Silver', 299.0, true),
  ('MDH24LL/A', 'MDH24', 'homeview', 'Apple HomeView', 'Tabletop', 'Space Gray', 299.0, true),
  ('MDH34LL/A', 'MDH34', 'homeview', 'Apple HomeView', 'Tabletop', 'Starlight', 299.0, true),
  ('MDH44LL/A', 'MDH44', 'homeview', 'Apple HomeView', 'Tabletop', 'Rose Pink', 299.0, true),
  ('MDV64LL/A', 'MDV64', 'homeview', 'Apple HomeView', 'Wall-mounted', 'Silver', 299.0, true),
  ('MDV74LL/A', 'MDV74', 'homeview', 'Apple HomeView', 'Wall-mounted', 'Space Gray', 299.0, true),
  ('MLFF4LL/A', 'MLFF4', 'apple-tv-4k', 'Apple TV 4K', '128GB', 'Black', 299.0, true)
ON CONFLICT ("part_number") DO NOTHING;
