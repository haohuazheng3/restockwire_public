/**
 * A gold member's restock modules (components/account/RestockInsights): the restocks on the public record in the
 * groups they picked. The record keeps no lowest price of the day, so a price limit is not applied to it.
 */
import { restocksFrom, shapes, type Insights, type Step } from "@/lib/memberRestocks";
import { byKey } from "./listings";
import { shop } from "./catalog";
import { helpRoot } from "./paths";
import type { Rules } from "./rules";
import { positive, type Reading } from "./signals";
import { snapshot } from "./snapshot";

/** Three things to have done before the alert. The guides say the rest. */
export const ready: Step[] = [
  { title: "Sign in at Costco.com", hint: "membership linked, address saved" },
  { title: "Check the limit on the listing", hint: "it is printed per membership" },
  { title: "Read the delivery terms", hint: "on the listing, before you pay" },
];
type Row = Reading & { route: string; store: string };
/** Pure: the modules for these rules from a list of history rows. */
export function goldInsightsFrom(rules: Rules, rows: Reading[], now: number): Insights {
  const marks = restocksFrom<Row>(
    rows.map((r) => ({ ...r, route: "online", store: "" })),
    positive,
    (r) => {
      const l = byKey.get(r.key);
      return !!l && rules.groups.includes(l.group);
    },
    () => "costco",
  );
  return {
    at: now,
    shapes: shapes(marks, { costco: shop }),
    guides: [{ shop: "costco", name: shop, steps: ready, href: helpRoot + "/purchase-limits" }],
    since: rows.length ? rows.reduce((t, r) => Math.min(t, r.observed), Infinity) : null,
  };
}
export async function goldInsights(rules: Rules): Promise<Insights> {
  return goldInsightsFrom(rules, (await snapshot()).past, Date.now());
}
