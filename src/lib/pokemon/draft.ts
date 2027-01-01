import { setupPath, setupState, setupUrl, type SetupQuery, type SetupState } from "./setup";
import { restoredExclusions } from "./retailerFilter";

// A draft is only a selection. Never carry an identity, notification consent,
// a plan or a payment action across sessions.
export function selectionUrl(state: SetupState) {
  return setupUrl({
    step: 3, ids: state.ids, series: [], usd: 0, caps: state.caps,
    local: state.local || !!state.nearby, priceRule: state.priceRule, excludedRetailers: state.excludedRetailers, excludedRoutes: state.excludedRoutes, emailEnabled: false,
  });
}

export function parseSelection(raw: unknown, restore = false): SetupState | undefined {
  if (typeof raw !== "string" || raw.length > 4096 || !raw.startsWith(setupPath + "?")) return;
  const query = raw.slice(setupPath.length + 1);
  const params = new URLSearchParams(query);
  if (params.toString() !== query) return;
  if (params.has("exclude")) {
    const active = restoredExclusions(params.get("exclude")!.split(","));
    if (!active || params.getAll("exclude").length !== 1) return;
    if (active.length) params.set("exclude", active.join(","));
    else params.delete("exclude");
  }
  // Keep uncapped prices uncapped if a legacy checkout returns to Options.
  const state = setupState(Object.fromEntries(params), restore ? params.get("picks")?.split(",") : undefined);
  // A saved pick may have lost its only enabled store. Restore the selection
  // for review in Options without allowing a new checkout or widening alerts.
  if ((state.step === 3 || (restore && state.step === 2)) && state.ids.length &&
      selectionUrl(state) === setupPath + "?" + params) return state;
}

// A product, pricing, retailer or cancellation link keeps its explicit intent.
// Return to the last selection on an ordinary visit to My alerts or Set up.
export function resumeSelection(query: SetupQuery, saved: SetupState | undefined) {
  // A sign-in redirect or cancelled checkout can restore a private area
  // only for the exact same account draft. Shared links carry no ZIP.
  if (saved?.nearby && query.near === "1") {
    const requested = setupState(query);
    if (selectionUrl(saved) === selectionUrl(requested)) return { ...requested, nearby: saved.nearby };
  }
  if (saved && !query.step && !query.picks && !query.series && !query.format && !query.focus &&
      !query.add && !query.cancelled && !query.checkout && !query.plan) return saved;
}
