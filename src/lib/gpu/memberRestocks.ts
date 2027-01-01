/**
 * A graphics card member's restock modules (components/account/RestockInsights): the restocks on the public record
 * that their own alert rules cover (their cards, retailers and price limits), one row per retailer.
 */
import { restocksFrom, shapes, type Guide, type Insights, type Step } from "@/lib/memberRestocks";
import { byKey } from "./listings";
import { sellers, shopNames, type Plan, type Seller } from "./catalog";
import { matches } from "./match";
import { retailerPath } from "./paths";
import type { Rules } from "./rules";
import { positive, type Reading } from "./signals";
import { snapshot } from "./snapshot";

const own: Step[] = [
  { title: "Match the full model name", hint: "OC, color and cooler have separate pages" },
  { title: "Add it to the cart", hint: "US address" },
  { title: "Review the total", hint: "before paying" },
];
/** Three things to have done before the alert, per retailer; the retailer's full guide says the rest. */
export const ready: Record<Seller, Step[]> = {
  "best-buy": [
    { title: "Sign in now", hint: "delivery ZIP confirmed" },
    { title: "Queue: stay in that tab", hint: "complete any verification" },
    { title: "Check model, price, shipping", hint: "an order number is the proof" },
  ],
  newegg: [
    { title: "Match the full model name", hint: "OC, color and cooler differ" },
    { title: "Check “Sold by”", hint: "any name but Newegg is a marketplace shop" },
    { title: "Skip combos", hint: "review the cart total" },
  ],
  amazon: [
    { title: "Keep the condition on New", hint: "match the ASIN" },
    { title: "Read “Sold by”", hint: "another seller sets its own price" },
    { title: "Check the delivery date", hint: "a dated offer ships later" },
  ],
  walmart: [
    { title: "Sign in now", hint: "choose Shipping" },
    { title: "Check seller and condition", hint: "a fulfillment label names no seller" },
    { title: "Remove add-ons", hint: "protection plans" },
  ],
  "asus-store": own,
  "zotac-store": own,
};

/** Pure: the modules for these rules from a list of history rows. */
export function gpuInsightsFrom(rules: Rules, usd: Plan, rows: Reading[], now: number): Insights {
  const marks = restocksFrom(
    rows,
    positive,
    (r) => matches(rules, usd, r),
    (r) => byKey.get(r.key)?.shop,
  );
  const guides: Guide[] = sellers
    .filter((s) => rules.shops.includes(s))
    .map((s) => ({ shop: s, name: shopNames[s], steps: ready[s], href: retailerPath(s) }));
  return {
    at: now,
    shapes: shapes(marks, shopNames),
    guides,
    since: rows.length ? rows.reduce((t, r) => Math.min(t, r.observed), Infinity) : null,
  };
}

export async function gpuInsights(rules: Rules, usd: Plan): Promise<Insights> {
  return gpuInsightsFrom(rules, usd, (await snapshot()).past, Date.now());
}
