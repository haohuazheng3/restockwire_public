import { listings, type Listing } from "./catalog";
import earlyAmazon from "./amazon-dec-2026.json";
import { dayMs, forListings, median, type HistorySnapshot, type Observation } from "./history";
import { summarize, type HistoryItem, type MarketData, type TimelinePoint } from "./offerHistory";
import { productMsrp } from "./prices";

export const usd = (cents: number) => "$" + (cents / 100).toFixed(2);
export function difference(price: number, reference: number) {
  return price === reference
    ? "At MSRP"
    : usd(Math.abs(price - reference)) + (price > reference ? " above MSRP" : " below MSRP");
}

export function elapsed(ms: number, round = Math.round) {
  const sec = round(ms / 1000);
  const days = Math.floor(sec / 86400);
  const hours = Math.floor(sec / 3600) % 24;
  const mins = Math.floor(sec / 60) % 60;
  return [
    days ? days + "d" : "",
    hours ? hours + "h" : "",
    mins ? mins + "m" : "",
    sec % 60 || !sec ? (sec % 60) + "s" : "",
  ]
    .filter(Boolean)
    .join(" ");
}
export function durationRange(w: NonNullable<Observation["window"]>) {
  // Only the upper bound, the first out-of-stock reading. Printing both ends would print how far apart two
  // readings were, and no page states that.
  return "under " + elapsed(w.hi, Math.ceil);
}
export function medianRange(rows: Observation[]) {
  const windows = rows.flatMap((e) => (e.window && !e.prior ? [e.window] : []));
  const lo = median(windows.map((w) => w.lo)),
    hi = median(windows.map((w) => w.hi));
  return lo === null || hi === null ? null : durationRange({ lo, hi });
}

const cents = (v: number | null | undefined): v is number => Number.isSafeInteger(v) && v! > 0 && v! <= 999999;

// Dated public observations retained before sellout measurement began.
// Join on both ASIN and the recorded return instant, never just product.
// The following seller state cannot close a restock window.
export const historicalAmazon = earlyAmazon.flatMap((row) => {
  const l = listings.find((l) => l.key === row.listing && l.store === "amazon");
  const confirmed = Date.parse(row.confirmed),
    observed = Date.parse(row.observed),
    changed = Date.parse(row.changed);
  if (!l || !(confirmed < observed && observed < changed) || !["marketplace", "no_offer"].includes(row.following))
    return [];
  return [
    {
      l,
      confirmed,
      observed,
      changed,
      delta: observed - confirmed,
      next: row.following === "marketplace" ? "Third-party seller" : "No featured offer",
    },
  ];
});

export const pastSignal = (e: Observation) =>
  e.prior ? historicalAmazon.find((r) => r.l.key === e.l.key && r.confirmed === e.time) : undefined;

// A seller quote may have appeared while sold out. Restrict these comparisons
// to regular shipping. Never use them as the current price or a restock.
export function shippingPrices(l: Listing, data?: HistoryItem) {
  const priced =
    data?.quotes.filter(
      (q) => q.listing === l.key && q.route === "shipping" && cents(q.latest) && q.n > 0 && q.first <= q.last,
    ) ?? [];
  const market = summarize(priced.filter((q) => q.merchant === "marketplace"));
  const retailer = summarize(priced.filter((q) => q.merchant !== "marketplace"));
  const reference = productMsrp(l.product.id);
  const confirmedAt = data?.confirmed && data.confirmed > 0 ? data.confirmed : null;
  const confirmed = l.store !== "costco" && confirmedAt && cents(data?.confirmedPrice) ? data.confirmedPrice : null;
  const low = l.store !== "costco" && confirmedAt && cents(data?.confirmedLow) ? data.confirmedLow : null;
  return { market, retailer, reference, low, confirmed, confirmedAt };
}

// A full price episode can tie the sightings to a particular offer. On
// older episodes we may only know when stock was last signalled. Never
// infer a price, a continuous checkout window or a sellout at the latter time.
export function observedSpan(l: Listing, data: HistoryItem | undefined, timeline: readonly TimelinePoint[]) {
  const { confirmedAt, confirmed } = shippingPrices(l, data);
  if (!confirmedAt || !confirmed) return;
  const interval = timeline.find(
    (p) =>
      p.listing === l.key &&
      p.track === "listing" &&
      p.route === "shipping" &&
      p.state === "available" &&
      p.merchant === "direct" &&
      p.cents === confirmed &&
      p.first <= confirmedAt &&
      p.last >= confirmedAt + 1000,
  );
  const activity = data?.activity.find((a) => a.listing === l.key && a.route === "shipping" && a.mentions > 0);
  const end =
    interval?.last ??
    (activity?.positive && activity.positive >= activity.first && activity.positive <= activity.last
      ? activity.positive
      : null);
  if (!end || end < confirmedAt + 1000) return;
  return { start: confirmedAt, end, price: confirmed, delta: end - confirmedAt, sameOffer: !!interval };
}

// Compare a single named seller on the same shipping SKU. Keep ask
// changes separate from MSRP, confirmed prices and shelf readings.
export function priceSteps(l: Listing, timeline: readonly TimelinePoint[]) {
  if (l.store === "costco") return;
  type Step = { first: number; last: number; price: number; state: TimelinePoint["state"] };
  const groups = new Map<string, { seller: string | null; direct: boolean; steps: Step[] }>();
  for (const p of [...timeline].sort((a, b) => b.last - a.last)) {
    if (
      p.track !== "listing" ||
      p.listing !== l.key ||
      p.route !== "shipping" ||
      !cents(p.cents) ||
      !Number.isFinite(p.first) ||
      !Number.isFinite(p.last) ||
      p.first <= 0 ||
      p.first > p.last ||
      !["available", "unavailable", "listed", "marketplace"].includes(p.state)
    )
      continue;
    const direct = p.merchant === "direct";
    const seller = p.seller?.trim() || null;
    if (!direct && (p.merchant !== "marketplace" || !seller)) continue;
    const key = p.merchant + "/" + (seller ?? "");
    const group = groups.get(key) ?? { seller, direct, steps: [] as Step[] };
    const prev = group.steps.at(-1);
    if (prev?.price === p.cents) prev.first = Math.min(prev.first, p.first);
    else group.steps.push({ first: p.first, last: p.last, price: p.cents, state: p.state });
    groups.set(key, group);
  }
  const selected = [...groups.values()]
    .filter((g) => g.steps.length >= 2)
    .sort((a, b) => Number(b.direct) - Number(a.direct) || b.steps[0].last - a.steps[0].last)[0];
  if (!selected) return;
  const steps = selected.steps.slice(0, 5).reverse();
  return { ...selected, steps, peak: Math.max(...steps.map((s) => s.price)) };
}

export function listingEvidence(items: Listing[], history: HistorySnapshot, market: MarketData) {
  return items.map((l) => {
    const data = market?.items.get(l.key);
    const records = history
      ? forListings(history.events, [l])
          .filter((r) => r.time <= history.asOf)
          .sort((a, b) => b.time - a.time)
      : [];
    const current = records.filter((r) => !r.prior && r.time >= history!.since && r.time <= history!.asOf);
    const windows = current.filter((r) => r.window);
    const gaps = current
      .slice(1)
      .map((r, i) => current[i].time - r.time)
      .filter((ms) => ms > 0);
    return {
      l,
      data,
      ...shippingPrices(l, data),
      last: current[0],
      earlier: records.find((r) => r.prior),
      returns: current.length,
      windows,
      medianWindow: medianRange(windows),
      medianGap: median(gaps),
      week: current.filter((r) => r.time >= history!.asOf - 7 * dayMs).length,
    };
  });
}
export type Evidence = ReturnType<typeof listingEvidence>[number];

// Keep the ItemList schema and the HTML in the same order.
export function compareEvidence(a: Evidence, b: Evidence) {
  return (
    (b.last?.time ?? 0) - (a.last?.time ?? 0) ||
    (b.confirmedAt ?? b.earlier?.time ?? 0) - (a.confirmedAt ?? a.earlier?.time ?? 0) ||
    a.l.product.title.localeCompare(b.l.product.title, "en-US") ||
    a.l.key.localeCompare(b.l.key, "en-US")
  );
}

// A short history can describe individual observations. Do not turn its
// busiest timestamp into a schedule, a probability or a recommendation.
export function weeklyFacts(data: NonNullable<HistorySnapshot>, items: Listing[]) {
  const since = Math.max(data.since, data.asOf - 7 * dayMs);
  const records = forListings(data.events, items).filter((r) => !r.prior && r.time >= since && r.time <= data.asOf);
  const byProduct = new Map<
    string,
    { product: Listing["product"]; n: number; last: number; stores: Set<Listing["store"]> }
  >();
  for (const r of records) {
    const { product, store } = r.l;
    const value = byProduct.get(product.id) ?? { product, n: 0, last: 0, stores: new Set<Listing["store"]>() };
    value.n++;
    value.stores.add(store);
    value.last = Math.max(value.last, r.time);
    byProduct.set(product.id, value);
  }
  const products = [...byProduct.values()].sort(
    (a, b) => b.last - a.last || a.product.title.localeCompare(b.product.title, "en-US"),
  );
  return { since, count: records.length, productCount: products.length, products };
}
