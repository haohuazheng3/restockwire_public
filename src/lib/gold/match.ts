import { type Group, perOunce } from "./catalog";
import { type Listing, byKey, weights } from "./listings";
import { limitAt } from "./limits";
import { type Rules, anyCap } from "./rules";
import type { Reading } from "./signals";

/**
 * The lowest price Costco has right now for each weight of each group, in cents. A bar is compared with the bars of
 * its own weight: a 5 gram bar with the other 5 gram bars, a one ounce coin with the other one ounce coins.
 */
export type Base = Record<string, number>;
export const baseKey = (l: Pick<Listing, "group" | "weightSlug">) => l.group + ":" + l.weightSlug;
const movedFor = 14 * 86400_000;
/**
 * A listing Costco is not selling keeps the price of the day it last sold, and gold has usually moved since. So
 * the lowest price of a weight is taken from the listings Costco is pricing now: the ones in stock, and the ones
 * whose price changed between two of our readings in the last two weeks. Before any price has been seen to move,
 * the listings Costco was repricing when the catalog was built stand in, and after that every listing with a price.
 */
export function baseOf(rows: Reading[], now: number): Base {
  const pools = new Map<string, { d: Reading; l: Listing }[]>();
  for (const d of rows) {
    const l = byKey.get(d.key);
    if (!l || d.price === null || d.state === "unknown" || d.state === "unavailable") continue;
    const k = baseKey(l);
    pools.set(k, [...(pools.get(k) ?? []), { d, l }]);
  }
  const out: Base = {};
  for (const [k, all] of pools) {
    const current = all.filter(({ d }) => d.state === "available" || (d.moved > 0 && now - d.moved < movedFor));
    const seeded = all.filter(({ l }) => l.seed);
    const pool = current.length ? current : seeded.length ? seeded : all;
    out[k] = Math.min(...pool.map((x) => x.d.price!));
  }
  return out;
}
/** A restock a member asked for: a listing of a picked group, in stock at Costco at or under that group's limit. */
export function matches(r: Rules, data: Reading, base: Base) {
  const l = byKey.get(data.key);
  if (!l || data.state !== "available" || !r.groups.includes(l.group)) return false;
  const cap = r.caps[l.group];
  // "Any price" needs no price. A limit needs Costco's price of the listing and the lowest one of its weight.
  if (cap >= anyCap) return true;
  const lowest = base[baseKey(l)];
  return data.price !== null && lowest !== undefined && data.price <= limitAt(lowest, cap);
}
/** The weights of a group whose lowest price is known, most listings first: what a limit is shown with in dollars. */
export function shownWeights(g: Group, base: Base) {
  return weights
    .flatMap((w) => {
      const items = w.items.filter((l) => l.group === g);
      const low = items.length ? base[baseKey(items[0])] : undefined;
      return low === undefined ? [] : [{ name: w.name, grams: w.grams, low, count: items.length }];
    })
    .sort((a, b) => b.count - a.count || a.grams - b.grams);
}
/** The lowest current price per troy ounce of a group: the scale of the price pages. */
export function ounceBase(g: Group, base: Base) {
  const all = shownWeights(g, base).map((w) => perOunce(w.low, w.grams));
  return all.length ? Math.min(...all) : undefined;
}
