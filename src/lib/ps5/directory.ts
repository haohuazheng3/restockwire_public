import { slugify } from "../apple/catalog-core";
import { type Place, type LocalShop, places, regionSlug, citySlug, locationName } from "./places";
import { historyRoot, localPath } from "./paths";
import { consoles, type Model } from "./catalog";
import cityAliases from "./cityAliases.json";
export type Location = {
  level: "state" | "city" | "store";
  path: string;
  name: string;
  region: string;
  city: string;
  code: string;
  center: [number, number];
  sites: Place[];
  children: Location[];
  store?: Place;
  retailer?: LocalShop;
  basePath?: string;
  parentDistrict?: string;
  subdivisions?: "boroughs" | "neighborhoods";
};
export const areaPath = (p: Place) => localPath + "/" + regionSlug(p);
const aliases: Record<string, string | undefined> = cityAliases;
const manhattan = (p: Place) => p.state === "NY" && (p.city === "New York" || p.city === "New York City");
export const townPath = (p: Place) => {
  const slug = citySlug(p);
  return areaPath(p) + "/" + (manhattan(p) ? "new-york" : (aliases[regionSlug(p) + "/" + slug] ?? slug));
};
export const storePath = (p: Place) => townPath(p) + "/" + p.key;
export const scopedPath = (path: string, m?: Model) => (m ? path + "/" + consoles[m].slug : path);
/** The restock record of one state, and the state a city or store belongs to. */
export const restockPath = (state: Location) => historyRoot + state.path.slice(localPath.length);
export const stateOf = (g: Location) => (g.level === "state" ? g : geoIndex.get(areaPath(g.sites[0])));
export const regions: Location[] = [],
  geoIndex = new Map<string, Location>();
const towns = new Map<string, Location>();
function group(level: Location["level"], path: string, p: Place): Location {
  const state = level === "state";
  // The street address always retains the retailer's own postal city.
  const city =
    level !== "city"
      ? p.city
      : manhattan(p)
        ? "Manhattan"
        : aliases[regionSlug(p) + "/" + citySlug(p)]
          ? p.city.replace(/^Saint /, "St. ").replace(/^Mount /, "Mt. ")
          : p.city === "FOREST HILLS"
            ? "Forest Hills"
            : p.city;
  const name = state ? p.region : level === "city" ? city + ", " + p.state : locationName(p);
  return {
    path,
    level,
    name,
    code: p.state,
    region: p.region,
    city: state ? "" : city,
    center: [0, 0],
    sites: [],
    children: [],
    store: level === "store" ? p : undefined,
  };
}
for (const p of places) {
  const state = areaPath(p),
    town = townPath(p),
    site = storePath(p);
  if (!geoIndex.has(state)) {
    const area = group("state", state, p);
    geoIndex.set(state, area);
    regions.push(area);
  }
  const area = geoIndex.get(state)!;
  if (!towns.has(town)) {
    const city = group("city", town, p);
    towns.set(town, city);
    area.children.push(city);
    geoIndex.set(town, city);
  }
  const city = towns.get(town)!;
  const location = group("store", site, p);
  city.children.push(location);
  geoIndex.set(site, location);
  for (const node of [area, city, location]) {
    node.sites.push(p);
    node.center[0] += p.lat;
    node.center[1] += p.lng;
  }
}
// New York storefronts use neighborhood, borough and postal labels. Keep each
// location in one immediate branch, then roll it up to the actual borough and city.
function nyGroup(name: string, subdivisions: "boroughs" | "neighborhoods", members: string[]) {
  const ny = geoIndex.get(localPath + "/new-york");
  if (!ny) return;
  const children = ny.children.filter((x) => members.includes(x.city));
  if (!children.length) return;
  const path = ny.path + "/" + slugify(name);
  const sites = children.flatMap((x) => x.sites);
  const section: Location = {
    ...group("city", path, sites[0]),
    city: name,
    name: name + ", NY",
    subdivisions,
    sites,
    children,
    center: [sites.reduce((n, p) => n + p.lat, 0), sites.reduce((n, p) => n + p.lng, 0)],
  };
  for (const child of children) child.parentDistrict = path;
  ny.children = ny.children.filter((x) => !children.includes(x));
  ny.children.push(section);
  ny.children.sort((a, b) => a.city.localeCompare(b.city));
  towns.set(path, section);
  geoIndex.set(path, section);
}
nyGroup("Queens", "neighborhoods", [
  "Astoria",
  "College Point",
  "Elmhurst",
  "Flushing",
  "Forest Hills",
  "Jamaica",
  "Long Island City",
  "Rego Park",
]);
nyGroup("New York City", "boroughs", ["Bronx", "Brooklyn", "Manhattan", "Queens", "Staten Island"]);
for (const g of geoIndex.values()) {
  g.center[0] /= g.sites.length;
  g.center[1] /= g.sites.length;
}
export const cities = [...towns.values()];
// A city with only one seller already answers that seller's query. One branch
// goes straight to its store. Create a separate comparison only where it helps.
export function localRetailerPath(g: Location, shop: LocalShop) {
  const base = g.basePath ? geoIndex.get(g.basePath)! : g;
  const specific = base.sites.filter((p) => p.shop === shop);
  if (!specific.length) return;
  if (specific.length === 1) return storePath(specific[0]);
  if (specific.length === base.sites.length) return base.path;
  return base.path + "/at-" + shop;
}
for (const g of [...cities, ...regions]) {
  for (const shop of ["target", "costco"] as const) {
    const path = localRetailerPath(g, shop);
    if (!path || geoIndex.has(path)) continue;
    const sites = g.sites.filter((site) => site.shop === shop);
    const children = g.children.flatMap((x) => {
      const dest = localRetailerPath(x, shop);
      return dest ? [geoIndex.get(dest)!] : [];
    });
    geoIndex.set(path, {
      ...g,
      path,
      sites,
      children,
      retailer: shop,
      basePath: g.path,
      center: [
        sites.reduce((n, s) => n + s.lat, 0) / sites.length,
        sites.reduce((n, s) => n + s.lng, 0) / sites.length,
      ],
    });
  }
}
export function findPlaces(text: string) {
  const tokens = slugify(text).split("-");
  const shop = tokens.find((t) => t === "target" || t === "costco");
  const normalized = tokens.filter((t) => t !== shop).join("-");
  const q =
    normalized === "nyc" || normalized === "new-york-ny"
      ? "new-york-city"
      : normalized === "la-ca"
        ? "los-angeles-ca"
        : normalized;
  if (q.length < 2 && !/^\d$/.test(q)) return [];
  const short = (s: string) =>
    s
      .replace(/^saint-/, "st-")
      .replace(/^mount-/, "mt-")
      .replace(/^fort-/, "ft-");
  const concise = short(q);
  const items = [...geoIndex.values()]
    .filter((g) => !g.retailer && (!shop || g.sites.some((p) => p.shop === shop)))
    .map((g) => {
      let score = 0;
      const place = g.store;
      const name = slugify(g.name),
        full = slugify(
          [place?.shop, place?.name, g.city, g.code, g.region, place?.zip, place?.id, place?.address, place?.county]
            .filter(Boolean)
            .join(" "),
        );
      if (g.level === "city" && g.city === "New York City" && q === "new-york") score = 9;
      else if (short(name) === concise || place?.zip === q || place?.id === q) score = 8;
      else if (/^\d+$/.test(q)) score = 0;
      else if (g.level === "state" && g.code.toLowerCase() === q) score = 7;
      else if (g.level === "city" && short(slugify(g.city)) === concise) score = 7;
      else if (short(name).startsWith(concise)) score = 6;
      else if (q.split("-").every((t) => (/^\d+$/.test(t) ? place?.id === t || place?.zip === t : full.includes(t))))
        score = 3;
      return { g, score };
    })
    .filter((x) => x.score)
    .sort((a, b) => b.score - a.score || b.g.sites.length - a.g.sites.length);
  const unique = new Map<string, Location>();
  for (const { g } of items) {
    const resolved = shop && !g.store ? geoIndex.get(localRetailerPath(g, shop) ?? "") : g;
    if (resolved) unique.set(resolved.path, resolved);
    if (unique.size >= 12) break;
  }
  return [...unique.values()].map((g) => ({
    name: !g.store && shop ? (shop === "target" ? "Target · " : "Costco · ") + g.name : g.name,
    detail: g.store
      ? [g.store.address, g.city, g.code, g.store.zip].filter(Boolean).join(" · ")
      : g.sites.length + (g.sites.length === 1 ? " location" : " locations"),
    path: g.path,
  }));
}
