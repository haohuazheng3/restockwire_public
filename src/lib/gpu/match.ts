import { isPlan, type Plan, type Route } from "./catalog";
import { byKey, type Offer } from "./listings";
import type { Rules } from "./rules";
import { type Reading, positive } from "./signals";

export function selected(r: Rules, o: Offer, route: Route, store: string) {
  return (
    !store &&
    r.shops.includes(o.shop) &&
    r.models.includes(o.model) &&
    r.routes.includes(route) &&
    o.paths.includes(route)
  );
}
/** A restock a member asked for: a first-party listing of a picked card, in stock at or under that card's limit. */
export function matches(r: Rules, usd: Plan, data: Reading) {
  const o = byKey.get(data.key);
  if (!isPlan(usd) || !o || !positive(data.state) || !selected(r, o, data.route, data.store)) return false;
  return data.price !== null && data.price <= r.caps[o.model];
}
