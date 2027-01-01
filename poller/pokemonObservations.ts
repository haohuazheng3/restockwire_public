import { listings, retailers, type Listing } from "../src/lib/pokemon/catalog";
import {
  observedState,
  sameOffer,
  sellerName,
  validPrice,
  type Point,
  type SeenState,
} from "../src/lib/pokemon/offer";
import { matchesListingTitle } from "../src/lib/pokemon/signals";

const catalog = new Map(listings.map((l) => [l.key, l]));
type Item = {
  sku: string;
  state: string;
  publicSample?: boolean;
  verifiedDirect?: boolean;
  featured?: Item["vendor"];
  error?: string;
  control?: boolean;
  price?: number | null;
  vendor?: {
    id?: string;
    status?: string;
    fetchedAt?: number;
    title?: string;
    urlSku?: string;
    amount?: number;
    currency?: string;
    seller?: string;
    asin?: string;
    inStock?: boolean;
    target?: { tcin?: string };
    buybox?: { availabilityType?: string };
    walmart?: { usItemId?: string; thirdPartySeller?: boolean; preOrder?: boolean; onlineAvailable?: boolean };
  };
  event?: { kind?: string; startsAt?: number; endsAt?: number; price?: number | null };
};
export type RecordedPoll = {
  v: number;
  start: number;
  ms: number;
  store: string;
  source: string;
  status?: number;
  saved?: boolean;
  retest?: boolean;
  error?: string;
  items: Item[];
  evidence?: {
    isAvailable?: boolean;
    itemNumber?: string;
    integrations?: number;
  };
};
const catalogStates = new Set([
  "available",
  "unavailable",
  "store",
  "marketplace",
  "no_offer",
  "unverified",
  "preorder",
  "invitation",
  "drawing",
]);
function time(value?: number) {
  return value && Number.isSafeInteger(value) && value > 0 && value < 4102444800000 ? value : null;
}
function base(l: Listing, state: string, at: number): Point {
  return {
    listing: l.key,
    track: "listing",
    first: at,
    last: at,
    route:
      state === "store" || state === "preorder" || state === "invitation" || state === "drawing" ? state : "shipping",
    state: Object.hasOwn(observedState, state) ? (state as SeenState) : "unverified",
    merchant: state === "marketplace" ? "marketplace" : "unspecified",
    seller: null,
    cents: null,
    starts: null,
    ends: null,
  };
}

// Before the detailed archive there were two public sources: price-less
// state readings and occasional public_sample snapshots. Keep the former
// on a separate track so they cannot invent or overwrite an asking price.
export function earlyPoint(key: string, at: number, state: string, price?: number | null) {
  const l = catalog.get(key);
  if (!l || !catalogStates.has(state) || !time(at) || at > Date.now()) return;
  const p = base(l, state, at);
  if (price === undefined) p.track = "signal";
  else p.cents = validPrice(price);
  if (
    l.store === "costco" ||
    (["walmart", "amazon"].includes(l.store) && (state === "available" || state === "preorder"))
  ) {
    p.merchant = "direct";
    p.seller = retailers[l.store];
  }
  return p;
}

function quote(p: RecordedPoll, item: Item, at: number): Point | undefined {
  const l = catalog.get(p.store + "-" + item.sku);
  if (!l || item.control) return;
  // The multi-seller endpoint can identify a direct price, never a confirmed
  // return. The subsequent buyability check reuses that price, so don't count
  // it twice. Confirmed stock changes come from the stock ledger.
  if (p.source === "amazon-offers") {
    const v = item.vendor;
    const cents = validPrice(item.price);
    if (l.store !== "amazon" || item.verifiedDirect !== true || item.state !== "candidate" || item.error ||
      !cents || v?.asin !== l.sku || v.id !== l.sku || v.status !== "ok" || v.seller !== "Amazon.com" ||
      v.currency !== "USD" || typeof v.amount !== "number" || Math.round(v.amount * 100) !== cents ||
      !v.fetchedAt || v.fetchedAt < p.start - 250 || v.fetchedAt > at + 250 || at - v.fetchedAt > 20_000) return;
    return { ...base(l, "listed", at), track: "signal", cents, merchant: "direct", seller: "Amazon.com" };
  }
  // Accelerated observations must be explicitly tagged and saved. Never
  // promote an unmarked legacy sample, recovery probe or control.
  if (["scrapely", "costco-online"].includes(p.source) && item.publicSample !== true &&
    !(p.source !== "costco-online" && item.publicSample === false && p.saved === true)) return;
  const row = base(l, item.state, at);
  const v = item.vendor,
    e = p.evidence;
  switch (p.source) {
    case "walmart-queue":
    case "walmart-drawing": {
      const kind = p.source === "walmart-queue" ? "queue" : "drawing";
      if (l.store !== "walmart" || item.error || (item.state !== "ended" && item.event?.kind !== kind)) return;
      row.route = row.track = kind;
      row.state =
        item.state === "ended" ? "ended" : kind === "drawing" && item.state === "drawing" ? "drawing" : "scheduled";
      row.starts = time(item.event?.startsAt);
      row.ends = time(item.event?.endsAt);
      row.cents = validPrice(item.price);
      return row;
    }
    case "costco-online":
      if (
        l.store !== "costco" ||
        item.error ||
        e?.itemNumber !== l.sku ||
        typeof e.isAvailable !== "boolean" ||
        item.state !== (e.isAvailable ? "available" : "unavailable")
      )
        return;
      row.merchant = "direct";
      row.seller = "Costco";
      return row;
    case "amazon-invitation":
      if (l.store !== "amazon" || item.error || !["invitation", "no_invitation"].includes(item.state)) return;
      row.route = row.track = "invitation";
      row.cents = validPrice(item.price);
      return row;
    case "scrapely": {
      if (!["target", "walmart", "amazon"].includes(l.store) || !v || v.id !== l.sku) return;
      if (item.error === "not_found" && v.status === "not_found") {
        row.state = "not_listed";
        return row;
      }
      // The worker has already rejected conflicting titles, IDs and stale
      // responses. Missing purchase fields still allow a labeled quote.
      if (
        (item.error && item.error !== "offer_fields") ||
        v.status !== "ok" ||
        !v.fetchedAt ||
        v.fetchedAt < p.start - 250 ||
        v.fetchedAt > at + 250 ||
        at - v.fetchedAt > 20000 ||
        (v.urlSku && v.urlSku !== l.sku) ||
        !v.title ||
        !matchesListingTitle(l, v.title) ||
        (l.store === "walmart" && v.walmart?.usItemId && v.walmart.usItemId !== l.sku) ||
        (l.store === "target" && v.target?.tcin !== l.sku) ||
        (l.store === "amazon" && v.asin !== l.sku)
      )
        return;
      row.seller = sellerName(v.seller);
      const own = row.seller?.toLowerCase().replace(/\.com$/, "") === l.store;
      if (v.walmart?.thirdPartySeller === true || row.state === "marketplace" || (row.seller && !own))
        row.merchant = "marketplace";
      else if (own || v.walmart?.thirdPartySeller === false) row.merchant = "direct";
      if (v.currency === "USD" && typeof v.amount === "number") row.cents = validPrice(Math.round(v.amount * 100));
      if (!catalogStates.has(item.state)) {
        if (!row.cents && !row.seller) return;
        row.state = "unverified";
      }
      if (v.walmart?.preOrder || /^pre[_-]?order$/i.test(v.buybox?.availabilityType ?? "")) row.route = "preorder";
      if (row.state === "marketplace" && (v.inStock === false || v.walmart?.onlineAvailable === false))
        row.state = "unavailable";
      return row;
    }
  }
}

export type SourceCheck = { source: string; first: number; last: number };
export class OfferBatch {
  runs = new Map<string, Point[]>();
  checks = new Map<string, SourceCheck>();
  add(point: Point | undefined) {
    if (!point) return;
    const key = point.listing + "/" + point.track;
    const items = this.runs.get(key) ?? [];
    const prev = items.at(-1);
    if (prev && prev.last <= point.first && sameOffer(prev, point)) prev.last = point.last;
    else items.push(point);
    this.runs.set(key, items);
  }
  record(p: RecordedPoll, now = Date.now()) {
    if (
      p.v !== 1 ||
      !Object.hasOwn(retailers, p.store) || // Older archive segments can contain retired retailers.
      (p.retest && !(p.source === "scrapely" && p.store === "amazon" && p.saved === true)) ||
      !time(p.start) ||
      !Number.isSafeInteger(p.ms) ||
      p.ms < 0 ||
      p.ms > 120000 ||
      p.status !== 200 ||
      (p.error && !["database_write", "event_write"].includes(p.error)) ||
      !Array.isArray(p.items)
    )
      return;
    const at = p.start + p.ms;
    if (at > now + 1000) return;
    if (
      (p.store === "walmart" && ["walmart-drawing", "walmart-queue"].includes(p.source)) ||
      (p.store === "costco" && p.source === "costco-queue" && Number.isInteger(p.evidence?.integrations))
    ) {
      const prev = this.checks.get(p.source);
      this.checks.set(p.source, { source: p.source, first: prev?.first ?? at, last: at });
    }
    for (const item of p.items) {
      // Hidden Amazon offers keep the actual featured seller on the main
      // listing track. The separate direct quote and stock log have their own tracks.
      if (p.store === "amazon" && p.source === "scrapely" && item.featured) {
        const v = item.featured;
        const third = v.seller && !/^amazon(\.com)?$/i.test(v.seller);
        this.add(quote(p, { ...item, vendor: v, state: third ? "marketplace" : "unverified" }, at));
      } else this.add(quote(p, item, at));
    }
  }
  // Called once per segment, with the prior tails from the same DB transaction.
  merge(tails: Point[] = []) {
    const prev = new Map(tails.map((r) => [r.listing + "/" + r.track, r]));
    const merged: Point[] = [];
    for (const [key, items] of this.runs) {
      let last = prev.get(key);
      for (const item of items.sort((a, b) => a.first - b.first)) {
        if (last && item.last <= last.last) continue;
        if (last && sameOffer(last, item)) {
          if (last !== merged.at(-1)) merged.push((last = { ...last }));
          last.last = item.last;
        } else {
          merged.push((last = { ...item }));
        }
      }
    }
    return merged;
  }
}
