import type { Listing } from "./listings";

// What Costco says about one gold listing. Stock comes from the answer Costco's own product page asks for
// ("can this item be added to the cart online"), the price from Costco's product data.
export const states = ["available", "sold-out", "unavailable", "unknown"] as const;
export type State = (typeof states)[number];
export const positive = (s: State) => s === "available";
export type Reading = {
  key: string;
  state: State;
  /** Costco's price in cents, as last read. */
  price: number | null;
  /** When Costco answered. */
  observed: number;
  /** The listing was in the continuous rotation at that time. */
  hot: boolean;
  /** When the price last changed between two readings. 0 while no change has been seen. */
  moved: number;
  /** When it was last read as in stock. 0 while it never was. */
  seen: number;
};
export function reading(l: Listing, observed: number, state: State = "unknown", price: number | null = null): Reading {
  return { key: l.key, state, price, observed, hot: l.seed, moved: 0, seen: state === "available" ? observed : 0 };
}
/** A state Costco gave: the listing is known, whether or not it can be bought. */
export const known = (r: Reading) => r.state !== "unknown";
export const sameSignal = (a: Reading, b: Reading) => a.key === b.key && a.state === b.state && a.price === b.price;

const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
/**
 * The state in one stock answer. "No Data Found" is a listing Costco no longer has. An answer without a fulfilment
 * centre comes from a wrong client setting and says "false" for every item: it is no reading at all.
 */
export function stockOf(body: string, sku: string): State {
  let j: unknown;
  try {
    j = JSON.parse(body);
  } catch {
    return "unknown";
  }
  if (!record(j) || String(j.itemNumber ?? "") !== sku || !record(j.errorParam)) return "unknown";
  const reason = j.errorParam.Reason;
  if (typeof reason === "string" && reason.trim().toLowerCase() === "no data found") return "unavailable";
  if (
    Object.keys(j.errorParam).length ||
    j.error ||
    j.errors ||
    typeof j.isAvailable !== "boolean" ||
    typeof j.ffmCenter !== "string" ||
    !/^[1-9]\d*$/.test(j.ffmCenter)
  )
    return "unknown";
  return j.isAvailable ? "available" : "sold-out";
}
export const lowestCents = 5000;
export const highestCents = 100_000_000;
/** Item number to price in cents, from one answer of Costco's product data. Items without a sane price are left out. */
export function pricesOf(body: string): Map<string, number> {
  const out = new Map<string, number>();
  let j: unknown;
  try {
    j = JSON.parse(body);
  } catch {
    return out;
  }
  const rows = record(j) && record(j.data) && record(j.data.products) ? j.data.products.catalogData : undefined;
  if (!Array.isArray(rows)) return out;
  for (const row of rows) {
    if (!record(row) || !record(row.priceData)) continue;
    const sku = String(row.itemNumber ?? ""),
      raw = row.priceData.price;
    const cents = typeof raw === "string" || typeof raw === "number" ? Math.round(Number(raw) * 100) : NaN;
    if (/^\d{5,10}$/.test(sku) && Number.isSafeInteger(cents) && cents >= lowestCents && cents <= highestCents)
      out.set(sku, cents);
  }
  return out;
}
/** True when the answer has the shape of Costco's product data, whatever it lists. */
export function productAnswer(body: string) {
  try {
    const j: unknown = JSON.parse(body);
    return record(j) && record(j.data) && record(j.data.products) && Array.isArray(j.data.products.catalogData);
  } catch {
    return false;
  }
}
