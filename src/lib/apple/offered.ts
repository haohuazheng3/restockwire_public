import type { GEAR, ProductKey } from "./catalog-core";

// RestockWire serves existing pickup members only. Keep the shared cluster's
// historical catalogue separate from what an account can request or receive.
export const PICKUP_PHONE = {
  key: "duo", name: "iPhone Duo", short: "Duo", slug: "iphone-duo", blurb: "The foldable",
} as const;
export const PICKUP_MODEL = PICKUP_PHONE.key;
export const OFFERED_GEAR: typeof GEAR = [];
export const OFFERED_MODELS: { key: ProductKey; name: string; short: string; slug: string; blurb: string }[] = [PICKUP_PHONE];

export function isOfferedGear(key: string): boolean {
  return OFFERED_GEAR.some((g) => g.key === key);
}
