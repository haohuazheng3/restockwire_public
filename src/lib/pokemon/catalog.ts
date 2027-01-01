import data from "./items.json";
export const plans = [
  { usd: 5, limit: 5 },
  { usd: 10, limit: 10 },
  { usd: 20, limit: 20 },
] as const;
export const planSummary = "Track up to " + new Intl.ListFormat("en-US", { type: "disjunction" }).format(
  plans.map(({ limit, usd }) => `${limit} products for $${usd}`),
) + " per month.";
export const retailers = {
  target: "Target",
  walmart: "Walmart",
  amazon: "Amazon",
  costco: "Costco",
};
export type Retailer = keyof typeof retailers;
export const shops = Object.keys(retailers) as Retailer[];
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
export const products = data.map((p) => {
  const set = slug(p.series),
    id = set + "-" + slug(p.name);
  const path = "/pokemon/us/" + set + "/" + slug(p.name);
  const links: Partial<Record<Retailer, string>> = p.links;
  return { ...p, links, id, set, path, title: p.series + " " + p.name, stores: shops.filter((k) => links[k]) };
});
export const monitoredShops = shops.filter((k) => products.some((p) => p.stores.includes(k)));
export const sets = [...new Set(products.map((p) => p.series))];
export const byId = new Map(products.map((p) => [p.id, p]));

// Costco's website product ID and the item number on the offer are different.
// Fail closed on an unmapped URL so two products never share a stock record.
const costcoItems = new Map([
  ["4201053980", "2007497"],
  ["4201063569", "2007501"],
  ["4201042378", "2007493"],
  ["4201046749", "2007495"],
  ["4201057705", "2007498"],
]);

function listing(product: (typeof products)[number], store: Retailer, url: string, variant?: string) {
  const parsed = new URL(url);
  const id = parsed.pathname.split("/").pop()!.replace("A-", "").replace(".html", "");
  const sku = store === "costco" ? costcoItems.get(id) : id;
  if (!sku || !/^[A-Z0-9]+$/.test(sku)) throw new Error("Invalid Pokémon listing for " + store);
  return { store, sku, url, product, variant, key: store + "-" + sku, path: product.path + "/" + store };
}
export type Listing = ReturnType<typeof listing>;
export const listings = products.flatMap((product) =>
  product.stores.flatMap((store) => {
    const main = product.links[store]!;
    const variants = product.variants?.filter((v) => v.store === store);
    // Designs share a product and retailer page. Each SKU has its own check and purchase link.
    if (variants?.length) return variants.map((v) => listing(product, store, v.url ?? main, v.name));
    return [listing(product, store, main)];
  }),
);

export const base = process.env.NEXT_PUBLIC_SITE_URL || "https://restockwire.com";
