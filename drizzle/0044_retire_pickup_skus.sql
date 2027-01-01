-- Keep historical references intact. These parts are no longer offered in RestockWire.
SET LOCAL lock_timeout = '3s';
UPDATE skus SET active = false
 WHERE active AND model IN ('18-pro', '18-pro-max');
