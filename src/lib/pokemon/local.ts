import { listings, type Retailer } from "./catalog";

// A local watch is a separate opt-in, independent of both online stock and
// release notices. Support is per Costco item, never inferred from a series.
export const warehouseItem = "2007495";
export const localListing = listings.find(l => l.store === "costco" && l.sku === warehouseItem)!;
export const localProduct = localListing.product.id;
export const maxRadius = 25;
export const radii = [10, maxRadius] as const;
export type Radius = typeof radii[number];
// A member ticks the warehouses to watch, at most maxStores. An area saved
// before stores could be ticked has no list: every reporting store in range.
export const maxStores = 5;
export const pretickStores = 3;
export type Area = { zip: string; miles: Radius; stores?: string[] };
export type VerifiedArea = Area & { warehouses: string[] };
export type NearbyStore = { id: string; label: string; distance: number; verified: boolean };
export function allowsLocal(ids: readonly string[], excluded: readonly Retailer[] = []) {
  return !excluded.includes("costco") && ids.includes(localProduct);
}
export const storeId = /^[1-9]\d{0,5}$/;
export function sortStores(ids: readonly string[]) {
  return [...ids].sort((a, b) => +a - +b);
}
function isStoreList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= maxStores &&
    value.every(id => typeof id === "string" && storeId.test(id)) && new Set(value).size === value.length;
}
export function isArea(value: unknown): value is Area {
  if (!value || typeof value !== "object") return false;
  const { zip, miles, stores } = value as Area;
  return typeof zip === "string" && /^\d{5}$/.test(zip) && radii.includes(miles) &&
    (stores === undefined || isStoreList(stores));
}
export function areaOnly(value: unknown): Area | null {
  if (!isArea(value)) return null;
  return { zip: value.zip, miles: value.miles, ...(value.stores ? { stores: sortStores(value.stores) } : {}) };
}
// Which stores are ticked. A saved area nobody has edited stays as saved (all
// reporting stores in its radius if it predates ticking). Otherwise a person's
// own ticks that still report, or to begin with the nearest few. `matches` are
// the reporting stores for the ZIP, nearest first.
export function tickedStores(matches: readonly NearbyStore[], own?: readonly string[] | null, kept?: Area | null) {
  if (kept) return kept.stores ?? matches.filter(s => s.distance <= kept.miles).map(s => s.id);
  if (own) return own.filter(id => matches.some(s => s.id === id));
  return matches.slice(0, pretickStores).map(s => s.id);
}
export function sameArea(a?: Area | null, b?: Area | null) {
  const list = (area?: Area | null) => area?.stores ? sortStores(area.stores).join() : "";
  return a?.zip === b?.zip && a?.miles === b?.miles && list(a) === list(b);
}
