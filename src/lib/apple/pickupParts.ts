import { PART_INDEX, partNumbersFor } from "./catalog";
import { PICKUP_MODEL, PICKUP_PHONE } from "./offered";

// Server-side allowlist. Use the exact catalogue name so an unknown product
// cannot fall through to a phone. Keep every country's local part numbers.
export const PICKUP_PARTS = [...PART_INDEX].filter(([, item]) => item.model === PICKUP_PHONE.name).map(([part]) => part);
export const US_PICKUP_PARTS = partNumbersFor(PICKUP_MODEL);
const allowed = new Set(PICKUP_PARTS);
export function isPickupPart(part: string) {
  return allowed.has(part);
}
