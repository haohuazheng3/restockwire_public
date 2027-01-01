import { STATE_CODES, slugify } from "../apple/catalog-core";
import { base, listings, type Listing } from "./catalog";
import { costcoTiming, storeChoice } from "./guides";
import locations from "./costcoLocations.json";

export const costcoRoot = "/pokemon/us/retailers/costco";
export const directoryPath = costcoRoot + "/warehouses";
export const bundles = listings.filter((l) => l.store === "costco");
export const methods = ["online", "in-store", "queue"] as const;
export type Method = (typeof methods)[number];
export const methodLabels = { online: "Online delivery", "in-store": "In-store stock", queue: "Online queue" };
export const shortNames: Record<string, string> = {
  "2007493": "Perfect Order ETB + Booster Bundle",
  "2007495": "Ascended Heroes Mini Tins + promos",
  "2007497": "30th Celebration ETB + Booster Bundle",
  "2007498": "30th Celebration Mew + Mewtwo",
  "2007501": "30th Celebration UPC Day + Night",
};
const names = new Map(Object.entries(STATE_CODES).map(([name, code]) => [code, name]));
export const warehouses = locations
  .map(({ id, state, city, url }) => {
    const region = names.get(state);
    if (!region) throw new Error("Unknown Costco region " + state);
    const regionPath = directoryPath + "/" + slugify(region);
    const cityPath = regionPath + "/" + slugify(city);
    const type = /-bus-ctr-/.test(url)
      ? "Business Center"
      : /-home-(?:showroom|s)-/.test(url)
        ? "Home showroom"
        : "Warehouse";
    return {
      id,
      state,
      city,
      url,
      type,
      region,
      regionPath,
      cityPath,
      path: cityPath + "/" + id,
      label: city + ", " + state + " #" + id,
    };
  })
  .sort((a, b) => a.region.localeCompare(b.region) || a.city.localeCompare(b.city) || Number(a.id) - Number(b.id));
export type Warehouse = (typeof warehouses)[number];
type Geo = { path: string; name: string; sites: Warehouse[]; kind: "directory" | "region" | "city" };
export const regions = new Map<string, Geo>();
export const cities = new Map<string, Geo>();
const bySite = new Map<string, Warehouse>();
for (const w of warehouses) {
  bySite.set(w.path, w);
  if (!regions.has(w.regionPath))
    regions.set(w.regionPath, { path: w.regionPath, name: w.region, kind: "region", sites: [] });
  if (!cities.has(w.cityPath))
    cities.set(w.cityPath, { path: w.cityPath, name: w.city + ", " + w.state, kind: "city", sites: [] });
  regions.get(w.regionPath)!.sites.push(w);
  cities.get(w.cityPath)!.sites.push(w);
}

export type CostcoPage = {
  path: string;
  geo?: Geo;
  site?: Warehouse;
  method?: Method;
  item?: Listing;
};
export function costcoPath(site?: Warehouse, method?: Method, item?: Listing) {
  return (site?.path ?? costcoRoot) + (method ? "/" + method : "") + (item ? "/" + item.sku : "");
}

// Accept exactly one location spelling and one order for the dimensions. Never
// turn arbitrary query terms, invented item numbers or pickup into landing pages.
export function resolveCostco(path: string): CostcoPage | null {
  if (!path.startsWith(costcoRoot + "/") || !/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(path)) return null;
  if (path === directoryPath)
    return { path, geo: { path, name: "United States", sites: warehouses, kind: "directory" } };
  const geo = regions.get(path) ?? cities.get(path);
  if (geo) return { path, geo };
  const parts = path.slice(costcoRoot.length + 1).split("/");
  const site = parts[0] === "warehouses" ? bySite.get(costcoRoot + "/" + parts.splice(0, 4).join("/")) : undefined;
  const method = methods.find((m) => m === parts[0]);
  if (method) parts.shift();
  const item = bundles.find((l) => l.sku === parts[0]);
  if (!site && !method) return null;
  if (path !== costcoPath(site, method, item)) return null;
  return { path, site, method, item };
}
export function* costcoPaths() {
  yield directoryPath;
  yield* regions.keys();
  yield* cities.keys();
  for (const site of [undefined, ...warehouses]) {
    if (site) {
      yield site.path;
      for (const l of bundles) yield costcoPath(site, undefined, l);
    }
    for (const m of methods) {
      yield costcoPath(site, m);
      for (const l of bundles) yield costcoPath(site, m, l);
    }
  }
}
export function heading({ geo, site, method, item }: CostcoPage) {
  if (geo) return geo.kind === "directory" ? "Costco Pokémon warehouse finder" : "Costco Pokémon cards in " + geo.name;
  const product = item ? "Pokémon " + (shortNames[item.sku] ?? item.product.title) : "Pokémon cards";
  const place = site ? "Costco " + site.label : "Costco US";
  return [product, method ? methodLabels[method] : "Stock", place].join(" · ");
}
export function description({ geo, site, method, item }: CostcoPage) {
  if (geo)
    return (
      "Find " +
      geo.sites.length +
      " Costco " +
      (geo.sites.length === 1 ? "location" : "locations") +
      " in " +
      geo.name +
      ". Check Ascended Heroes item 2007495 by warehouse and compare five Pokémon bundles for delivery."
    );
  const what = item ? "Pokémon " + item.product.title + " (item " + item.sku + ")" : "five Pokémon TCG bundles";
  const place = site ? "Costco " + site.label : "Costco US";
  switch (method) {
    case "online":
      return (
        "Check US online ordering for " +
        what +
        " for shoppers at " +
        place +
        ". Confirm delivery to your ZIP code at checkout."
      );
    case "queue":
      return (
        "Is there a Costco US online queue for " +
        what +
        "? See what can be verified for shoppers at " +
        place +
        " and how to check with Costco."
      );
    case "in-store":
      return (
        "Check " +
        what +
        " at " +
        place +
        ". " +
        (item && item.sku !== "2007495"
          ? "Use its item number to ask the warehouse about local stock."
          : "See the latest warehouse information for item 2007495 and when it was checked.")
      );
    default:
      return "Compare in-store stock, US delivery and online queue information for " + what + " at " + place + ".";
  }
}
export function costcoGuideLinks(full: boolean) {
  const links = [
    [directoryPath, "Warehouse finder"],
    ...methods.map((m) => [costcoPath(undefined, m), methodLabels[m]]),
  ];
  if (full) {
    for (const l of bundles)
      for (const m of methods)
        links.push([costcoPath(undefined, m, l), l.sku + " · " + l.product.title + " · " + methodLabels[m]]);
    for (const g of regions.values()) links.push([g.path, g.name + " · " + g.sites.length + " locations"]);
    for (const w of warehouses) links.push([w.path, w.label + " · " + w.type]);
  }
  return (
    "\n\n## Costco US Pokémon stock by item and location\n\n" +
    costcoTiming +
    ` Online restock alerts cover all five Costco bundles. In-store alerts cover Ascended Heroes item 2007495 only. Enter a US ZIP and tick ${storeChoice}. We check warehouses through the day and recheck a return to stock before sending. An unknown reading is inconclusive. We check for queue signals through the day. A queue alert requires manual verification of the waiting room for the exact item. No pickup alerts.\n\n` +
    links.map(([p, t]) => "- [" + t + "](" + base + p + ")").join("\n") +
    "\n- [All item, warehouse and purchase method URLs](" +
    base +
    "/sitemap-costco.xml)\n"
  );
}
