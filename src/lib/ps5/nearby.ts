import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type Rules, type Nearby } from "./rules";
import { closest, locationName, extraZip, places } from "./places";
import { placeKey } from "./catalog";
import { storeModels } from "./selection";
import { distanceMiles } from "../apple/catalog-core";
export const areaValid = (zip: unknown, miles: unknown) =>
  typeof zip === "string" && /^\d{5}$/.test(zip) && (miles === 10 || miles === 25);
export async function center(zip: string) {
  if (!/^\d{5}$/.test(zip)) return;
  const same = places.filter((p) => p.zip === zip);
  let point = extraZip[zip];
  try {
    if (!point) {
      const doc = JSON.parse(
        await readFile(join(process.cwd(), "public/zip", zip.slice(0, 3) + ".json"), "utf8"),
      ) as Record<string, number[]>;
      if (doc[zip]?.length === 2 && doc[zip].every(Number.isFinite)) point = doc[zip];
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  // For postal-only and unusually large rural ZIP areas use the center of
  // verified stores if the census center is outside every 25-mile search.
  if (!same.length || (point && same.some((p) => distanceMiles(point![0], point![1], p.lat, p.lng) <= 25)))
    return point;
  return [same.reduce((n, p) => n + p.lat, 0) / same.length, same.reduce((n, p) => n + p.lng, 0) / same.length];
}
export async function localStores(zip: string, miles: 10 | 25): Promise<Nearby[] | null> {
  if (!areaValid(zip, miles)) return null;
  const origin = await center(zip);
  if (!origin) return null;
  // Every store in range is listed with the consoles it can alert on. No stock reading decides it.
  return closest(origin[0], origin[1], miles).map(({ place: p, distance }): Nearby => ({
    key: placeKey(p.shop, p.id),
    label: locationName(p),
    shop: p.shop,
    distance: Math.round(distance * 10) / 10,
    address: [p.address, p.city, p.state + " " + p.zip].filter(Boolean).join(", "),
    models: storeModels(p),
  }));
}
export async function verifyStores(r: Rules) {
  if (!r.stores.length) return !r.zip;
  const choices = await localStores(r.zip, r.miles);
  return (
    !!choices &&
    r.stores.every((key) => choices.some((s) => s.key === key && s.models.some((m) => r.models.includes(m))))
  );
}
