import type { Listing, Retailer } from "./catalog";

// Shared default for regular stock samples.
export const normalMs = 30_000;
// Watched and unwatched Amazon listings share the main and discovery clocks.
// A qualifying first-party offer can schedule one separate verification.
export const amazonMainMs = 60_000;
export const amazonDiscoveryMs = 120_000;
export const amazonConfirmMs = 5_000;
export const amazonContinuityMs = 90_000;
// While the backup source answers for Amazon, every listing shares this pace,
// watched or not (the owner, 2026-12-31).
export const amazonBackupMs = 150_000;
// Two reads of one Amazon listing count as one unbroken watch when they are this close.
// 90 seconds fits the main vendor's minute pace. While the backup source reads at its own
// pace the worker widens it, so a restock still has a confirmed sold-out reading before it.
// Only the worker sets it. Pages keep the 90 seconds.
let amazonWindow = amazonContinuityMs;
export const amazonWindowMs = () => amazonWindow;
export function setAmazonPace(ms?: number) {
  amazonWindow = ms ? Math.max(amazonContinuityMs, 2 * ms + 60_000) : amazonContinuityMs;
}
// Costco uses one fixed direct schedule. Public snapshots still use normalMs.
export const costcoOnlineMs = 15_000;
export const costcoWarehouseSweepMs = 20 * 60_000;
export const costcoQueueMs = 30_000;
// Listings of these retailers go to the vendor. Costco is never a vendor job.
// Walmart listings left on 2026-12-31 (the owner): a month of records showed
// no restock sold by Walmart on a tracked product. Walmart drawings and queues
// come from the calendar loops, which make no vendor request.
export const vendorStores: ReadonlySet<Retailer> = new Set<Retailer>(["amazon", "target"]);
const cadences = {
  // Paid Target checks: 5 seconds (the owner, 2026-12-30; 3 seconds before).
  target: { normalMs, watchedMs: 5_000 },
  amazon: { normalMs: amazonMainMs, watchedMs: amazonMainMs },
  walmart: { normalMs, watchedMs: 15_000 },
  costco: { normalMs: costcoOnlineMs, watchedMs: costcoOnlineMs },
} satisfies Record<Retailer, { normalMs: number; watchedMs: number }>;

export const watchedMs = Math.min(...Object.values(cadences).map(c => c.watchedMs));
export const selectionRefreshMs = watchedMs;
export function stockCadence(store: Retailer) {
  return cadences[store];
}

// One schedule per retailer SKU, regardless of the number of paying watchers.
export function dueListings(all: Listing[], paid: Set<string>, last: Map<string, number>, busy: Set<string>, now: number) {
  function deadline(l: Listing) {
    const since = last.get(l.key);
    const cadence = stockCadence(l.store);
    return since === undefined ? -Infinity : since + (paid.has(l.key) ? cadence.watchedMs : cadence.normalMs);
  }
  // Earlier deadlines take precedence so a backlog of watched listings
  // cannot starve the regular checks or vice versa.
  return all
    .filter((l) => !busy.has(l.key) && deadline(l) <= now)
    .sort((a, b) => deadline(a) - deadline(b) || Number(paid.has(b.key)) - Number(paid.has(a.key)));
}
