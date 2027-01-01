import { consoles, item, localRoute, models, offers, type Model, type Plan } from "./catalog";
import type { Place } from "./places";
import { matchesPlan, type Rules } from "./rules";

// Buying a plan and ticking a store read the catalogue only. Neither waits for,
// nor depends on, anything the poller last read.

/** The consoles a store can alert on: a Target store needs order pickup, a Costco warehouse carries every bundle. */
export function storeModels(p: Pick<Place, "shop" | "pickup">): Model[] {
  if (p.shop === "target" && !p.pickup) return [];
  const route = p.shop === "target" ? "pickup" : "in-store";
  return models.filter((m) => item(p.shop, m).paths.includes(route));
}
/** Each console needs a selected retailer that sells it on a selected alert type other than a queue. */
export function selectionError(r: Rules, usd: Plan) {
  if (!matchesPlan(r, usd))
    return usd === 8 ? "Select one to three stores for Plus." : "Select a model and a shipping retailer for Standard.";
  for (const model of r.models) {
    const covered = offers.some(
      (o) =>
        o.model === model &&
        r.shops.includes(o.shop) &&
        o.paths.some(
          (route) =>
            route !== "queue" &&
            r.routes.includes(route) &&
            (!localRoute(route) || (usd === 8 && r.stores.some((key) => key.startsWith(o.shop + "-")))),
        ),
    );
    if (!covered) return "Choose a retailer and an alert type for " + consoles[model].name + ".";
  }
  return null;
}
