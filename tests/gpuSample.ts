// A made-up public snapshot for the graphics card page tests. Every reading is invented here: nothing is read from a
// database, and no figure in this file is a real price or a real restock.
import { listed, targetKey, type Offer } from "../src/lib/gpu/listings";
import { reading, type Reading, type State } from "../src/lib/gpu/signals";
import type { Snapshot } from "../src/lib/gpu/snapshot";
import type { Model, Route, Seller } from "../src/lib/gpu/catalog";

// 10:00 AM Eastern on Dec 30, 2026.
export const at = Date.parse("2026-12-30T15:00:00Z");
export const minute = 60_000,
  hour = 60 * minute,
  day = 24 * hour;
export const pick = (shop: Seller, model: Model, test: (o: Offer) => boolean = () => true, n = 0) =>
  listed(shop, model).filter(test)[n];
const founders = (o: Offer) => o.founders;
const plain = (o: Offer) => !o.founders;
export const offers = {
  fe5090: pick("best-buy", "5090", founders),
  fe5080: pick("best-buy", "5080", founders),
  bb5090: pick("best-buy", "5090", plain),
  bb5090b: pick("best-buy", "5090", plain, 1),
  bb5070: pick("best-buy", "5070", plain),
  ne5090: pick("newegg", "5090"),
  ne5090b: pick("newegg", "5090", plain, 1),
  ne5090c: pick("newegg", "5090", plain, 2),
  ne5090d: pick("newegg", "5090", plain, 3),
  ne5090e: pick("newegg", "5090", plain, 4),
  ne5080: pick("newegg", "5080", plain),
  ne5080b: pick("newegg", "5080", plain, 1),
  am5090: pick("amazon", "5090"),
  am5080: pick("amazon", "5080"),
  am5070: pick("amazon", "5070"),
  am5070b: pick("amazon", "5070", plain, 1),
  wm5090: pick("walmart", "5090"),
  wm5080: pick("walmart", "5080"),
  as5090: pick("asus-store", "5090"),
  zo5090: pick("zotac-store", "5090"),
  zo5070: pick("zotac-store", "5070"),
};
type Entry = [Offer, Route, number, State, number | null, string | null];
export function sample(extra: Reading[] = []): Snapshot {
  const o = offers;
  const now: Entry[] = [
    // Best Buy: the Founders Edition is sold out for shipping while its queue is open.
    [o.fe5090, "shipping", 40_000, "sold-out", 199900, "Best Buy"],
    [o.fe5090, "queue", 40_000, "open", 199900, "Best Buy"],
    [o.fe5080, "shipping", 35_000, "available", 99900, "Best Buy"],
    [o.fe5080, "queue", 35_000, "closed", 99900, "Best Buy"],
    [o.bb5090, "shipping", 30_000, "available", 335999, "Best Buy"],
    [o.bb5090, "queue", 30_000, "closed", 335999, "Best Buy"],
    [o.bb5090b, "shipping", 30_000, "unavailable", null, null],
    [o.bb5070, "shipping", 30_000, "sold-out", 62999, "Best Buy"],
    // Newegg: two listings from Newegg itself, one marketplace seller, one sold out, one delisted.
    [o.ne5090, "shipping", 50_000, "available", 289999, "Newegg"],
    [o.ne5090b, "shipping", 50_000, "low", 309999, "Newegg"],
    [o.ne5090c, "shipping", 50_000, "marketplace", 459900, "Example merchant"],
    [o.ne5090d, "shipping", 50_000, "sold-out", 299999, "Newegg"],
    [o.ne5090e, "shipping", 50_000, "unavailable", null, null],
    [o.ne5080, "shipping", 55_000, "marketplace", 189900, "Example merchant"],
    [o.ne5080b, "shipping", 55_000, "available", 129999, "Newegg"],
    [o.am5090, "shipping", 90_000, "marketplace", 520000, "Example merchant"],
    // Older than a reading stays current: it must not count as stock.
    [o.am5080, "shipping", 3 * hour, "available", 119999, "Amazon.com"],
    [o.am5070, "shipping", 80_000, "available", 60999, "Amazon.com"],
    [o.am5070b, "shipping", 80_000, "low", 57999, "Amazon.com"],
    [o.wm5090, "shipping", 100_000, "sold-out", 249900, "Walmart.com"],
    [o.wm5080, "shipping", 100_000, "marketplace", 189900, "Example merchant"],
    [o.as5090, "shipping", 45_000, "available", 349999, "ASUS"],
    [o.zo5090, "shipping", 45_000, "unavailable", null, null],
    [o.zo5070, "shipping", 45_000, "sold-out", 58999, "ZOTAC"],
  ];
  const rows = now.map(([offer, route, ago, state, price, seller]) =>
    reading(offer, route, at - ago, state, price, seller),
  );
  const current = new Map(rows.map((r, i) => [targetKey(now[i][0], now[i][1]), r]));
  const earlier: Entry[] = [
    [o.ne5090, "shipping", 3 * day, "sold-out", 289999, "Newegg"],
    [o.ne5090, "shipping", 3 * day + 4 * minute, "available", 279999, "Newegg"],
    [o.fe5080, "shipping", 2 * day, "sold-out", 99900, "Best Buy"],
    [o.fe5080, "shipping", 2 * day + 2 * minute, "available", 99900, "Best Buy"],
    [o.fe5090, "queue", 5 * day, "closed", 199900, "Best Buy"],
    [o.fe5090, "queue", 5 * day + 6 * minute, "open", 199900, "Best Buy"],
    [o.am5090, "shipping", 6 * day, "marketplace", 499900, "Example merchant"],
    [o.wm5080, "shipping", 8 * day, "marketplace", 205000, "Example merchant"],
    [o.as5090, "shipping", 9 * day, "sold-out", 349999, "ASUS"],
    [o.zo5070, "shipping", 10 * day, "available", 58999, "ZOTAC"],
  ];
  const old = earlier.map(([offer, route, ago, state, price, seller]) =>
    reading(offer, route, at - ago, state, price, seller),
  );
  const fresh = rows.filter((r) => at - r.observed < hour);
  const past = [...fresh, ...old, ...extra].sort((a, b) => b.observed - a.observed);
  // In the sample every in-stock stretch began with the listing coming back, so each one is a restock.
  const restocks = past
    .filter((r) => r.state === "available" || r.state === "low" || r.state === "open")
    .map((r) => ({ ...r, back: true }));
  return { at, current, past, restocks };
}
export const empty = (): Snapshot => ({ at, current: new Map(), past: [], restocks: [] });
