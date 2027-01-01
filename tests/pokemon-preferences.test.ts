import { describe, expect, it } from "vitest";
import { products, monitoredShops } from "@/lib/pokemon/catalog";
import { alertRoutes, memberRouteExclusions, validRoutes, type AlertRoute } from "@/lib/pokemon/alertRoutes";
import { priceGuide } from "@/lib/pokemon/prices";
import { defaultLimitText, defaultPriceRule, editedCaps, priceControls, unwatchedPriceRule } from "@/lib/pokemon/priceLimits";
import { setupState, setupUrl, togglePick, toggleVisible, type SetupState } from "@/lib/pokemon/setup";
import { parseSelection, selectionUrl } from "@/lib/pokemon/draft";

const parse = (state: SetupState) =>
  setupState(Object.fromEntries(new URL(setupUrl(state), "https://restockwire.com").searchParams));

describe("Pokémon alert preferences", () => {
  it("starts new selections at the default limit from either products or a product landing page", () => {
    expect(defaultPriceRule).toEqual({ percent: 50, custom: [] });
    expect(defaultLimitText).toBe("50% above");
    // The worker's lookup for a listing nobody watches keeps its own rule.
    expect(unwatchedPriceRule).toEqual({ percent: 10, custom: [] });
    for (const p of products) {
      const ref = priceGuide(p.id);
      for (const state of [togglePick(setupState({}), p.id), setupState({ add: p.id }), setupState({ step: "2", picks: p.id })]) {
        expect(state.excludedRoutes).toEqual([]);
        expect(state.excludedRetailers).toEqual([]);
        expect(state.caps).toEqual(ref.kind === "msrp" ? { [p.id]: Math.round(ref.cents * 150 / 100) } : {});
        if (ref.kind === "variant") {
          for (const packs of [4, 5] as const) {
            const { edits } = priceControls(state.ids, state.caps, state.priceRule).choosePacks(p.id, packs);
            expect(edits[p.id]).toBe(packs === 4 ? "32.99" : "44.99");
          }
        }
        expect(parse(state)).toEqual(state);
      }
    }
  });
  it("does not change saved prices, explicit any-price, link-based MSRP or a custom price", () => {
    const [a, b, c] = products;
    const saved = setupState({}, [a.id], {}, [], ["invitation"]);
    expect(parse(saved)).toEqual(saved);
    expect(saved.caps).toEqual({});
    const existing = setupState({ add: c.id }, [a.id, b.id], { [b.id]: 2000 }, ["costco"], ["queue"]);
    expect(existing.caps).toEqual({ [b.id]: 2000, [c.id]: 7499 });
    expect(parse(existing)).toEqual(existing);
    const exact = setupState({ add: a.id, msrp: "1" });
    expect(parse(exact).caps).toEqual({ [a.id]: 4999 });
    const updated = togglePick(exact, b.id);
    expect(parse(updated).caps).toEqual({ [a.id]: 4999, [b.id]: 4041 });
    const { rule, edits } = priceControls(updated.ids, updated.caps, updated.priceRule).setShared(null, true);
    const any = { ...updated, caps: editedCaps(updated.caps, edits), priceRule: rule };
    expect(parse(any).caps).toEqual({});
    expect(parseSelection(selectionUrl(any))?.caps).toEqual({});
    expect(togglePick(parse(any), c.id).caps).toEqual({});
  });
  it("keeps 20 products and per-item overrides through sign-in without transferring a plan or channel consent", () => {
    const picks = products.filter((p) => priceGuide(p.id).kind === "msrp").slice(0, 20);
    const selected = toggleVisible(setupState({}), picks);
    const first = picks[0].id;
    const { rule, edits } = priceControls(selected.ids, selected.caps, selected.priceRule).edit(first, "32.17");
    const ready: SetupState = { ...selected, priceRule: rule, caps: editedCaps(selected.caps, edits),
      step: 3, excludedRoutes: ["queue"], excludedRetailers: ["costco"], emailEnabled: true, usd: 20 };
    const url = selectionUrl(ready);
    expect(url.length).toBeLessThan(4096);
    expect(parseSelection(url)).toMatchObject({ ...ready, usd: 0, emailEnabled: false });
    expect(parseSelection(url + "&skip=unknown")).toBeUndefined();
    expect(parseSelection(url.replace("skip=queue", "skip=drawing%2Cdrawing"))).toBeUndefined();
  });
  it("prevents checkout of incompatible combinations and returns to the controls that resolve it", () => {
    const solo = products.find((p) => p.stores.length === 1 && p.stores[0] === "target")!;
    const state = setupState({ step: "3", picks: solo.id, skip: "shipping" });
    expect(state.step).toBe(2);
    expect(state.ids).toEqual([solo.id]);
    expect(parseSelection(selectionUrl(state))).toBeUndefined();
    expect(memberRouteExclusions([], false)).toEqual(["preorder", "drawing", "queue", "invitation"]);
    expect(memberRouteExclusions(["preorder", "queue"], true)).toEqual(["preorder", "queue"]);
    expect(memberRouteExclusions(["shipping"], false)).toEqual(alertRoutes);
  });
  it("checks every route and retailer combination across the full catalog", () => {
    const stores = {
      shipping: monitoredShops,
      preorder: ["amazon", "walmart"],
      invitation: ["amazon"],
      queue: ["walmart", "costco"],
      drawing: ["walmart"],
    } satisfies Record<AlertRoute, string[]>;
    let checked = 0;
    for (let r = 0; r < 2 ** alertRoutes.length; r++) {
      const disabled = alertRoutes.filter((_, i) => r & (1 << i));
      const active = alertRoutes.filter((route) => !disabled.includes(route)).flatMap((route) => stores[route]);
      for (let s = 0; s < 2 ** monitoredShops.length; s++) {
        const disabledStores = monitoredShops.filter((_, i) => s & (1 << i));
        for (const p of products) {
          const match = p.stores.some((store) => active.includes(store) && !disabledStores.includes(store));
          if (match !== validRoutes([p.id], disabledStores, disabled)) throw new Error([p.id, s, r].join(" "));
          const withLocal = match || (p.id === "ascended-heroes-5-mini-tins-and-5-promo-cards-2-pack" && !disabledStores.includes("costco"));
          if (withLocal !== validRoutes([p.id], disabledStores, disabled, true)) throw new Error(["local", p.id, s, r].join(" "));
          checked++;
        }
      }
    }
    expect(checked).toBe(products.length * 2 ** (alertRoutes.length + monitoredShops.length));
  });
});
