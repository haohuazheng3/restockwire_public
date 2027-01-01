import { STATE_CODES, distanceMiles, slugify } from "../apple/catalog-core";
import { placeKey } from "./catalog";
import target from "./target.json";
import streetDirectory from "./warehouseStreets.json";
import sites from "../pokemon/costcoLocations.json";
import warehouseZips from "../pokemon/warehouseZips.json";
import zipSupplement from "../pokemon/zipSupplement.json";

export type LocalShop = "target" | "costco";
export type Place = {
  id: string;
  key: string;
  shop: LocalShop;
  name: string;
  address: string;
  city: string;
  state: string;
  region: string;
  zip: string;
  phone: string;
  zone: string;
  county?: string;
  lat: number;
  lng: number;
  estimated: boolean;
  url: string;
  pickup: boolean;
  drive: boolean;
};
type WarehousePoint = { zip: string; lat?: number; lng?: number };
const points: Record<string, WarehousePoint | undefined> = warehouseZips;
// Warehouse number, state, street and ZIP matched against the public USDA FNS
// retail directory. The seven non-matches use the city ZIP as an approximation.
const warehouseStreets: Record<string, (number | string)[] | undefined> = streetDirectory;
export const extraZip: Record<string, number[] | undefined> = zipSupplement;
const regionName = new Map(Object.entries(STATE_CODES).map(([n, c]) => [c, n]));
const warehouseSites: Place[] = sites.flatMap((s) => {
  if (/-bus-ctr-|-home-(?:showroom|s)-/.test(s.url)) return [];
  const k = s.state + ":" + s.id;
  const pos = k === "PR:364" ? { zip: "00961", lat: 18.4133, lng: -66.1647 } : points[k],
    region = regionName.get(s.state);
  if (!pos || !region) return [];
  const [street, zone, y, x] = warehouseStreets[k] || [];
  const lat = typeof y === "number" ? y : (pos.lat ?? extraZip[pos.zip]?.[0]),
    lng = typeof x === "number" ? x : (pos.lng ?? extraZip[pos.zip]?.[1]);
  if (lat == null || lng == null) return [];
  return [
    {
      shop: "costco",
      key: placeKey("costco", s.id),
      id: s.id,
      name: s.city + " warehouse",
      address: typeof street === "string" ? street : "",
      city: s.city,
      state: s.state,
      region,
      zip: pos.zip,
      lat,
      lng,
      estimated: typeof y !== "number",
      phone: "",
      zone: typeof zone === "string" ? zone : "America/New_York",
      pickup: false,
      drive: false,
      url: s.url,
    },
  ];
});
const targetSites: Place[] = target.flatMap((s) => {
  const region = regionName.get(s.state);
  if (!region || !/^\d{5}$/.test(s.zip)) return [];
  return [
    {
      shop: "target",
      key: placeKey("target", s.id),
      id: s.id,
      name: s.name,
      address: s.street,
      city: s.city,
      state: s.state,
      region,
      zip: s.zip,
      lat: s.lat,
      lng: s.lng,
      estimated: false,
      phone: s.phone || "",
      zone: s.zone,
      county: s.county ?? undefined,
      pickup: s.pickup,
      drive: s.drive,
      url: "https://www.target.com" + s.path,
    },
  ];
});
export const places = [...targetSites, ...warehouseSites].sort(
  (a, b) =>
    a.region.localeCompare(b.region) || a.city.localeCompare(b.city) || a.name.localeCompare(b.name) || +a.id - +b.id,
);
export const placeByKey = new Map(places.map((p) => [p.key, p]));
export const targetZips = [...new Set(targetSites.filter((x) => x.pickup).map((x) => x.zip))];
export const locationName = (p: Place) =>
  p.shop === "costco" ? "Costco " + p.city + " #" + p.id : "Target " + p.name + " #" + p.id;
export const regionSlug = (p: Place) => slugify(p.region);
export const citySlug = (p: Place) => slugify(p.city);
export function closest(lat: number, lng: number, range = 25, skip = "") {
  return places
    .filter((p) => p.key !== skip)
    .map((place) => ({ place, distance: distanceMiles(lat, lng, place.lat, place.lng) }))
    .filter((p) => p.distance <= range)
    .sort((a, b) => a.distance - b.distance || a.place.key.localeCompare(b.place.key));
}
