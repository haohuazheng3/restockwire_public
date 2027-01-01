import { byId, listings, plans, products, retailers } from "./catalog";
import { formats, type ProductFormat } from "./formats";

type Product = (typeof products)[number];

// Search the box a collector remembers as well as the retailer's receipt number.
// Catalog/SEO formats remain disjoint. A picker can also find the box inside a pack.
const normalize = (text: string) => text
  .normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]/g, "")
  .replace(/\b30(?:th)?\s*(?:anniversary|anniv|anni)\b/g, "30th")
  .replace(/\b(?:asin|tcin|sku|item|no|number)\b/g, " ")
  .replace(/[^a-z0-9]+/g, " ").trim();

function terms(p: Product) {
  const records = listings.filter((l) => l.product.id === p.id);
  const extra = [
    p.name.includes("Elite Trainer Box") && "etb etbs trainer boxes",
    p.name.includes("Booster Bundle") && "bb booster bundles",
    p.name.includes("Ultra-Premium") && "upc",
    p.name.includes("Super-Premium") && "spc",
    p.name.includes("Tin") && "tins",
    p.stores.includes("costco") && "multipack 2 pack two pack double pack",
    p.set === "30th-celebration" && "30 anniversary celebrations",
    p.set === "151" && "scarlet violet sv151",
    ...p.stores.map(k => retailers[k]),
    ...(p.variants?.map(v => v.name) ?? []),
    ...records.flatMap(l => [l.sku, new URL(l.url).pathname.split("/").at(-1)?.replace(/\.html$/, "")]),
  ].filter(Boolean);
  const label = normalize([p.title, "pokemon tcg cards", ...extra].join(" "));
  return { label, compact: label.replaceAll(" ", "") };
}

const index = new Map(products.map((p) => [p.id, terms(p)]));
export function productFilter(search: string, format?: ProductFormat) {
  const tokens = normalize(search).split(/\s+/).filter(Boolean);
  const packaging = formats.find(f => f.id === format);
  return (id: string) => {
    const product = byId.get(id);
    const entry = index.get(id);
    if (!product || !entry) return false;
    if (packaging && !packaging.match(product)) {
      if (!product.stores.includes("costco")) return false;
      if (packaging.id === "elite-trainer-boxes" && !product.name.includes("Elite Trainer Box")) return false;
      if (packaging.id === "booster-bundles" && !product.name.includes("Booster Bundle")) return false;
      if (packaging.id === "booster-display-boxes") return false;
      if (packaging.id === "tins" && !product.name.includes("Tin")) return false;
      if (packaging.id === "collections" && !product.name.includes("Collection")) return false;
    }
    return tokens.every(t => entry.label.includes(t) || entry.compact.includes(t));
  };
}

// Quote the whole selection, including other series and any overlapping picks.
export function pickPreview(current: readonly string[], add: readonly string[]) {
  return previewCount(current.length, new Set([...current, ...add]).size);
}

export function previewCount(current: number, total = current + 1) {
  const price = plans.find(p => p.limit >= total);
  const previous = plans.find(p => p.limit >= current);
  return { total, price, crossed: !!price && !!current && price.usd !== previous?.usd };
}
