import { byId, type Retailer } from "./catalog";

import { localProduct } from "./local";
import { enabledRetailers } from "./retailerFilter";

// Online types share an exclusion list. In-store alerts also require an explicit ZIP.
export const alertRoutes = ["shipping", "preorder", "drawing", "queue", "invitation"] as const;
export type AlertRoute = typeof alertRoutes[number];
export const alertRouteLabels: Record<AlertRoute, string> = {
  shipping: "Online shipping",
  preorder: "Preorders",
  drawing: "Drawings",
  queue: "Queues",
  invitation: "Amazon invites",
};

const supported: Record<Retailer, readonly AlertRoute[]> = {
  target: ["shipping"],
  walmart: ["shipping", "preorder", "drawing", "queue"],
  amazon: ["shipping", "preorder", "invitation"],
  costco: ["shipping", "queue"],
};

export function normalizeRouteExclusions(raw: unknown): AlertRoute[] {
  return Array.isArray(raw) ? alertRoutes.filter((route) => raw.includes(route)) : [];
}

export function isRouteExclusionList(raw: unknown): raw is AlertRoute[] {
  return Array.isArray(raw) && raw.length <= alertRoutes.length && normalizeRouteExclusions(raw).length === raw.length;
}

export function hasEventRoutes(excluded: readonly AlertRoute[]) {
  return alertRoutes.some((route) => route !== "shipping" && !excluded.includes(route));
}

// Older memberships only have an opt-in for release events. Never silently
// enable a route that the member turned off, even via a still-open older tab.
export function memberRouteExclusions(raw: unknown, eventsEnabled: boolean) {
  const excluded = normalizeRouteExclusions(raw);
  return eventsEnabled ? excluded : alertRoutes.filter((r) => r !== "shipping" || excluded.includes(r));
}

export function matchesRoutes(store: Retailer, excluded: readonly AlertRoute[] = []) {
  return supported[store].some((route) => !excluded.includes(route));
}

export function missingRoute(ids: readonly string[], stores: readonly Retailer[], excluded: readonly AlertRoute[], local = false) {
  return ids.find((id) => !byId.get(id)?.stores.some((s) => !stores.includes(s) && (matchesRoutes(s, excluded) || (local && s === "costco" && id === localProduct))));
}

// Keep the picker, review and validation on one coverage map. Preserve hidden
// exclusions so temporarily deselecting Amazon doesn't re-enable invitations.
export function preferenceView(ids: readonly string[], excludedStores: readonly Retailer[], excluded: readonly AlertRoute[], local = false) {
  const available = enabledRetailers(ids);
  const selected = available.filter(s => !excludedStores.includes(s));
  const routes = alertRoutes.filter(r => selected.some(s => supported[s].includes(r)));
  const paused = selected.filter(s => !matchesRoutes(s, excluded) && !(local && s === "costco" && ids.includes(localProduct)));
  const active = selected.filter(s => !paused.includes(s));
  const missing = byId.get(missingRoute(ids, excludedStores, excluded, local) ?? "");
  // Offer a concrete fix for the first unserved product. Restore one store
  // and, only if necessary, Shipping. Never clear unrelated opt-outs.
  const store = missing && !missing.stores.some(s => selected.includes(s))
    ? missing.stores.find(s => matchesRoutes(s, excluded)) ?? missing.stores[0] : undefined;
  const shipping = !!missing && (!store || !matchesRoutes(store, excluded));
  const repair = missing ? {
    product: missing, store, shipping,
    excludedRetailers: excludedStores.filter(s => s !== store),
    excludedRoutes: excluded.filter(r => !shipping || r !== "shipping"),
  } : null;
  return { available, selected, routes, active, paused, repair };
}

export function validRoutes(ids: readonly string[], stores: readonly Retailer[] = [], excluded: readonly AlertRoute[] = [], local = false) {
  return isRouteExclusionList(excluded) && (local || excluded.length < alertRoutes.length) && !missingRoute(ids, stores, excluded, local);
}
