import { byId, monitoredShops, type Retailer } from "./catalog";

// Stable ordering matters when comparing checkout drafts. Old URLs and saved
// preferences may reference a retailer that is no longer monitored.
export function normalizeExclusions(raw: unknown): Retailer[] {
  return Array.isArray(raw) ? monitoredShops.filter((key) => raw.includes(key)) : [];
}

export function isExclusionList(raw: unknown): raw is Retailer[] {
  return Array.isArray(raw) && raw.length <= monitoredShops.length && normalizeExclusions(raw).length === raw.length;
}

// An old draft or Stripe session can include a retired opt-out. Preserve every
// other opt-out and keep rejecting duplicates and unknown values.
export function restoredExclusions(raw: string[]) {
  const current = raw.filter(key => key !== "gamestop");
  return raw.length - current.length <= 1 && isExclusionList(current) ? current : undefined;
}

export function enabledRetailers(ids: readonly string[], excluded: readonly Retailer[] = []) {
  return monitoredShops.filter((key) => !excluded.includes(key) && ids.some((id) => byId.get(id)?.stores.includes(key)));
}

export function validRetailerSelection(ids: readonly string[], excluded: readonly Retailer[] = []) {
  return isExclusionList(excluded) && excluded.length < monitoredShops.length &&
    ids.every((id) => byId.get(id)?.stores.some((key) => !excluded.includes(key)));
}
