import { blockedOrder } from "./signals";

// Scrapely US /v1/offers and /v1/offers/check. The latter can say "buyable"
// for backorders and preorders, so it may only confirm a vetted offer.
export type AmazonCandidate = {
  state: "candidate";
  asin: string;
  offerListingId: string;
  price: number; // USD cents, excluding tax and shipping
  fetchedAt: number;
  isBuybox: boolean;
  observedCount: number;
  availability?: string;
  delivery?: string;
};
export type AmazonOfferResult =
  | AmazonCandidate
  | { state: "no_offer" | "unverified" | "unknown"; observedCount: number };

type Row = Record<string, unknown>;
function object(value: unknown): value is Row {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// Neither row order nor the last occurrence of a duplicate is authoritative.
function byAsin(payload: unknown) {
  const rows = new Map<string, Row | undefined>();
  if (!object(payload) || payload.platform !== "amazon" || payload.marketplace !== "us" || !Array.isArray(payload.results))
    return rows;
  for (const row of payload.results) {
    if (!object(row) || typeof row.asin !== "string") continue;
    rows.set(row.asin, rows.has(row.asin) ? undefined : row);
  }
  return rows;
}

function readAt(row: Row, start: number, now: number) {
  if (row.status !== "ok" || typeof row.fetchedAt !== "string" || start > now || !Number.isFinite(start + now)) return;
  const at = Date.parse(row.fetchedAt);
  if (Number.isFinite(at) && at >= start - 250 && at <= now + 250 && now - at <= 20_000) return at;
}

// A normal Amazon offer may omit availability but show a delivery promise.
// A release date, "free shipping" alone or a distant date is insufficient.
function nearDelivery(text: string, now: number) {
  const promise = /\bdelivery (?:by )?(.+)$/i.exec(text)?.[1];
  if (!promise) return false;
  const today = new Date(now);
  const start = today.setUTCHours(0, 0, 0, 0);
  function parseDate(line: string, fallbackMonth = -1) {
    const relative = /^(today|tomorrow)\b/i.exec(line);
    if (relative) {
      const days = relative[1].toLowerCase() === "today" ? 0 : 1;
      return { days, month: -1, rest: line.slice(relative[0].length) };
    }
    const date = /^(?:(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)\w*,? )?(?:([a-z]{3,9}) )?(\d{1,2})(?:st|nd|rd|th)?\b(?:,? (\d{4})\b)?/i.exec(line);
    if (!date) return;
    const month = date[1] ? "jan feb mar apr may jun jul aug sep oct nov dec".split(" ").indexOf(date[1].slice(0, 3).toLowerCase()) : fallbackMonth;
    if (month < 0) return;
    const year = date[3] ? Number(date[3]) : today.getUTCFullYear() + Number(today.getUTCMonth() === 11 && month === 0);
    const arrival = new Date(Date.UTC(year, month, Number(date[2])));
    const days = (arrival.getTime() - start) / 86_400_000;
    if (arrival.getUTCMonth() === month && days >= 0 && days <= 10) return { days, month, rest: line.slice(date[0].length) };
  }
  const first = parseDate(promise);
  if (!first) return false;
  // A short lower bound alone does not establish a near delivery window.
  const separator = /^\s*(?:-|to\b|through\b)\s*/i;
  if (!separator.test(first.rest)) return true;
  const last = parseDate(first.rest.replace(separator, ""), first.month);
  return !!last && last.days >= first.days && !separator.test(last.rest);
}

function normalizedText(value: string) {
  return value.replace(/[‐‑‒–—−]/g, "-").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
}

const amazonSeller = "ATVPDKIKX0DER";
const amazonName = /^amazon(?:\.com)?$/i;
function candidate(offer: Row, row: Row, asin: string, fetchedAt: number, observedCount: number): AmazonCandidate | undefined {
  const { offerListingId, price, availability, delivery, fulfillment, seller } = offer;
  if (!object(seller) || seller.id !== amazonSeller || typeof seller.name !== "string" || !amazonName.test(seller.name.trim())) return;
  if (typeof offerListingId !== "string" || !offerListingId.trim() || offerListingId.trim() !== offerListingId) return;
  if (offer.condition !== "new" || offer.currency !== "USD" || typeof price !== "number" ||
      !Number.isFinite(price) || price < 0.01 || price >= 10000 || Math.round(price * 100) / 100 !== price) return;
  if (offer.priceDisplay != null && (typeof offer.priceDisplay !== "string" ||
      offer.priceDisplay.trim().replaceAll(",", "") !== "$" + price.toFixed(2))) return;
  if (offer.asin != null && offer.asin !== asin) return;
  if (fulfillment != null && (!object(fulfillment) || (fulfillment.isFba != null && fulfillment.isFba !== true) ||
      (fulfillment.fulfillerName != null && (typeof fulfillment.fulfillerName !== "string" ||
      !amazonName.test(fulfillment.fulfillerName.trim()))))) return;
  if (offer.isBuybox != null && typeof offer.isBuybox !== "boolean") return;
  const isBuybox = row.buyboxOfferListingId === offerListingId;
  if (row.buyboxOfferListingId && offer.isBuybox != null && offer.isBuybox !== isBuybox) return;
  if ((offer.inStock != null && offer.inStock !== true) || (offer.buyable != null && offer.buyable !== true) ||
      offer.preOrder || offer.preorder || offer.isPreorder || offer.isPreOrder || offer.invitation ||
      (offer.availabilityType != null && !["IN_STOCK", "IN_STOCK_SCARCE", "LIMITED_STOCK", "AVAILABLE"].some(t => t === offer.availabilityType)))
    return;
  if ((availability != null && typeof availability !== "string") || (delivery != null && typeof delivery !== "string")) return;
  const stock = availability ? normalizedText(availability) : undefined;
  const shipping = delivery ? normalizedText(delivery) : undefined;
  const evidence = [stock, shipping].filter(Boolean).join(" ");
  if (blockedOrder({ id: asin, status: "ok", availability: { message: evidence } }) ||
      /\b(?:release[ds]?|backordered|sold separately|not deliverable|no delivery|prime[- ](?:members? )?(?:exclusive|only)|only for prime)\b/i.test(evidence) ||
      /\b(?:cannot|can not|can't|unable to|won't|will not) (?:be )?(?:deliver(?:ed)?|ship(?:ped)?)\b/i.test(evidence) ||
      /\b(?:delivery|shipping) (?:is )?not (?:possible|supported|offered)\b/i.test(evidence)) return;
  if (stock) {
    // The Lite feed marks the short 1–2 day dispatch promise IN_STOCK.
    // Do not extend that equivalence to a future date or longer lead time.
    if (!/^(?:in stock|only [1-9]\d* left in stock(?:\s*-\s*order soon)?|available to ship in (?:1\s*-\s*2 days|1 day|2 days))[.!]?$/i.test(stock)) return;
  } else if (!shipping || !nearDelivery(shipping, fetchedAt)) return;
  return { state: "candidate", asin, offerListingId, price: Math.round(price * 100), fetchedAt,
    observedCount, isBuybox: offer.isBuybox === true || isBuybox, availability: stock, delivery: shipping };
}

function parseRow(row: Row | undefined, asin: string, start: number, now: number): AmazonOfferResult {
  const unknown = { state: "unknown", observedCount: 0 } as const;
  if (!row || row.id !== asin || !Array.isArray(row.offers)) return unknown;
  const fetchedAt = readAt(row, start, now);
  const observedCount = row.offers.length;
  if (fetchedAt == null || observedCount > 31) return unknown;
  const unverified = { state: "unverified", observedCount } as const;
  if (row.totalOffers != null && (typeof row.totalOffers !== "number" || !Number.isSafeInteger(row.totalOffers) ||
      row.totalOffers < observedCount)) return unverified;
  let found: AmazonCandidate | undefined;
  let complete = row.totalOffers === observedCount && observedCount < 31;
  const ids = new Set<string>();
  for (const offer of row.offers) {
    if (!object(offer) || !object(offer.seller)) return unverified;
    const sellerId = typeof offer.seller.id === "string" && offer.seller.id.trim();
    const name = typeof offer.seller.name === "string" && offer.seller.name.trim();
    const id = typeof offer.offerListingId === "string" && offer.offerListingId.trim();
    // Missing metadata on a known reseller cannot cancel a distinct Amazon
    // offer. It does prevent a negative result from rearming an alert.
    if (sellerId !== amazonSeller && (!name || !amazonName.test(name))) {
      if (!sellerId && !name) return unverified;
      if (id && id === found?.offerListingId) return unverified;
      if (!sellerId || !name || !id || ids.has(id)) complete = false;
      if (id) ids.add(id);
      continue;
    }
    if (found || !id || ids.has(id)) return unverified;
    found = candidate(offer, row, asin, fetchedAt, observedCount);
    if (!found) return unverified;
  }
  // "no_offer" means no first-party offer in this response. A capped list
  // does not establish that previously observed direct stock is gone.
  if (found) return found;
  return complete ? { state: "no_offer", observedCount } : unverified;
}

export function parseAmazonOffers(payload: unknown, requested: readonly string[], start: number, now: number) {
  const rows = byAsin(payload);
  const parsed = new Map<string, AmazonOfferResult>();
  for (const asin of requested) parsed.set(asin, parseRow(rows.get(asin), asin, start, now));
  return parsed;
}

export function amazonCheckResults(payload: unknown, candidates: readonly AmazonCandidate[], start: number, now: number) {
  const rows = byAsin(payload);
  const results = new Map<string, boolean>();
  for (const offer of candidates) {
    const row = rows.get(offer.asin);
    if (!row || row.id !== offer.offerListingId || row.offerListingId !== offer.offerListingId || typeof row.buyable !== "boolean") continue;
    const at = readAt(row, start, now);
    if (at != null && at >= offer.fetchedAt - 250 && now - offer.fetchedAt <= 20_000) results.set(offer.asin, row.buyable);
  }
  return results;
}
