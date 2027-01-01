import { listings, monitoredShops, plans, products, retailers, type Retailer } from "./catalog";
import { formats } from "./formats";

export const setupPath = "/pokemon/setup";
type Product = (typeof products)[number];
type Focus = { label: string; match: (p: Product) => boolean; shops: Retailer[] };

// Only promote catalog items with automatic alerts. A focus changes presentation,
// never membership, prices, watch eligibility, or the set of selected products.
export function setupFocus(key?: string): Focus | undefined {
  if (!key) return;
  const format = formats.find((f) => f.id === key);
  if (format) return { label: format.name, match: format.match, shops: [] };
  const shop = monitoredShops.find((s) => s === key);
  if (shop) return { label: retailers[shop], match: (p) => p.stores.includes(shop), shops: [shop] };
  const pair = monitoredShops.filter((s) => key.split("-vs-").includes(s));
  if (pair.length === 2 && pair.join("-vs-") === key) {
    return {
      label: pair.map((s) => retailers[s]).join(" + "),
      match: (p) => pair.some((s) => p.stores.includes(s)),
      shops: pair,
    };
  }
  const series = products.find((p) => p.set === key);
  if (series) return { label: series.series, match: (p) => p.set === key, shops: [] };
  const [set, store] = key.split("/");
  const at = monitoredShops.find((s) => s === store);
  if (!at || key !== set + "/" + at) return;
  const match = (p: Product) => p.set === set && p.stores.includes(at);
  if (products.some(match)) return { label: retailers[at], match, shops: [at] };
}

// Shared by the page and navigation. Never infer a retailer from the referrer.
export function setupEntry(path: string): string | null {
  const plan = plans.find((p) => path === "/pokemon/pricing/" + p.limit + "-products");
  if (plan) return setupPath + "?plan=" + plan.usd;
  if (!path.startsWith("/pokemon/us/")) return setupPath;
  if (path.startsWith("/pokemon/us/retailers/costco/")) {
    const sku = path.split("/").at(-1);
    const item = listings.find((l) => l.store === "costco" && l.sku === sku);
    return item ? setupPath + "?add=" + item.product.id + "&focus=costco" : setupPath + "?focus=costco";
  }
  const product = products.find((p) => path === p.path || path.startsWith(p.path + "/"));
  if (product) {
    const href = setupPath + "?add=" + product.id;
    if (path === product.path) return href;
    const shop = product.stores.find((s) => path === product.path + "/" + s);
    return shop ? href + "&focus=" + shop : null;
  }
  const parts = path.slice("/pokemon/us/".length).split("/");
  const [section, item] = parts;
  if (section === "restock-history" && parts.length === 2 && monitoredShops.some(s => s === item))
    return setupPath + "?focus=" + item;
  if (section === "buying-guide") {
    if (item === "costco-restock-alerts") return setupPath + "?focus=costco";
    if (item === "walmart-drawings") return setupPath + "?focus=walmart";
  }
  const keyed = ["retailers", "formats", "compare"].includes(section);
  if (keyed && !item) return setupPath;
  if (!keyed && !products.some((p) => p.set === section)) return setupPath;
  const key = keyed ? item : parts.join("/");
  return parts.length <= 2 && setupFocus(key) ? setupPath + "?focus=" + encodeURIComponent(key) : null;
}
