import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { distanceMiles } from "../apple/catalog-core";
import { warehouses } from "./costcoDirectory";
import { isArea, sortStores, type Area, type NearbyStore, type VerifiedArea } from "./local";
import supplement from "./zipSupplement.json";
import points from "./warehouseZips.json";

const extra: Record<string, number[] | undefined> = supplement;
const locations: Record<string, { zip: string; lat?: number; lng?: number } | undefined> = points;
const sites = warehouses.flatMap(site => {
  if (site.type !== "Warehouse") return [];
  const pt = locations[site.state + ":" + site.id];
  if (!pt) return [];
  const lat = pt.lat ?? extra[pt.zip]?.[0], lng = pt.lng ?? extra[pt.zip]?.[1];
  if (lat == null || lng == null) return [];
  return [{ site, lat, lng }];
});

// US ZIP area reference points, never street addresses, driving distances
// or precise user coordinates. Preserve leading zeroes, especially in PR.
async function zipPoint(zip: string): Promise<number[] | undefined> {
  if (!/^\d{5}$/.test(zip)) return;
  if (extra[zip]) return extra[zip];
  try {
    const text = await readFile(join(process.cwd(), "public/zip", zip.slice(0, 3) + ".json"), "utf8");
    return JSON.parse(text)[zip];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
}
export async function nearbyStores(area: Area): Promise<NearbyStore[] | null> {
  if (!isArea(area)) return null;
  const point = await zipPoint(area.zip);
  if (!point || !point.every(Number.isFinite)) return null;
  const nearby = sites.map(({ site, lat, lng }) => ({
    id: site.id, label: site.label, distance: distanceMiles(point[0], point[1], lat, lng),
  })).filter(s => s.distance <= area.miles).sort((a, b) => a.distance - b.distance || +a.id - +b.id);
  // Any warehouse in range can be ticked. Whether the poller holds a current report never limits the choice.
  return nearby.map(s => ({ ...s, distance: Math.round(s.distance), verified: true }));
}

// A client can tick stores in range of its ZIP, never nominate one outside
// it. Establish the range again for the actual checkout or save, even
// after a previously successful preview.
export async function verifyArea(area: Area): Promise<VerifiedArea | null> {
  const matches = await nearbyStores(area);
  const inRange = matches?.map(s => s.id) ?? [];
  const ids = area.stores ? sortStores(inRange.filter(id => area.stores!.includes(id))) : inRange;
  if (!ids.length) return null;
  return { zip: area.zip, miles: area.miles, ...(area.stores ? { stores: ids } : {}), warehouses: ids };
}
