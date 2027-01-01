import {
  isPlan,
  type Model,
  type Plan,
  type Route,
  type Seller,
  cards,
  models,
  routes,
  sellers,
  shopNames,
} from "./catalog";

/** What a member asks for. Light on purpose: the setup screens import it. Matching lives in match.ts. */
export type Rules = {
  models: Model[];
  shops: Seller[];
  routes: Route[];
  caps: Record<Model, number>;
};
export const anyPrice = 2000000;
export const lowestPrice = 30000;
export const capAt = (model: Model, percent: number | null) =>
  percent === null ? anyPrice : Math.round((cards[model].msrp * (100 + percent)) / 100);
export const defaultCap = (model: Model) => capAt(model, cards[model].capPercent);
export function defaults(selected: Model[] = []): Rules {
  return {
    models: selected,
    shops: [...sellers],
    routes: [...routes],
    caps: { "5090": defaultCap("5090"), "5080": defaultCap("5080"), "5070": defaultCap("5070") },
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
    models.every((m) => Number.isSafeInteger(r.caps[m]) && r.caps[m] >= lowestPrice && r.caps[m] <= anyPrice)
  );
}
export function normalizeRules(r: Rules): Rules {
  return {
    models: models.filter((m) => r.models.includes(m)),
    shops: sellers.filter((k) => r.shops.includes(k)),
    routes: routes.filter((k) => r.routes.includes(k)),
    caps: { "5090": r.caps["5090"], "5080": r.caps["5080"], "5070": r.caps["5070"] },
  };
}
export function matchesPlan(r: Rules, usd: Plan) {
  return isPlan(usd) && validRules(r) && r.routes.includes("shipping");
}
export const selectedShopNames = (r: Rules) => r.shops.map((s) => shopNames[s]);
