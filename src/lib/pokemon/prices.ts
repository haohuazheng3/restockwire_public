import prices from "./prices.json";

export const priceGuidePath = "/pokemon/us/msrp";
export const priceGuideDate = "2026-12-28";
export type GuidePrice = {
  cents: number;
  source: string;
  source2?: string;
  note: string;
} & ({ kind: "msrp" | "retail" } | { kind: "variant"; fourPackMsrp: number });

// Fixed catalog references. Never feed a guide price to the stock parser as
// the price of a live offer, including when the retailer omits the price.
export function priceGuide(id: string): GuidePrice {
  if (!Object.hasOwn(prices, id)) throw new Error("Missing Pokémon price reference");
  const row = prices[id as keyof typeof prices];
  const { kind } = row;
  if (kind === "variant" && "fourPackMsrp" in row) return { ...row, kind };
  if (kind !== "msrp" && kind !== "retail") throw new Error("Invalid Pokémon price reference");
  return { ...row, kind };
}

// A Costco set has a dated listing price only. A notice may quote it as a
// reference with its own label. It is never the price of a live offer.
export function listedPrice(id: string) {
  const guide = priceGuide(id);
  return guide.kind === "retail" ? "$" + (guide.cents / 100).toFixed(2) : undefined;
}

// Only an MSRP shared by every listing is safe for a product-wide shortcut.
export function productMsrp(id: string) {
  const guide = priceGuide(id);
  return guide.kind === "msrp" ? guide.cents : undefined;
}

export function tinPrices(guide: Extract<GuidePrice, { kind: "variant" }>) {
  return `4 packs · US MSRP $${(guide.fourPackMsrp / 100).toFixed(2)}. 5 packs · Target reference $${(guide.cents / 100).toFixed(2)}. ${guide.note}`;
}
