import { allowsLocal, type Area } from "./local";
import { byId, plans, products, sets, slug, type Retailer } from "./catalog";
import { normalizeExclusions, validRetailerSelection } from "./retailerFilter";
import { normalizeRouteExclusions, validRoutes, type AlertRoute } from "./alertRoutes";
import { priceGuide, productMsrp } from "./prices";
import { decodePriceRule, defaultPriceRule, encodePriceRule, sharedLimit, type PriceRule } from "./priceLimits";
import { decodeCaps, encodeCaps, supportsPriceLimit, type AlertOptions, type PriceCaps } from "./options";
import { setupFocus, setupPath } from "./entry";
import { productFormat, type ProductFormat } from "./formats";

export { setupPath };
export const maxPicks = plans.at(-1)!.limit;
export const expansions = sets.map((name) => ({ name, key: slug(name), items: products.filter((p) => p.series === name) }));
export type SetupQuery = Partial<
  Record<"near" | "caps" | "limits" | "mail" | "events" | "exclude" | "skip" | "msrp" | "add" | "picks" | "series" | "format" | "focus" | "plan" | "step" | "cancelled" | "checkout", string | string[]>
>;
export type SetupState = AlertOptions & { local?: boolean; step: 1 | 2 | 3; series: string[]; format?: ProductFormat; focus?: string; ids: string[]; usd: number; priceRule?: PriceRule };
export type SetupAccess = {
  /** Every listing key. No longer read: kept for tabs opened before buying stopped depending on stock checks. */
  verifiedListingKeys?: string[];
  account: null | {
    draft?: SetupState;
    nearby?: Area | null;
    subscribed: boolean;
    limit: number;
    renewalLimit?: number;
    ids: string[];
    caps: PriceCaps;
    excludedRetailers: Retailer[];
    excludedRoutes?: AlertRoute[];
  };
};
const single = (value: string | string[] | undefined) => (typeof value === "string" ? value : "");
const list = (value: string | string[] | undefined) => [...new Set(single(value).split(",").filter(Boolean))];
export function setupState(q: SetupQuery, saved: string[] = [], savedCaps: PriceCaps = {}, savedExcluded: Retailer[] = [], savedRoutes: AlertRoute[] = []): SetupState {
  const add = single(q.add);
  const item = byId.get(add);
  const preset = item?.id ?? "";
  // A product sold by just one monitored retailer also has a generic product
  // page. Keep its siblings nearby even when arriving via that page.
  const focus = single(q.focus) || (item?.stores.length === 1 ? item.stores[0] : "");
  const priority = setupFocus(focus);
  const format = productFormat(q.format);
  const selected = list(q.picks).filter((id) => byId.has(id));
  const series = list(q.series).filter((k) => expansions.some((s) => s.key === k));
  const useSaved = !q.step && !q.series && !q.picks;
  const ids = [...new Set([...(preset ? [preset] : []), ...selected, ...(useSaved ? saved.filter((k) => byId.has(k)) : [])])].slice(
    0,
    maxPicks,
  );
  const caps = useSaved
    ? Object.fromEntries(ids.filter((id) => savedCaps[id]).map((id) => [id, savedCaps[id]]))
    : single(q.picks) === ids.join(",")
      ? (decodeCaps(ids, single(q.caps)) ?? {})
      : {};
  // Older setup links and abandoned drafts may still contain bundle limits.
  for (const id of Object.keys(caps)) if (!supportsPriceLimit(id)) delete caps[id];
  if (preset && supportsPriceLimit(preset) && single(q.msrp) === "1") {
    // Only a curated catalog price can be used for a product-page shortcut.
    const cents = productMsrp(preset);
    if (cents) caps[preset] = cents;
  }
  const exactList = ids.length > 0 && single(q.picks) === ids.join(",");
  const emailEnabled = exactList && single(q.mail) === "1";
  const eventsEnabled = exactList && single(q.events) === "1";
  const excludedRetailers = normalizeExclusions(useSaved ? savedExcluded : exactList ? list(q.exclude) : []);
  const excludedRoutes = normalizeRouteExclusions(useSaved ? savedRoutes : exactList ? list(q.skip) : []);
  const usd = plans.find((p) => String(p.usd) === single(q.plan) && p.limit >= ids.length)?.usd ?? 0;
  const requested = single(q.step);
  const local = single(q.near) === "1" && allowsLocal(ids, excludedRetailers);
  const wantsPlan = requested === "3" || q.cancelled === "1";
  const step = !ids.length || requested === "1" ? 1
    : !validRetailerSelection(ids, excludedRetailers) || !validRoutes(ids, excludedRetailers, excludedRoutes, local) ? 2
    : wantsPlan ? 3 : requested === "2" ? 2 : 1;
  let priceRule = exactList ? decodePriceRule(ids, caps, single(q.limits)) : undefined;
  // Apply the new default once, never to old saved prices, an explicit MSRP
  // shortcut, a legacy uncapped checkout or an "Any price" draft.
  const fresh = !q.caps && !q.limits && (!q.msrp || (item && priceGuide(item.id).kind === "variant")) &&
    !q.cancelled && !q.events && !q.mail && step !== 3 &&
    (useSaved || exactList || (preset && !q.picks));
  if (fresh && ids.some((id) => supportsPriceLimit(id) && !saved.includes(id))) {
    priceRule = { ...defaultPriceRule, custom: [] };
    for (const id of ids.filter(supportsPriceLimit)) {
      const amount = sharedLimit(id, priceRule);
      if (saved.includes(id)) {
        if (amount !== caps[id]) priceRule.custom.push(id);
      } else if (amount) caps[id] = amount;
    }
  }
  // Explicitly encode previously uncapped saved products on a trip back to
  // step 1/2. Otherwise refreshing the URL would look like a new selection.
  if (!priceRule && useSaved && saved.length && ids.some(supportsPriceLimit) && !Object.keys(caps).length)
    priceRule = { percent: null, custom: [] };
  return {
    step, series, ids, usd, caps, emailEnabled, eventsEnabled, excludedRetailers, excludedRoutes,
    ...(local ? { local: true } : {}),
    ...(priceRule ? { priceRule } : {}),
    ...(format ? { format } : {}),
    ...(priority && (!item || priority.match(item)) ? { focus } : {}),
  };
}
export function setupUrl(state: SetupState, path = setupPath) {
  const q = new URLSearchParams({ step: String(state.step) });
  if (state.focus) q.set("focus", state.focus);
  if (state.series.length) q.set("series", state.series.join(","));
  if (state.format) q.set("format", state.format);
  if (state.ids.length) q.set("picks", state.ids.join(","));
  if (state.ids.length && Object.keys(state.caps).length) q.set("caps", encodeCaps(state.ids, state.caps));
  if (state.ids.length && state.priceRule) q.set("limits", encodePriceRule(state.ids, state.priceRule));
  if (state.ids.length && state.emailEnabled) q.set("mail", "1");
  if (state.ids.length && state.eventsEnabled) q.set("events", "1");
  const excluded = normalizeExclusions(state.excludedRetailers);
  if (state.ids.length && excluded.length) q.set("exclude", excluded.join(","));
  const skip = normalizeRouteExclusions(state.excludedRoutes);
  if (state.ids.length && skip.length) q.set("skip", skip.join(","));
  if ((state.local || state.nearby) && allowsLocal(state.ids, state.excludedRetailers)) q.set("near", "1");
  if (state.usd) q.set("plan", String(state.usd));
  return path + "?" + q;
}
export function setupFromQuery(query: SetupQuery, path = setupPath) {
  const state = setupState(query);
  // A bare visit may resume an expired member’s existing product list on the server.
  if (!query.step && !state.series.length && !state.ids.length && !query.cancelled) {
    const params = new URLSearchParams();
    if (state.focus) params.set("focus", state.focus);
    if (state.format) params.set("format", state.format);
    if (state.usd) params.set("plan", String(state.usd));
    return path + (params.size ? "?" + params : "");
  }
  return setupUrl(state, path) + (query.cancelled === "1" ? "&cancelled=1" : "");
}
export function togglePick(state: SetupState, id: string): SetupState {
  if (!byId.has(id)) return state;
  if (state.ids.includes(id)) {
    const caps = { ...state.caps };
    delete caps[id];
    const ids = state.ids.filter((i) => i !== id);
    const priceRule = state.priceRule && { ...state.priceRule, custom: state.priceRule.custom.filter((i) => i !== id) };
    if (priceRule && priceGuide(id).kind === "variant") delete priceRule.packs;
    return {
      ...state, ids, caps,
      ...(!allowsLocal(ids) ? { local: undefined, nearby: undefined } : {}),
      ...(priceRule ? { priceRule: ids.length ? priceRule : undefined } : {}),
      emailEnabled: ids.length > 0 && state.emailEnabled,
      eventsEnabled: ids.length > 0 && !!state.eventsEnabled,
      excludedRetailers: ids.length ? state.excludedRetailers : [],
      excludedRoutes: ids.length ? state.excludedRoutes : [],
      step: ids.length ? state.step : 1, usd: 0,
    };
  }
  if (state.ids.length >= maxPicks) return state;
  const ids = [...state.ids, id];
  const priceRule = state.priceRule ?? (supportsPriceLimit(id)
    ? { ...defaultPriceRule, custom: state.ids.filter((key) => supportsPriceLimit(key) && state.caps[key] !== sharedLimit(key, defaultPriceRule)) }
    : undefined);
  const limit = priceRule && sharedLimit(id, priceRule);
  const caps = limit ? { ...state.caps, [id]: limit } : state.caps;
  return { ...state, ids, caps, priceRule, usd: plans.some((p) => p.usd === state.usd && p.limit >= ids.length) ? state.usd : 0 };
}
// Only the explicit group button changes multiple products. Never partially
// apply a group that would exceed the largest plan.
export function toggleGroup(state: SetupState, key: string): SetupState {
  const group = expansions.find((g) => g.key === key);
  if (!group) return state;
  return toggleVisible(state, group.items);
}
export function toggleVisible(state: SetupState, items: typeof products): SetupState {
  const missing = items.filter((p) => !state.ids.includes(p.id));
  if (state.ids.length + missing.length > maxPicks) return state;
  return (missing.length ? missing : items).reduce((draft, p) => togglePick(draft, p.id), state);
}
export function selectedPlan(state: SetupState) {
  const fit = plans.filter((p) => p.limit >= state.ids.length);
  return fit.find((p) => p.usd === state.usd) ?? fit[0];
}
export function mergeChoices(saved: string[], requested: string[], limit: number) {
  const additions = requested.filter((id) => !saved.includes(id));
  const full = saved.length + additions.length > limit;
  return { ids: full ? saved : [...saved, ...additions], full, additions };
}
