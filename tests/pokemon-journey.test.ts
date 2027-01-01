import { afterEach, describe, expect, it, vi } from "vitest";
import { listings, monitoredShops, products } from "@/lib/pokemon/catalog";
import { alertRoutes, matchesRoutes, preferenceView, validRoutes } from "@/lib/pokemon/alertRoutes";
import { enabledRetailers, validRetailerSelection } from "@/lib/pokemon/retailerFilter";
import { pickPreview, previewCount, productFilter } from "@/lib/pokemon/picker";
import { localProduct } from "@/lib/pokemon/local";
import { setupState } from "@/lib/pokemon/setup";
import { selectionUrl } from "@/lib/pokemon/draft";
import { clearVerificationDraft, parseVerificationDraft, readVerificationDraft, rememberVerificationDraft } from "@/lib/pokemon/verificationDraft";
import { SIGNIN_RESUME_MS } from "@/lib/signInResume";

const all = products.map(p => p.id);
const matches = (s: string) => all.filter(productFilter(s));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
describe("guided alert setup", () => {
  it("finds every monitored listing, variant and common alias", () => {
    for (const row of listings) {
      expect(matches(row.sku)).toContain(row.product.id);
      expect(matches("SKU #" + row.sku.toLowerCase())).toContain(row.product.id);
      if (row.variant) expect(matches(row.variant)).toContain(row.product.id);
    }
    expect(matches("Pokémon")).toEqual(all);
    expect(matches("PokÉmon tcg")).toEqual(all);
    expect(matches("30th anniversary")).toEqual(products.filter(p => p.set === "30th-celebration").map(p => p.id));
    expect(matches("30 anniversary ETB")).toHaveLength(2);
    expect(matches("151 BB")).toHaveLength(1);
    expect(matches("2007495")).toEqual([localProduct]);
    expect(matches("4201046749")).toEqual([localProduct]);
    expect(matches("Costco ETB")).toHaveLength(2);
    expect(matches("TCIN 95093982")).toHaveLength(1);
    expect(matches("SKU #UNKNOWN99")).toEqual([]);
  });
  it("quotes the resulting tier including overlapping picks, not just the four visible cards", () => {
    const series = matches("30th anniversary");
    expect(pickPreview([series[0]], series)).toMatchObject({ total: 15, price: { usd: 20 }, crossed: true });
    expect(previewCount(5)).toMatchObject({ total: 6, price: { usd: 10 }, crossed: true });
    expect(previewCount(10)).toMatchObject({ total: 11, price: { usd: 20 }, crossed: true });
    expect(pickPreview(all.slice(0, 5), [all[0]])).toMatchObject({ total: 5, price: { usd: 5 }, crossed: false });
    expect(pickPreview(all.slice(0, 20), [all[20]]).price).toBeUndefined();
  });
  it("shows exactly the supported routes and retailers for every single and pair", () => {
    for (const [i, first] of all.entries()) {
      for (const second of all.slice(i)) {
        const ids = first === second ? [first] : [first, second];
        const view = preferenceView(ids, [], []);
        expect(view.active).toEqual(enabledRetailers(ids));
        expect(view.available).toEqual(view.active);
        expect(view.routes).toEqual(alertRoutes.filter(r => view.active.some(s => matchesRoutes(s, alertRoutes.filter(x => x !== r)))));
        expect(view.repair).toBeNull();
        expect(validRoutes(ids, [], []) && validRetailerSelection(ids, [])).toBe(true);
      }
    }
  });
  it("resolves every single-product conflict while preserving unrelated opt-outs", () => {
    for (const id of all) {
      for (let n = 0; n < 2 ** (monitoredShops.length + alertRoutes.length); n++) {
        const stores = monitoredShops.filter((_, i) => n & (1 << i));
        const routes = alertRoutes.filter((_, i) => n & (1 << (i + monitoredShops.length)));
        const { repair } = preferenceView([id], stores, routes);
        const routable = validRetailerSelection([id], stores) && validRoutes([id], stores, routes);
        if (!!repair === routable) throw new Error(id + " invalid conflict " + n);
        if (repair && (!validRetailerSelection([id], repair.excludedRetailers) ||
            !validRoutes([id], repair.excludedRetailers, repair.excludedRoutes) ||
            stores.length - repair.excludedRetailers.length > 1 || routes.length - repair.excludedRoutes.length > 1))
          throw new Error(id + " invalid repair " + n);
      }
    }
    expect(preferenceView([localProduct], [], alertRoutes, true).repair).toBeNull();
    expect(preferenceView([localProduct], [], alertRoutes, false).repair?.shipping).toBe(true);
    const target = products.find(p => p.stores.length === 1 && p.stores[0] === "target")!;
    expect(preferenceView([target.id], [], ["shipping"])).toMatchObject({
      available: ["target"], routes: ["shipping"], paused: ["target"], repair: { shipping: true },
    });
  });
});

describe("private verification selection", () => {
  const nearby = { zip: "92618", miles: 10 } as const;
  const state = { ...setupState({ step: "3", picks: localProduct, near: "1", skip: "queue" }), nearby };
  const href = selectionUrl(state);
  const base = { href, nearby, path: "/pokemon", modal: true, at: 100 };
  const read = (updates = {}, now = 108) => parseVerificationDraft(JSON.stringify({ ...base, ...updates }),
    { path: "/pokemon", modal: true, expected: href }, now);
  it("binds the ZIP to the exact route, item, price and page without exposing it in a link", () => {
    expect(href).not.toContain(nearby.zip);
    expect(read({ nearby: { ...nearby, warehouses: ["999"] } })?.state.nearby).toEqual(nearby);
    expect(read()?.state.excludedRoutes).toEqual(["queue"]);
    for (const patch of [{ href: href + "&plan=20" }, { href: "//other" }, { modal: false }, { path: "/" },
      { nearby: null }, { nearby: { ...nearby, miles: 50 } }, { at: 1010 }]) expect(read(patch)).toBeUndefined();
    expect(read({}, 100 + SIGNIN_RESUME_MS)).toBeUndefined();
    expect(parseVerificationDraft("{", { path: "/", modal: true })).toBeUndefined();
  });
  it("expires short-lived tab data, works without storage and clears on exit", () => {
    vi.useFakeTimers();
    const records = new Map();
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("location", { pathname: "/pokemon" });
    vi.stubGlobal("sessionStorage", { setItem: (k: string, v: string) => records.set(k, v),
      getItem: (k: string) => records.get(k), removeItem: (k: string) => records.delete(k) });
    rememberVerificationDraft(state, true);
    expect(readVerificationDraft(true, href)?.state.nearby).toEqual(nearby);
    vi.advanceTimersByTime(SIGNIN_RESUME_MS);
    expect(records.size).toBe(0);
    rememberVerificationDraft(state, true);
    clearVerificationDraft();
    expect(records.size).toBe(0);
    vi.stubGlobal("sessionStorage", undefined);
    expect(() => rememberVerificationDraft(state, true)).not.toThrow();
    expect(readVerificationDraft(true)).toBeUndefined();
  });
  it("keeps the plan picked before the code only as a current price that covers the picks", () => {
    expect(read()?.state.usd).toBe(0);
    expect(read({ usd: 10 })?.state.usd).toBe(10);
    for (const usd of [7, "10", -5, null, { usd: 10 }]) expect(read({ usd })?.state.usd).toBe(0);
    const many = { ...setupState({ step: "3", picks: products.slice(0, 6).map(p => p.id).join(",") }) };
    const link = selectionUrl(many);
    const parse = (usd: number) => parseVerificationDraft(JSON.stringify({ href: link, nearby: null, path: "/pokemon", modal: true, at: 100, usd }),
      { path: "/pokemon", modal: true, expected: link }, 108);
    expect(parse(5)?.state.usd).toBe(0);
    expect(parse(10)?.state.usd).toBe(10);
    expect(link).not.toContain("plan=");
  });
});
