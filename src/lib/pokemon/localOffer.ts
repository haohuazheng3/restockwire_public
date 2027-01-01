import { listings, plans, type Retailer } from "./catalog";
import { localProduct } from "./local";

// Setup shows the Costco ZIP box for any Costco pick. Stores report one item,
// so a ZIP with a ticked store adds that item to the picks. Not offered where
// one more product would move the selection to a larger plan.
const atCostco = new Set(listings.filter((l) => l.store === "costco").map((l) => l.product.id));
export function lendsLocal(ids: readonly string[], excluded: readonly Retailer[] = []) {
  return (
    !ids.includes(localProduct) &&
    !excluded.includes("costco") &&
    ids.some((id) => atCostco.has(id)) &&
    !plans.some((p) => p.limit === ids.length)
  );
}
