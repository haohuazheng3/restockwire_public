import { byId, type Retailer } from "./catalog";
import type { AlertRoute } from "./alertRoutes";

// Prices stay in cents throughout checkout and storage. 0 only appears in the
// compact ordered representation, where it denotes an uncapped product.
export type PriceCaps = Record<string, number>;
export type AlertOptions = {
  caps: PriceCaps;
  emailEnabled: boolean;
  nearby?: import("./local").Area | null;
  eventsEnabled?: boolean;
  excludedRetailers?: Retailer[];
  excludedRoutes?: AlertRoute[];
};
export const maxPriceCents = 999999;
export const priceText = (cents?: number) => (cents ? (cents / 100).toFixed(2) : "");

export function parsePrice(input: string) {
  const value = input.trim();
  if (!value) return undefined;
  if (!/^(?:[0-9]{1,4}(?:\.[0-9]{0,2})?|\.[0-9]{1,2})$/.test(value)) return null;
  const [dollars, fraction = ""] = value.split(".");
  const cents = Number(dollars) * 100 + Number(fraction.padEnd(2, "0"));
  return cents >= 1 && cents <= maxPriceCents ? cents : null;
}

// Costco reports online stock without a price. Bundle references are historical.
export function supportsPriceLimit(id: string) {
  return !byId.get(id)?.stores.every((store) => store === "costco");
}

export function validCaps(ids: string[], caps: PriceCaps) {
  return Object.entries(caps).every(
    ([id, cents]) => ids.includes(id) && supportsPriceLimit(id) && Number.isInteger(cents) && cents >= 1 && cents <= maxPriceCents,
  );
}

export const encodeCaps = (ids: string[], caps: PriceCaps) => ids.map((id) => caps[id] ?? 0).join(".");
export function decodeCaps(ids: string[], raw: string): PriceCaps | null {
  const fields = raw.split(".");
  if (fields.length !== ids.length || fields.some((v) => !/^(0|[1-9]\d{0,5})$/.test(v))) return null;
  return Object.fromEntries(ids.flatMap((id, i) => (fields[i] === "0" ? [] : [[id, Number(fields[i])]])));
}
