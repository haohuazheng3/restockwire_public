import type { Listing } from "@/lib/pokemon/catalog";
import { empty, live, status, type PublicStock } from "@/lib/pokemon/signals";

// Every public summary and offer uses the same public sample, never a guide price.
export function publicListing(listing: Listing, stock: PublicStock, now = Date.now()) {
  const row = stock.get(listing.key);
  // The last confirmed state stands in for a check that gave no answer. It carries no check time.
  const held = stock.held?.get(listing.key);
  const checked = row?.checked_at?.getTime();
  if (!row || row.listing !== listing.key || !checked || checked > now || checked < 0)
    return held ? { state: held, price: null, at: undefined, restock: null } : { ...empty, at: undefined, restock: null };
  const reading = row.streak >= 2 && Object.hasOwn(status, row.state) ? live(row, now) : empty;
  const price = listing.store !== "costco" && reading.price !== null && Number.isSafeInteger(reading.price) &&
    reading.price > 0 && reading.price <= 999999 ? reading.price : null;
  const at = row.checked_at;
  const restock = row.last_restock && row.last_restock.getTime() > 0 && row.last_restock <= at ? row.last_restock : null;
  // A row without a current reading carries no check time: the page says that the listing is tracked, nothing more.
  const fresh = now - checked <= 90_000 ? at : undefined;
  if (reading.state === "available" && !price && listing.store !== "costco") return { ...empty, at: fresh, restock };
  if (reading.state === "unknown") return { state: held ?? ("unknown" as const), price: null, at: held ? undefined : fresh, restock };
  return { state: reading.state, price: reading.state === "available" ? price : null, at, restock };
}
