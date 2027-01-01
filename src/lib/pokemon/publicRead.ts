import { cache } from "react";
import { publicSnapshot, type PublicSnapshot } from "./publicSnapshot";
import { publicNow } from "./publicCycle";
import { offerTimeline as olderTimeline, visibleTimeline } from "./offerHistory";
import { shownWarehouseReading, warehouseItem, warehouseKey } from "./costcoReadings";
import { isHeld, type Held, type PublicStock, type Stock } from "./signals";
import type { Listing } from "./catalog";

// All parts of an RSC render see the same publication, even across a sample
// boundary. Never load live tables if the delayed publication is unavailable.
// No account, checkout, dispatch or subscription code calls these wrappers.
export const publication = cache(publicSnapshot);
export async function inventory(): Promise<PublicStock> {
  const data = await publication();
  if (!data) return new Map<string, Stock>();
  const stock: PublicStock = data.stock;
  stock.held ??= lastStates(data, publicNow());
  return stock;
}
// The last confirmed shipping state of each listing, kept for a week. A page shows it, without a check
// time, when the latest check gave no answer.
const heldFor = 7 * 86400_000;
export function lastStates(data: Pick<PublicSnapshot, "market">, now: number) {
  const held = new Map<string, Held>();
  for (const [key, item] of data.market.items) {
    const seen = item.activity.find((a) => a.route === "shipping");
    if (seen && isHeld(seen.state) && now - seen.last < heldFor) held.set(key, seen.state);
  }
  return held;
}
export async function history() {
  return (await publication())?.history ?? null;
}
export async function offerHistory() {
  return (await publication())?.market ?? null;
}
export async function liveEvents() {
  const data = await publication();
  const now = publicNow();
  return (data?.notices ?? []).filter(e => (e.validUntil ?? Infinity) > now && (e.endsAt ?? Infinity) > now &&
    !(e.kind === "queue" && e.startsAt === e.checkedAt && now - e.checkedAt >= 60_000));
}
export async function recentRetailEvents() {
  return (await publication())?.past ?? [];
}
export async function warehouseReadings(ids: string[]) {
  if (!ids.length) return new Map();
  const data = await publication();
  if (!data) return new Map();
  const now = publicNow();
  return new Map(ids.filter(warehouseKey).map(id => {
    const row = data.local.get(id);
    return [id, shownWarehouseReading(row?.status, Date.parse(row?.checkedAt ?? ""), now)] as const;
  }));
}

export function firstTimeline(data: Pick<PublicSnapshot, "timeline">, items: Listing[], location?: string) {
  const local = items.length === 1 && items[0].key === "costco-" + warehouseItem && location && warehouseKey(location);
  const rows = items.flatMap(l => (data.timeline.get(l.key) ?? []).filter(row => !local || row.track !== "warehouse"));
  if (local) rows.push(...(data.timeline.get("warehouse:" + location) ?? []));
  // A private copy: a warehouse page must never sort or remove another page's history.
  rows.sort((a,b) => b.first - a.first || a.listing.localeCompare(b.listing) || a.track.localeCompare(b.track) ||
    (a.warehouse ?? "").localeCompare(b.warehouse ?? ""));
  return visibleTimeline(rows);
}

export async function offerTimeline(items: Listing[], before?: number, location?: string) {
  if (!items.length) return null;
  const data = await publication();
  if (!data) return null;
  if (!before || before >= data.revisions.at) return firstTimeline(data, items, location);
  return olderTimeline(items, before, location, data.revisions.at);
}
