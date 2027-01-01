import type { Retailer } from "./catalog";

export type Merchant = "direct" | "marketplace" | "unspecified";
export type Route = "shipping" | "preorder" | "store" | "invitation" | "drawing" | "queue";
export type Track = "listing" | "invitation" | "drawing" | "queue" | "signal" | "confirmed";
export const routes: Record<Retailer, readonly Route[]> = {
  walmart: ["shipping", "preorder", "queue", "drawing"],
  target: ["shipping"],
  amazon: ["shipping", "preorder", "invitation"],
  costco: ["shipping", "store", "queue"],
};
export const routeName: Record<Route, string> = {
  shipping: "Shipping",
  preorder: "Preorder",
  store: "In store",
  invitation: "Invitation",
  drawing: "Drawing",
  queue: "Queue",
};
// These are observations, not checkout decisions or delivery eligibility.
export const observedState = {
  available: "Stock signal",
  unavailable: "Sold out online",
  no_offer: "No featured offer",
  marketplace: "Third-party listing",
  store: "In-store listing",
  unverified: "Listing checked",
  invitation: "Invitation listed",
  no_invitation: "No invitation shown",
  preorder: "Preorder listed",
  drawing: "Entry listed",
  scheduled: "Announced",
  ended: "Closed",
  listed: "Price only",
  not_listed: "Not listed",
};
export type SeenState = keyof typeof observedState;
export type Point = {
  listing: string;
  track: Track;
  first: number;
  last: number;
  route: Route;
  state: SeenState;
  merchant: Merchant;
  seller: string | null;
  cents: number | null;
  starts: number | null;
  ends: number | null;
};
export function sameOffer(a: Point, b: Point) {
  return (
    a.listing === b.listing &&
    a.track === b.track &&
    a.route === b.route &&
    a.state === b.state &&
    a.merchant === b.merchant &&
    a.seller === b.seller &&
    a.cents === b.cents &&
    a.starts === b.starts &&
    a.ends === b.ends
  );
}

export function sellerName(value: unknown) {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/ +/g, " ");
  if (
    !name ||
    name.length > 120 ||
    /[<>@=?\p{C}]|:\/\/|[\w-]{32}|\b(?:bearer|token|cookie|password|authorization|api[_ -]?key|secret|sk_live|sk_test)/iu.test(
      name,
    )
  )
    return null;
  return name;
}
export function validPrice(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value < 1000000 ? value : null;
}
