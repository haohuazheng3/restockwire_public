import { appleBuyUrl, PART_INDEX, STORE_INDEX, storePath, partNumbersForStore, type ModelKey } from "../apple/catalog";
import { isPickupPart } from "../apple/pickupParts";
import { englishPath } from "../i18n/locales";

type Watch = { active: boolean; storeNumbers: string[]; model: string; storages: string[]; colors: string[] };
type Sent = { storeNumber: string; partNumber: string };

/** A tap opens only a match from this account, never a public inventory detail.
 * Old pushes supplied just a store path. Prefer the most recent alert there. */
export function pickupLink(query: Record<string, string | string[] | undefined>, sent: Sent[], watches: Watch[]) {
  if (query.from !== "push") return null;
  const old = typeof query.pickup === "string" ? englishPath(query.pickup) : null;
  const valid = (id: string) => {
    const store = STORE_INDEX.get(id);
    return store && (old ? storePath(store) === old : query.store === id);
  };
  const match = (id: string, sku: string) => {
    const store = STORE_INDEX.get(id);
    const item = PART_INDEX.get(sku);
    if (!store || !item || !isPickupPart(sku) || (query.part && query.part !== sku)) return null;
    return {store, item, url:appleBuyUrl(item, store.country)};
  };
  for (const row of sent) {
    if (!valid(row.storeNumber)) continue;
    const found = match(row.storeNumber, row.partNumber);
    if (found) return found;
  }
  for (const watch of watches) {
    if (!watch.active) continue;
    for (const store of watch.storeNumbers.filter(valid)) {
      for (const p of partNumbersForStore(store, watch.model as ModelKey, watch.storages, watch.colors)) {
        const found = match(store,p);
        if (found) return found;
      }
    }
  }
  return null;
}
