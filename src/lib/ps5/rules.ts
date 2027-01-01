import {
  type Plan,
  type Offer,
  type Model,
  type Route,
  type Seller,
  byKey,
  consoles,
  models,
  routes,
  sellers,
  localRoute,
  placeKey,
  shopNames,
} from "./catalog";
import { type Reading, positive, priceCeiling } from "./signals";

export type Rules = {
  models: Model[];
  shops: Seller[];
  routes: Route[];
  caps: Record<Model, number>;
  stores: string[];
  zip: string;
  miles: 10 | 25;
};
export const maxPlaces = 3;
export function defaults(selected: Model[] = []): Rules {
  return {
    models: selected,
    shops: [...sellers],
    routes: ["shipping", "queue"],
    caps: { disc: consoles.disc.msrp, digital: consoles.digital.msrp, pro: consoles.pro.msrp },
    stores: [],
    zip: "",
    miles: 25,
  };
}
export function standardOnly(r: Rules): Rules {
  return {
    ...r,
    stores: [],
    zip: "",
    routes: r.routes.filter((k) => !localRoute(k)),
    shops: r.shops.filter((s) => s !== "costco"),
  };
}
// Local methods are discovery filters. Only the stores explicitly selected
// during setup can be turned into watches, even when both filters are on.
export function chosenMethods(r: Rules): Rules {
  if (!r.stores.length) return r;
  return {
    ...r,
    routes: r.routes.filter(
      (route) =>
        !localRoute(route) || r.stores.some((key) => key.startsWith(route === "pickup" ? "target-" : "costco-")),
    ),
  };
}
function list<T>(values: T[], options: readonly T[]) {
  return (
    Array.isArray(values) &&
    values.length > 0 &&
    values.length <= options.length &&
    new Set(values).size === values.length &&
    values.every((k) => options.includes(k))
  );
}
export function validRules(obj: unknown): obj is Rules {
  if (!obj || typeof obj !== "object") return false;
  const r = obj as Rules;
  return (
    list(r.models, models) &&
    list(r.shops, sellers) &&
    list(r.routes, routes) &&
    !!r.caps &&
    models.every((m) => Number.isSafeInteger(r.caps[m]) && r.caps[m] >= 10000 && r.caps[m] <= 200000) &&
    Array.isArray(r.stores) &&
    r.stores.length <= maxPlaces &&
    new Set(r.stores).size === r.stores.length &&
    r.stores.every((k) => typeof k === "string" && /^(?:target|costco)-[1-9]\d{0,5}$/.test(k)) &&
    typeof r.zip === "string" &&
    (r.zip === "" || /^\d{5}$/.test(r.zip)) &&
    (r.miles === 10 || r.miles === 25)
  );
}
export function normalizeRules(r: Rules): Rules {
  return {
    models: models.filter((m) => r.models.includes(m)),
    shops: sellers.filter((k) => r.shops.includes(k)),
    routes: routes.filter((k) => r.routes.includes(k)),
    caps: { disc: r.caps.disc, digital: r.caps.digital, pro: r.caps.pro },
    stores: [...r.stores].sort(),
    zip: r.stores.length ? r.zip : "",
    miles: r.miles,
  };
}
export function matchesPlan(r: Rules, usd: Plan) {
  if (!validRules(r)) return false;
  if (usd === 5)
    return (
      !r.stores.length &&
      !r.routes.some(localRoute) &&
      r.routes.includes("shipping") &&
      r.shops.some((k) => k !== "costco")
    );
  return (
    !!r.zip &&
    r.stores.length > 0 &&
    r.routes.every(
      (route) =>
        !localRoute(route) || r.stores.some((key) => key.startsWith(route === "pickup" ? "target-" : "costco-")),
    ) &&
    r.stores.every((k) =>
      k.startsWith("target-")
        ? r.routes.includes("pickup") && r.shops.includes("target")
        : r.routes.includes("in-store") && r.shops.includes("costco"),
    )
  );
}
export function selected(r: Rules, o: Offer, route: Route, store: string, usd: Plan) {
  if (!r.shops.includes(o.shop) || !r.models.includes(o.model) || !r.routes.includes(route) || !o.paths.includes(route))
    return false;
  if (localRoute(route))
    return usd === 8 && (o.shop === "target" || o.shop === "costco") && r.stores.includes(placeKey(o.shop, store));
  return !store;
}
export function matches(r: Rules, usd: Plan, data: Reading) {
  const o = byKey.get(data.key);
  if (!o || !positive(data.state) || !selected(r, o, data.route, data.store, usd)) return false;
  if (data.route === "in-store") return o.shop === "costco"; // Explicitly opted in to warehouse stock without a price.
  const ceiling = priceCeiling(o, data.price);
  return ceiling !== null && ceiling <= r.caps[o.model];
}
export type Nearby = {
  key: string;
  label: string;
  shop: "target" | "costco";
  distance: number;
  models: Model[];
  address: string;
};
export const selectedShopNames = (r: Rules) =>
  r.shops.filter((s) => s !== "costco" || r.routes.includes("in-store")).map((s) => shopNames[s]);
