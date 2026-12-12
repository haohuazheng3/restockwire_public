-- 2026-12-12: the part list gains the Mac Studio's two stocked configurations (M5 Max, M5 Ultra; silver) for the
-- US and the 18 other countries: the Mac Studio rows of data/apple/gear.json and gear-intl.json. This site does
-- not offer the product; the rows name parts that reach the database through the relay, for the admin's part
-- list. price_usd is filled for the US parts only. Safe to run twice: an existing part number is skipped.
INSERT INTO "skus" ("part_number", "sku", "model", "model_name", "storage", "color", "price_usd", "active") VALUES
  ('MHL64LL/A', 'MHL64', 'mac-studio', 'Mac Studio', 'M5 Max', 'Silver', 2499.0, true),
  ('MHL74LL/A', 'MHL74', 'mac-studio', 'Mac Studio', 'M5 Ultra', 'Silver', 5499.0, true),
  ('MHL64VC/A', 'MHL64', 'mac-studio', 'Mac Studio', 'M5 Max', 'Silver', NULL, true),
  ('MHL74VC/A', 'MHL74', 'mac-studio', 'Mac Studio', 'M5 Ultra', 'Silver', NULL, true),
  ('MHL64B/A', 'MHL64', 'mac-studio', 'Mac Studio', 'M5 Max', 'Silver', NULL, true),
  ('MHL74B/A', 'MHL74', 'mac-studio', 'Mac Studio', 'M5 Ultra', 'Silver', NULL, true),
  ('MHL64X/A', 'MHL64', 'mac-studio', 'Mac Studio', 'M5 Max', 'Silver', NULL, true),
  ('MHL74X/A', 'MHL74', 'mac-studio', 'Mac Studio', 'M5 Ultra', 'Silver', NULL, true),
  ('MHL64ZD/A', 'MHL64', 'mac-studio', 'Mac Studio', 'M5 Max', 'Silver', NULL, true),
  ('MHL74ZD/A', 'MHL74', 'mac-studio', 'Mac Studio', 'M5 Ultra', 'Silver', NULL, true),
  ('MHL64T/A', 'MHL64', 'mac-studio', 'Mac Studio', 'M5 Max', 'Silver', NULL, true),
  ('MHL74T/A', 'MHL74', 'mac-studio', 'Mac Studio', 'M5 Ultra', 'Silver', NULL, true),
  ('MHL64GR/A', 'MHL64', 'mac-studio', 'Mac Studio', 'M5 Max', 'Silver', NULL, true),
  ('MHL74GR/A', 'MHL74', 'mac-studio', 'Mac Studio', 'M5 Ultra', 'Silver', NULL, true),
  ('MHL64J/A', 'MHL64', 'mac-studio', 'Mac Studio', 'M5 Max', 'Silver', NULL, true),
  ('MHL74J/A', 'MHL74', 'mac-studio', 'Mac Studio', 'M5 Ultra', 'Silver', NULL, true),
  ('MHL64KH/A', 'MHL64', 'mac-studio', 'Mac Studio', 'M5 Max', 'Silver', NULL, true),
  ('MHL74KH/A', 'MHL74', 'mac-studio', 'Mac Studio', 'M5 Ultra', 'Silver', NULL, true),
  ('MHL64ZP/A', 'MHL64', 'mac-studio', 'Mac Studio', 'M5 Max', 'Silver', NULL, true),
  ('MHL74ZP/A', 'MHL74', 'mac-studio', 'Mac Studio', 'M5 Ultra', 'Silver', NULL, true),
  ('MHL64AB/A', 'MHL64', 'mac-studio', 'Mac Studio', 'M5 Max', 'Silver', NULL, true),
  ('MHL74AB/A', 'MHL74', 'mac-studio', 'Mac Studio', 'M5 Ultra', 'Silver', NULL, true),
  ('MHL64SM/A', 'MHL64', 'mac-studio', 'Mac Studio', 'M5 Max', 'Silver', NULL, true),
  ('MHL74SM/A', 'MHL74', 'mac-studio', 'Mac Studio', 'M5 Ultra', 'Silver', NULL, true),
  ('MHL64FS/A', 'MHL64', 'mac-studio', 'Mac Studio', 'M5 Max', 'Silver', NULL, true),
  ('MHL74FS/A', 'MHL74', 'mac-studio', 'Mac Studio', 'M5 Ultra', 'Silver', NULL, true),
  ('MHL64TA/A', 'MHL64', 'mac-studio', 'Mac Studio', 'M5 Max', 'Silver', NULL, true),
  ('MHL74TA/A', 'MHL74', 'mac-studio', 'Mac Studio', 'M5 Ultra', 'Silver', NULL, true)
ON CONFLICT ("part_number") DO NOTHING;
