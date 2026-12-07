/**
 * The live half of an Apple HomeView or Apple TV 4K answer page: the stores with a listing at this moment, broken
 * down by version, by region and by country. Everything is derived from the status rows of the model
 * (modelStock in stock/queries: a single cached read for each product and country).
 */
import { ALL_CODES, COUNTRIES, type Country, type CountryCode } from "../apple/countries";
import { catalogFor, storesOf, type CatalogItem, type Store } from "../apple/catalog";
import type { GearKey } from "../apple/catalog-core";
import { modelStock, type PartStatus } from "../stock/queries";

export interface GearStoreNow { store: Store; items: CatalogItem[] }
export interface GearConfigNow { item: CatalogItem; stores: number; lastAvailableAt: string | null; lastStore: Store | null }
export interface GearRegionNow { name: string; now: number; total: number }

export interface GearSnapshot {
  /** True when zero rows came back. Every store × version has a row after its first check, so zero means a failed read. */
  unknown: boolean;
  /** Stores of the country. */
  total: number;
  /** Stores with one version or more listed; sorted by region, then city, then name. */
  now: GearStoreNow[];
  /** The country's versions as the catalogue orders them. */
  byConfig: GearConfigNow[];
  /** Regions that have a store, A to Z. */
  byRegion: GearRegionNow[];
  /** Latest check time found in the rows. */
  checkedAt: string | null;
}

/** Countries with the product on sale; the US leads the list. */
export function gearCountries(key: GearKey): CountryCode[] {
  return ALL_CODES.filter((cc) => catalogFor(key, cc).length > 0);
}

/** Pure. Turns one country's status rows for a product into the snapshot. */
export function gearSnapshotFrom(key: GearKey, cc: CountryCode, rows: PartStatus[]): GearSnapshot {
  const stores = storesOf(cc);
  const items = catalogFor(key, cc);
  const byNumber = new Map(stores.map((s) => [s.storeNumber, s]));
  const byPart = new Map(items.map((i) => [i.partNumber, i]));
  const at = new Map<string, CatalogItem[]>();
  const perPart = new Map<string, { stores: number; last: string | null; lastStore: Store | null }>(items.map((i) => [i.partNumber, { stores: 0, last: null, lastStore: null }]));
  let checkedAt: string | null = null;
  for (const r of rows) {
    const store = byNumber.get(r.storeNumber);
    const item = byPart.get(r.partNumber);
    if (!store || !item) continue;
    if (r.lastCheckedAt && (!checkedAt || r.lastCheckedAt > checkedAt)) checkedAt = r.lastCheckedAt;
    const p = perPart.get(r.partNumber)!;
    if (r.lastAvailableAt && (!p.last || r.lastAvailableAt > p.last)) { p.last = r.lastAvailableAt; p.lastStore = store; }
    if (r.status !== "available") continue;
    p.stores += 1;
    at.set(r.storeNumber, [...(at.get(r.storeNumber) ?? []), item]);
  }
  const order = (i: CatalogItem) => items.indexOf(i);
  const now = [...at.entries()]
    .map(([n, list]) => ({ store: byNumber.get(n)!, items: list.sort((a, b) => order(a) - order(b)) }))
    .sort((a, b) => a.store.state.localeCompare(b.store.state) || a.store.city.localeCompare(b.store.city) || a.store.name.localeCompare(b.store.name));
  const regions = new Map<string, GearRegionNow>();
  for (const s of stores) {
    const r = regions.get(s.state) ?? { name: s.state, now: 0, total: 0 };
    r.total += 1;
    if (at.has(s.storeNumber)) r.now += 1;
    regions.set(s.state, r);
  }
  return {
    unknown: rows.length === 0,
    total: stores.length,
    now,
    byConfig: items.map((item) => { const p = perPart.get(item.partNumber)!; return { item, stores: p.stores, lastAvailableAt: p.last, lastStore: p.lastStore }; }),
    byRegion: [...regions.values()].sort((a, b) => a.name.localeCompare(b.name)),
    checkedAt,
  };
}

export async function gearSnapshot(key: GearKey, cc: CountryCode): Promise<GearSnapshot> {
  return gearSnapshotFrom(key, cc, await modelStock(key, cc));
}

export interface GearCountryNow { country: Country; total: number; now: number | null; price: number }

/** One line per selling country: store count, stores listing it now (null when the read failed), Apple's local price. */
export async function gearWorld(key: GearKey): Promise<GearCountryNow[]> {
  const codes = gearCountries(key);
  const snaps = await Promise.all(codes.map((cc) => gearSnapshot(key, cc)));
  return codes.map((cc, i) => ({ country: COUNTRIES[cc], total: snaps[i].total, now: snaps[i].unknown ? null : snaps[i].now.length, price: catalogFor(key, cc)[0]?.price ?? 0 }));
}
