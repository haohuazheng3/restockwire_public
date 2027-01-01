import { retailers } from "./catalog";
import { retailerListing } from "./destination";
import { listedPrice } from "./prices";

export type RetailEvent = {
  listing: string;
  kind: "release" | "drawing" | "queue" | "preorder" | "invitation";
  scheduledOnly?: boolean;
  releaseDate?: string;
  // A dated Amazon offer: the UTC day it was read on. One event per day, see eventId().
  window?: string;
  startsAt: number | null;
  endsAt: number | null;
  price: number | null;
  url: string;
};
export type Phase = "scheduled" | "open";
export type EventSource = "calendar" | "catalog" | "amazon" | "costco";
export const drawingUrl = "https://www.walmart.com/shop/collectibles/draw";
export const queueUrl = "https://www.walmart.com/shop/collectibles/queue";
// These are event offers, not replacements for the regular stock listings.
// Deliberately exclude 21029102792 (4 packs despite its Mini Tin label).
const alternateOffers = new Map<string, { regular: string; variant?: string }>([
  ["18710966734", { regular: "19629303589" }],
  ["20671207153", { regular: "21000300041" }],
  ["20623912227", { regular: "20843972501", variant: "1 of 10 at random" }],
  ["20887353294", { regular: "20754568004", variant: "Day or Night · 1 at random" }],
  ["20874702667", { regular: "20724308586", variant: "Sylveon or Greninja · 1 at random" }],
  // Prismatic Evolutions ETB as the drawing page lists it (read 2026-12-28, $69.00, Walmart.com).
  ["18170913799", { regular: "13816151308" }],
  // Black Bolt Booster Bundle as the drawing page lists it (read 2026-12-30, $39.98, Walmart.com).
  ["21846565041", { regular: "16484003729" }],
]);

// A preorder is one lasting event per listing. Amazon's dated offers open for minutes and come back,
// so each UTC day gets its own id: a member hears of the listing again, once a day at most.
export function eventId(e: RetailEvent) {
  const span = e.kind === "queue" ? e.startsAt : (e.endsAt ?? (e.window ? "dated-" + e.window : "ongoing"));
  return [e.listing, e.kind, span].join(":");
}

export function walmartListing(sku: string) {
  if (!/^\d{8,14}$/.test(sku)) return;
  return retailerListing("walmart-" + (alternateOffers.get(sku)?.regular ?? sku));
}
export function walmartEventUrl(kind: "queue" | "drawing", sku: string) {
  // The fragment retains the exact item number in storage. All drawing clicks
  // lead to the public entry directory regardless of the product's retail URL.
  if (kind === "drawing") return drawingUrl + (alternateOffers.has(sku) ? "#item-" + sku : "");
  return "https://www.walmart.com/ip/" + sku;
}
export function walmartEventSku(e: RetailEvent) {
  if (e.kind !== "drawing" && e.kind !== "queue") return;
  const sku = e.url === drawingUrl ? retailerListing(e.listing)?.sku : e.url.match(/\d+$/)?.[0];
  if (sku && walmartListing(sku)?.key === e.listing && walmartEventUrl(e.kind, sku) === e.url) return sku;
}
export function walmartVariant(e: RetailEvent) {
  const sku = walmartEventSku(e);
  return sku ? alternateOffers.get(sku)?.variant : undefined;
}
export const noticesPath = "/pokemon/us/releases";
export const eventNames = {
  drawing: "Drawing",
  invitation: "Request an invitation",
  preorder: "Preorder",
  release: "Scheduled release",
  queue: "Queue",
} as const;

const date = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});
export const easternTime = (ms: number) => date.format(ms);
export function eventWindow(e: RetailEvent) {
  if (e.kind === "queue" && e.startsAt && e.listing.startsWith("costco-")) return "Waiting room seen " + easternTime(e.startsAt);
  if (e.kind === "queue" && e.startsAt) return "Drop " + easternTime(e.startsAt);
  if (e.startsAt && e.endsAt) return easternTime(e.startsAt) + " – " + easternTime(e.endsAt);
  if (e.startsAt) return "Starts " + easternTime(e.startsAt);
  if (e.endsAt) return "Ends " + easternTime(e.endsAt);
  return "Check eligibility at the retailer";
}

// Restrict clicks to vetted retailer destinations even when reading from the DB.
export function eventAllowed(e: RetailEvent, source: EventSource, now: number) {
  const l = retailerListing(e.listing);
  if (!l || (e.price !== null && (!Number.isSafeInteger(e.price) || e.price <= 0 || e.price > 999999))) return false;
  if (e.endsAt !== null && (!Number.isSafeInteger(e.endsAt) || e.endsAt <= now)) return false;
  if (e.startsAt !== null && (!Number.isSafeInteger(e.startsAt) || (e.endsAt && e.startsAt >= e.endsAt))) return false;
  // No active retailer supplies a verified release date. Reject stale dated offers.
  if (e.releaseDate !== undefined) return false;
  if (source === "costco")
    return l.store === "costco" && e.kind === "queue" && !!e.startsAt && e.startsAt <= now &&
      e.startsAt > now - 60_000 && e.endsAt === null && !e.scheduledOnly && e.url === l.url && e.price === null;
  if (source === "calendar")
    return (
      l.store === "walmart" &&
      !!walmartEventSku(e) &&
      (e.kind === "drawing" || (e.kind === "queue" && !!e.startsAt && e.startsAt > now)) &&
      !!e.endsAt &&
      e.endsAt < now + 60 * 86400000 &&
      e.price !== null
    );
  if (e.url !== l.url || e.startsAt !== null || e.endsAt !== null) return false;
  if (e.kind === "invitation") return l.store === "amazon";
  return source === "catalog" && e.kind === "preorder" && ["amazon", "walmart"].includes(l.store) && e.price !== null;
}

export function preorderDetail(e: RetailEvent) {
  if (!e.releaseDate) return "Check release and delivery dates";
  return (
    "Listed release date " +
    new Date(e.releaseDate).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" })
  );
}
export function eventMessage(e: RetailEvent, phase: Phase) {
  const l = retailerListing(e.listing)!;
  const variant = walmartVariant(e);
  const price = e.price ? " · $" + (e.price / 100).toFixed(2) : " · Price unavailable";
  const product = l.product.title + (variant ? " · " + variant : "");
  if (e.kind === "drawing" && e.scheduledOnly) return {
    title: "Scheduled drawing · " + product,
    body: retailers[l.store] + price + " · " + eventWindow(e),
    action: "Check drawing",
    note: "Walmart announced this entry window. Check whether entries are open before signing in.",
    link: drawingUrl,
  };
  if (e.kind === "queue" && l.store === "costco") return {
    title: "Costco waiting room · " + product,
    body: "Item " + l.sku + (listedPrice(l.product.id) ? " · Last listed at " + listedPrice(l.product.id) : "") + " · " + eventWindow(e),
    action: "Check Costco",
    note: "Check the item page and join if prompted. An open waiting room does not guarantee stock or a purchase.",
    link: l.url,
  };
  if (e.kind === "queue") return {
    title: (phase === "scheduled" ? "Upcoming queue" : "Queue soon") + " · " + product,
    body: retailers[l.store] + price + " · " + eventWindow(e),
    action: "View product",
    note: "Sign in at Walmart and join the queue when prompted. A spot and a purchase are not guaranteed.",
    link: e.url,
  };
  const label = e.kind === "drawing" ? (phase === "scheduled" ? "Upcoming drawing" : "Drawing window") : eventNames[e.kind];
  const details =
    e.kind === "drawing"
      ? phase === "scheduled"
        ? eventWindow(e)
        : "Ends " + easternTime(e.endsAt!)
      : e.kind === "invitation"
        ? "Request access at Amazon"
        : preorderDetail(e);
  return {
    title: label + " · " + product,
    body: retailers[l.store] + price + " · " + details,
    action: e.kind === "drawing" ? "View drawing" : e.kind === "invitation" ? "View invitation details" : "View preorder",
    note:
      e.kind === "drawing"
        ? "Sign in and enter at Walmart. Selection is random. This alert does not enter you or reserve an item."
        : e.kind === "invitation"
          ? "Requesting an invitation does not guarantee an offer."
          : "Check the retailer’s preorder terms before placing an order.",
    link: e.kind === "drawing" ? drawingUrl : e.url,
  };
}
