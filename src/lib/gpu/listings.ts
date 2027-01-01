import data from "./listings.json";
import { brandNames, cards, type Brand, type Model, type Route, type Seller } from "./catalog";

/** One retailer page for one card model. Server and poller only: the JSON is too heavy for a client bundle. */
export type Offer = {
  shop: Seller;
  model: Model;
  sku: string;
  url: string;
  key: string;
  paths: Route[];
  name: string;
  brand: Brand;
  line: string;
  mpn: string;
  founders: boolean;
};
type Row = [Seller, Model, string, Brand, string, string, string, string];
function link(shop: Seller, sku: string, tail: string) {
  switch (shop) {
    case "best-buy":
      return "https://www.bestbuy.com/site/-/" + sku + ".p?skuId=" + sku;
    case "newegg":
      return "https://www.newegg.com/p/" + tail;
    case "amazon":
      return "https://www.amazon.com/dp/" + sku;
    case "walmart":
      return "https://www.walmart.com/ip/" + sku;
    case "asus-store":
      return "https://eshop.asus.com/us/" + tail + ".html";
    case "zotac-store":
      return "https://www.zotacstore.com/us/" + tail;
  }
}
export const offers: Offer[] = (data.rows as Row[]).map(([shop, model, sku, brand, line, name, tail, mpn]) => ({
  shop,
  model,
  sku,
  url: link(shop, sku, tail),
  key: shop + ":" + sku,
  paths: shop === "best-buy" ? ["shipping", "queue"] : ["shipping"],
  name,
  brand,
  line: brand + "-" + line,
  mpn,
  founders: brand === "nvidia",
}));
export const byKey = new Map(offers.map((o) => [o.key, o]));
// The Amazon listings the worker reads (the owner, 2026-12-31). Two months of restock reports,
// 31 October to 31 December 2026, put 212 of Amazon's 224 reports on these 17 listings.
const amazonRead = new Set(
  (
    "B0FJVQYGQW B0DS2WQZ2M B0FJQNQ8M7 B0DS2X13PH B0DT7L98J1 B0FSB9GY9Q B0DQSD7YQC B0FKX6LPR6 B0DQSMMCSH " +
    "B0DS6V1YSY B0DS6WPTLL B0FFKWFMYM B0F8L93H53 B0DS6S98ZF B0DTR54HZZ B0DYGDT9YD B0DYPGBX6J"
  ).split(" "),
);
/** The listings the worker asks the retailers about. */
export const read = (o: Offer) => o.shop !== "amazon" || amazonRead.has(o.sku);
export const listed = (shop?: Seller, model?: Model) =>
  offers.filter((o) => (!shop || o.shop === shop) && (!model || o.model === model));
export type Line = { slug: string; brand: Brand; name: string };
const names = data.lines as Record<string, string>;
/** Product lines that have at least one listing, in catalog order. The slug carries the brand: asus-rog-astral. */
export const lines: Line[] = [...new Set(offers.map((o) => o.line))].map((slug) => {
  const brand = offers.find((o) => o.line === slug)!.brand;
  const own = names[brand + "/" + slug.slice(brand.length + 1)] ?? "Other models";
  return { slug, brand, name: brand === "nvidia" ? "NVIDIA " + own : brandNames[brand] + " " + own };
});
export const lineBySlug = new Map(lines.map((l) => [l.slug, l]));
export const offerName = (o: Offer) => o.name;
export const cardOf = (o: Offer) => cards[o.model];
export const targetKey = (o: Offer, r: Route, store = "") => [o.key, r, store].join(":");
