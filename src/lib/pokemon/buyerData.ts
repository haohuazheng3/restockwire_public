import { listings, type Listing } from "./catalog";
import type { BuyerTopic } from "./buying";
import { type PublicBoard, atRetail } from "./liveBoard";
import { productMsrp } from "./prices";
import { shippingPrices } from "./retailHistory";
import type { MarketData } from "./offerHistory";
import { routes } from "./offer";

export const singleUpc = "30th-celebration-ultra-premium-collection";
export const doubleUpc = "30th-celebration-ultra-premium-collection-2-pack-day-and-night";
export const budgetCeiling = 6000;
export function buyerItems(id?: BuyerTopic) {
  switch (id) {
    case "costco-restock-alerts":
      return listings.filter((l) => l.store === "costco");
    case "walmart-drawings":
      return listings.filter((l) => l.store === "walmart");
    case "30th-celebration-upc-price":
      return listings.filter((l) => [singleUpc, doubleUpc].includes(l.product.id));
    case "preorders":
      return listings.filter((l) => routes[l.store].includes("preorder"));
    case "at-msrp":
      return listings.filter((l) => productMsrp(l.product.id) !== undefined);
    case "under-60":
      return listings.filter((l) => l.store !== "costco");
    default:
      return listings;
  }
}

export function buyingOptions(board: PublicBoard | null, items: Listing[], now: number) {
  const samples = new Map(board?.rows.map((row) => [row.key, row]));
  const rows = items.map((l) => {
    const row = samples.get(l.key);
    const fresh =
      row?.at && row.at <= now && now - row.at <= 90_000 && board && board.now <= now && now - board.now <= 90_000;
    const price =
      fresh &&
      row.state === "available" &&
      l.store !== "costco" &&
      row.price &&
      Number.isSafeInteger(row.price) &&
      row.price > 0 &&
      row.price <= 999999
        ? row.price
        : null;
    const confirmed = !!(fresh && row.state === "available" && (price || l.store === "costco"));
    return {
      l,
      price,
      confirmed,
      msrp: productMsrp(l.product.id),
      at: fresh ? row.at : null,
      ineligible: !!((fresh || (row && row.at === null)) && row.state === "unavailable"),
      atMsrp: atRetail(l.product.id, price),
    };
  });
  const active = rows.filter((r) => r.confirmed);
  const priced = active
    .flatMap((r) => (r.price === null ? [] : [{ ...r, price: r.price }]))
    .sort((a, b) => a.price - b.price);
  const matches = priced.filter((r) => r.atMsrp);
  const under = priced.filter((r) => r.price < budgetCeiling);
  const premium = priced
    .flatMap((r) => (!r.msrp || r.price <= r.msrp ? [] : [{ ...r, msrp: r.msrp, extra: r.price - r.msrp }]))
    .sort((a, b) => a.extra - b.extra || a.l.key.localeCompare(b.l.key));
  return { rows, active, priced, matches, under, premium };
}
export type BuyingOptions = ReturnType<typeof buyingOptions>;

// One recent example per store. Seller name and price must come from the
// same observation. No preorder, unattributed merchant or sale inference.
export function sellerExamples(market: MarketData) {
  return (["walmart", "amazon"] as const).flatMap((store) => {
    const examples = listings.flatMap((l) => {
      if (l.store !== store) return [];
      const { reference, market: thirdParty } = shippingPrices(l, market?.items.get(l.key));
      const quote = thirdParty?.latest;
      if (!reference || !quote || quote.lastState !== "marketplace") return [];
      return [{ l, reference, quote }];
    });
    return examples.sort((a, b) => b.quote.last - a.quote.last || a.l.key.localeCompare(b.l.key)).slice(0, 1);
  });
}
