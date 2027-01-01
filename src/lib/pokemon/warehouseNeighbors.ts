import { distanceMiles } from "../apple/catalog-core";
import { warehouses, type Warehouse } from "./costcoDirectory";
import points from "./warehouseZips.json";

// Dec 22, 2026. Join the reviewed USDA FNS / Costco location list to Costco's
// directory on state + warehouse ID. ZIP areas use public/zip (2020 Census).
// Keep this lookup on the server. No shopper coordinates or runtime geocoding.
type Place = { zip: string; lat?: number; lng?: number };
type Neighbor = { site: Warehouse; miles: number | null };
const byId: Record<string, Place | undefined> = points;
const lookup = (site: Warehouse) => byId[site.state + ":" + site.id];
const candidates = warehouses.filter((site) => site.type !== "Home showroom");
const cache = new WeakMap<Warehouse, Neighbor[]>();

// A second island can be within 100 air miles. Compare only on the same island.
// Hawaii DBEDT, resident population by island and ZIP Code tabulation area.
const islands: Record<string, string | undefined> = {
  "96732": "Maui",
  "96740": "Hawaii",
  "96766": "Kauai",
  "96707": "Oahu",
  "96797": "Oahu",
  "96817": "Oahu",
  "96825": "Oahu",
};

export function warehouseZip(site: Warehouse): string | undefined {
  return lookup(site)?.zip;
}

export function warehouseNeighbors(site: Warehouse): Neighbor[] {
  const cached = cache.get(site);
  if (cached) return cached;
  const anchor = lookup(site);
  const options: { site: Warehouse; sameCity: boolean; distance: number }[] = [];
  for (const other of candidates) {
    if (other.id === site.id) continue;
    const sameCity = site.city === other.city && site.state === other.state;
    const point = lookup(other);
    if (site.state === "HI" && !sameCity) {
      const island = anchor && islands[anchor.zip];
      if (!island || !point || islands[point.zip] !== island) continue;
    }
    const distance =
      anchor?.lat != null && anchor.lng != null && point?.lat != null && point.lng != null
        ? distanceMiles(anchor.lat, anchor.lng, point.lat, point.lng)
        : Infinity;
    if (distance <= 100 || (sameCity && distance === Infinity)) options.push({ site: other, sameCity, distance });
  }
  const nearest = options
    .sort(
      (a, b) =>
        Number(b.sameCity) - Number(a.sameCity) || a.distance - b.distance || Number(a.site.id) - Number(b.site.id),
    )
    .slice(0, 3)
    // Two sites in the same ZIP share a centroid. Don't imply they're 0 miles apart.
    .map(({ site, distance }) => ({
      site,
      miles: Number.isFinite(distance) && distance >= 0.5 ? Math.round(distance) : null,
    }));
  cache.set(site, nearest);
  return nearest;
}
