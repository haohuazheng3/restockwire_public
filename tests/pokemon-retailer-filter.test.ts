import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { localProduct } from "@/lib/pokemon/local";
import { describe, expect, it, vi } from "vitest";
import { monitoredShops, products, retailers } from "@/lib/pokemon/catalog";
import { enabledRetailers, isExclusionList, normalizeExclusions, validRetailerSelection } from "@/lib/pokemon/retailerFilter";
import { setupFromQuery, setupState, setupUrl, togglePick } from "@/lib/pokemon/setup";
import { parseSelection, selectionUrl } from "@/lib/pokemon/draft";
import { PokemonSetup } from "@/components/pokemon/PokemonSetup";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/components/ui/PendingLink", () => ({ PendingLink: "a" }));

const item = products[0];
const exclusive = products.find((p) => p.stores.length === 1)!;
const parse = (url: string) => setupState(Object.fromEntries(new URL(url, "https://restockwire.com").searchParams));

describe("Pokémon retailer filter", () => {
  it("starts with every supported retailer even after a store-specific visit", () => {
    const draft = setupState({ add: item.id, focus: "target" });
    expect(draft.excludedRetailers).toEqual([]);
    expect(enabledRetailers(draft.ids, draft.excludedRetailers)).toEqual(item.stores);
    expect(setupUrl(draft)).not.toContain("exclude");
    const markup = renderToStaticMarkup(createElement(PokemonSetup, { initial: draft }));
    expect(markup).not.toContain("<legend class=\"sr-only\">Retailers");
    expect(markup).not.toMatch(/<details[^>]* open=/);
    expect(markup.match(/type="checkbox"[^>]*checked=""/g)).toHaveLength(1);
    const prices = renderToStaticMarkup(createElement(PokemonSetup, { initial: { ...draft, step: 2 } }));
    // Step 2 asks for one price limit. A pick without in-store reports gets no ZIP box.
    expect(prices).not.toContain("Alert types");
    expect(prices).not.toContain("<legend class=\"sr-only\">Retailers");
    expect(prices).not.toMatch(/Every retailer|Change them anytime|Lower limits mean/);
    expect(prices).not.toContain('type="checkbox"');
    expect(prices).not.toContain('aria-label="Costco"');
    expect(prices).not.toContain("GameStop");
    expect(prices).not.toMatch(/ZIP code|in-store|In-store/);
    expect(prices.match(/aria-pressed="true"[^>]*>\+50%</g)).toHaveLength(1);
    // The one item with warehouse reports gets an optional ZIP box, with no switch to tick first.
    const nearby = renderToStaticMarkup(createElement(PokemonSetup, { initial: setupState({ picks: localProduct, step: "2" }) }));
    expect(nearby).toContain('placeholder="ZIP code (optional)"');
    expect(nearby).not.toMatch(/type="checkbox"|In-store stock near me|Adds |Enter a ZIP or use Near me|Checked about every/);
    expect(nearby.indexOf("Costco in-store stock")).toBeGreaterThan(-1);
    // A stock-only pick has no price limit, so its row is not listed a second time under the ZIP box.
    expect(nearby).not.toMatch(/>Price limit<|Selected products|Stock only/);
    expect(nearby.indexOf("Costco in-store stock")).toBeLessThan(nearby.indexOf("Costco doesn’t report live prices"));
    const mixed = renderToStaticMarkup(createElement(PokemonSetup, { initial: setupState({ picks: localProduct + "," + item.id, step: "2" }) }));
    expect(mixed.indexOf("Costco in-store stock")).toBeLessThan(mixed.indexOf(">Price limit<"));
    // An empty ZIP declines in-store alerts and does not hold the next step back.
    expect(nearby).not.toMatch(/Check your ZIP|ZIP needs 5 digits|>Edit ZIP</);
    expect(nearby).toMatch(/<button type="button" class="btn btn-primary[^"]*">Next →<\/button>/);
    const narrowed = renderToStaticMarkup(createElement(PokemonSetup, { initial: { ...draft, step: 2, excludedRetailers: ["amazon"] } }));
    expect(narrowed).toContain("Turn all on");
  });
  it("keeps surviving exclusions in a legacy draft, requiring review if the only enabled retailer retired", () => {
    const canonical = selectionUrl(setupState({ step: "3", picks: item.id, exclude: "amazon,costco", skip: "drawing" }));
    const old = canonical.replace("amazon%2Ccostco", "amazon%2Cgamestop%2Ccostco");
    const recovered = parseSelection(old)!;
    expect(recovered).toMatchObject({ step: 3, excludedRetailers: ["amazon", "costco"], excludedRoutes: ["drawing"] });
    expect(selectionUrl(recovered)).toBe(canonical);
    for (const bad of ["unknown", "gamestop%2Cgamestop", "gamestop%2Cunknown"])
      expect(parseSelection(old.replace("gamestop", bad), true)).toBeUndefined();
    const blocked = canonical.replace("amazon%2Ccostco", "target%2Cwalmart%2Camazon");
    expect(parseSelection(blocked)).toBeUndefined();
    const state = parseSelection(blocked, true)!;
    expect(state).toMatchObject({ ids: [item.id], step: 2, excludedRetailers: item.stores });
    expect(enabledRetailers(state.ids, state.excludedRetailers)).toEqual([]);
  });
  it("canonicalizes drafts, preserves filters on sign-in and cancel, and ignores unknown preferences", () => {
    const query = { step: "3", picks: item.id, exclude: "costco,amazon,amazon,retired", mail: "1", plan: "5", caps: "5999" };
    const draft = setupState(query);
    expect(draft.excludedRetailers).toEqual(["amazon", "costco"]);
    expect(parse(setupUrl(draft))).toEqual(draft);
    expect(parse(setupFromQuery({ ...query, cancelled: "1" }, "/account/pokemon"))).toEqual(draft);
    expect(setupState({}, draft.ids, draft.caps, draft.excludedRetailers).excludedRetailers).toEqual(["amazon", "costco"]);
    expect(togglePick(draft, item.id).excludedRetailers).toEqual([]);
    expect(normalizeExclusions(["amazon", "target", "target", "retired"])).toEqual(["target", "amazon"]);
    for (const bad of ["target", ["target","target"], [null], ["retired"], {}, 1]) expect(isExclusionList(bad)).toBe(false);
  });
  it("preserves the product and returns to Options if even one pick loses its last retailer", () => {
    const query = { step: "3", picks: [item.id, exclusive.id].join(","), exclude: exclusive.stores[0] };
    const initial = setupState(query);
    expect(initial.ids).toEqual([item.id, exclusive.id]);
    expect(initial.step).toBe(2);
    expect(parse(setupUrl(initial))).toEqual(initial);
    expect(validRetailerSelection(initial.ids, initial.excludedRetailers)).toBe(false);
    const markup = renderToStaticMarkup(createElement(PokemonSetup, { initial }));
    expect(markup).toContain("No retailer for " + exclusive.title);
    expect(markup).toContain("Enable " + retailers[exclusive.stores[0]]);
    expect(markup).toMatch(/disabled=""[^>]*>Next/);
    expect(markup).not.toContain("data-pokemon-checkout");
  });
  it("checks all possible filter combinations for each catalog product", () => {
    for (let i = 0; i < 2 ** monitoredShops.length; i++) {
      const excluded = monitoredShops.filter((_, k) => i & (1 << k));
      for (const p of products) {
        const active = p.stores.filter((k) => !excluded.includes(k));
        expect(enabledRetailers([p.id], excluded)).toEqual(active);
        expect(validRetailerSelection([p.id], excluded)).toBe(active.length > 0);
      }
    }
  });
  it("only counts enabled stores in the plan summary and opens checkout without a stock check", () => {
    const initial = setupState({ step: "3", picks: item.id, exclude: "walmart,amazon,gamestop" });
    const markup = renderToStaticMarkup(createElement(PokemonSetup, { initial, signed: true }));
    // The card under the plans counts the pick and only the retailers left switched on.
    expect(markup).toContain('aria-label="Edit products · 1 product"');
    expect(markup).not.toContain("Edit preferences");
    expect(markup).not.toContain("Waiting for a recent check");
    expect(markup).toMatch(/aria-label="Checkout · \$5\/mo · 5 products"(?! disabled)/);
  });
});
