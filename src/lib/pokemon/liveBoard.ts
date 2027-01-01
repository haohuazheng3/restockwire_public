import { listings, products, type Retailer } from "./catalog";
import { isHeld, status, type State } from "./signals";
import { productMsrp } from "./prices";

type Sample = { key: string; state: State; price: number | null; at: number | null };
export type PublicBoard = { rows: Sample[]; now: number };

// A catalog reference, Costco orderability or a price for a different pack
// cannot prove that the current shipping offer is at or below MSRP.
export function atRetail(productId: string, price: number | null) {
  const msrp = productMsrp(productId);
  return msrp !== undefined && price !== null && Number.isSafeInteger(price) && price > 0 && price <= msrp;
}

const priority: State[] = ["available", "preorder", "drawing", "invitation", "store", "marketplace", "no_offer", "unavailable", "unverified", "unknown"];
const rank = (s: State) => priority.indexOf(s);

export function boardRows(snapshot: PublicBoard | null, retailer: Retailer | "", now: number) {
  const data = new Map(snapshot?.rows.map((r) => [r.key, r]));
  return products.flatMap((product) => {
    const offers = listings.filter((l) => l.product.id === product.id && (!retailer || retailer === l.store)).map((l) => {
      const row = data.get(l.key);
      // A row without a check time carries the last confirmed state of a listing that is not for sale.
      const valid = row && (row.at ? row.at <= now && now - row.at <= 90_000 && Object.hasOwn(status, row.state) : isHeld(row.state));
      const state = valid ? row.state : "unknown";
      const price = state === "available" ? row?.price ?? null : null;
      return { key: l.key, store: l.store, variant: l.variant, path: l.path, state, price };
    }).sort((a, b) => rank(a.state) - rank(b.state) || (a.price ?? Infinity) - (b.price ?? Infinity));
    if (!offers.length) return [];
    const best = offers[0];
    const available = offers.filter((o) => o.state === "available");
    const uncertain = offers.some((o) => o.state === "unknown" || o.state === "unverified");
    // Only call a product sold out if every included listing is confirmed.
    const state = uncertain && (best.state === "unavailable" || best.state === "unverified") ? "unknown" : best.state;
    return [{ product, offers, available, state, best }];
  }).sort((a, b) => rank(a.state) - rank(b.state));
}
