/**
 * A PS5 member's restock modules (components/account/RestockInsights): the restocks on the public record that their
 * own alert rules cover (their consoles, retailers, ways to buy, stores and price limits), one row per retailer.
 */
import { restocksFrom, shapes, type Guide, type Insights, type Step } from "@/lib/memberRestocks";
import { byKey, sellers, shopNames, type Plan, type Seller } from "./catalog";
import { retailerPath } from "./paths";
import { placeByKey } from "./places";
import { matches, type Rules } from "./rules";
import { positive, type Reading } from "./signals";
import { snapshot } from "./snapshot";
import { publicHistory } from "./store";

/** Three things to have done before the alert, per retailer; the retailer's full guide says the rest. */
export const ready: Record<Seller, Step[]> = {
  "playstation-direct": [
    { title: "Sign in now", hint: "US shipping address saved" },
    { title: "Pick the exact edition", hint: "Digital and Pro have no disc drive" },
    { title: "Check the order limit", hint: "on the product page" },
  ],
  gamestop: [
    { title: "Sign in now", hint: "card and address saved" },
    { title: "Select New", hint: "pre-owned is a separate item" },
    { title: "Check the subtotal", hint: "before trade-in credit or warranties" },
  ],
  target: [
    { title: "Sign in now", hint: "card and address saved" },
    { title: "Choose Shipping", hint: "or Pickup at that exact store" },
    { title: "Pickup: wait for the ready notice", hint: "before you go" },
  ],
  amazon: [
    { title: "Sign in now", hint: "new condition selected" },
    { title: "Read “Sold by”", hint: "another seller sets its own price" },
    { title: "Recheck the seller", hint: "in your cart" },
  ],
  walmart: [
    { title: "Sign in now", hint: "choose Shipping" },
    { title: "Check seller and condition", hint: "a fulfillment label names no seller" },
    { title: "Remove add-ons", hint: "protection plans, accessories" },
  ],
  "best-buy": [
    { title: "Sign in now", hint: "delivery ZIP confirmed" },
    { title: "Queue: stay in that tab", hint: "complete any verification" },
    { title: "Check shipping and total", hint: "an order number is the proof" },
  ],
  costco: [
    { title: "Membership ready", hint: "check the bundle contents" },
    { title: "Copy the item number", hint: "bundles have similar names" },
    { title: "Call the warehouse", hint: "ask for stock and the price" },
  ],
};

const names: Record<string, string> = {
  ...shopNames,
  "target:pickup": "Target pickup",
  "costco:in-store": "Costco in store",
};
/** The row a reading belongs to: its retailer, apart for store pickup and warehouse stock. */
const rowOf = (r: Reading) => {
  const shop = byKey.get(r.key)?.shop;
  return shop && (r.route === "pickup" || r.route === "in-store" ? shop + ":" + r.route : shop);
};

/** Pure: the modules for these rules from a list of history rows (`since`: where that list begins). */
export function ps5InsightsFrom(rules: Rules, usd: Plan, rows: Reading[], now: number): Insights {
  const marks = restocksFrom(rows, positive, (r) => matches(rules, usd, r), rowOf);
  const watched = sellers.filter(
    (s) => rules.shops.includes(s) && (s !== "costco" || rules.routes.includes("in-store")),
  );
  const guides: Guide[] = watched.map((s) => ({ shop: s, name: shopNames[s], steps: ready[s], href: retailerPath(s) }));
  return {
    at: now,
    shapes: shapes(marks, names),
    guides,
    since: rows.length ? rows.reduce((t, r) => Math.min(t, r.observed), Infinity) : null,
  };
}

export async function ps5Insights(rules: Rules, usd: Plan): Promise<Insights> {
  const stores = rules.stores.flatMap((key) => placeByKey.get(key)?.id ?? []);
  const [snap, local] = await Promise.all([
    snapshot(),
    stores.length ? publicHistory({ stores }, 1500).catch(() => [] as Reading[]) : ([] as Reading[]),
  ]);
  return ps5InsightsFrom(rules, usd, [...snap.past, ...local], Date.now());
}
