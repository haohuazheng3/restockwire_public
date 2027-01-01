import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PokemonSetup } from "@/components/pokemon/PokemonSetup";
import { products, shops } from "@/lib/pokemon/catalog";
import { setupEntry } from "@/lib/pokemon/entry";
import { productOrder } from "@/lib/pokemon/ordering";
import { pages } from "@/lib/pokemon/pages";
import { priceGuide } from "@/lib/pokemon/prices";
import { setupState, setupFromQuery, setupUrl, toggleVisible } from "@/lib/pokemon/setup";
import { socialDestination } from "@/lib/pokemon/social";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/components/ui/PendingLink", () => ({ PendingLink: "a" }));

const query = (path: string) => Object.fromEntries(new URL(path, "https://restockwire.com").searchParams);
const costco = products.filter((p) => p.stores.includes("costco"));
const all = products.map((p) => p.id).sort();

describe("Pokémon setup order by landing page", () => {
  it.each(shops)("shows every %s edition before other products without selecting them", (shop) => {
    const draft = setupState(query(setupEntry("/pokemon/us/retailers/" + shop)!));
    const { groups, count, open } = productOrder(draft.focus, draft.ids);
    expect(draft.ids).toEqual([]);
    expect(draft.series).toEqual([]);
    expect(open).toContain(groups[0].key);
    const items = groups.flatMap((g) => g.items);
    expect(items.map((p) => p.id).sort()).toEqual(all);
    expect(items.slice(0, count).every((p) => p.stores.includes(shop))).toBe(true);
    expect(items.slice(count).some((p) => p.stores.includes(shop))).toBe(false);
    const html = renderToStaticMarkup(createElement(PokemonSetup, { initial: draft }));
    expect(html.match(/type="checkbox"/g)).toHaveLength(products.length);
    expect(html).not.toContain('checked=""');
  });

  it("keeps the exact item first and preserves all choices for every public route", () => {
    for (const page of pages) {
      const href = setupEntry(page.path);
      if (!href) continue;
      const draft = setupState(query(href));
      const { groups, open, context } = productOrder(draft.focus, draft.ids);
      const items = groups.flatMap((g) => g.items);
      expect(new Set(groups.map((g) => g.key)).size).toBe(groups.length);
      expect(items.map((p) => p.id).sort(), page.path).toEqual(all);
      expect(open).toContain(groups[0].key);
      if (page.product) {
        expect(items[0].id, page.path).toBe(page.product.id);
        expect(draft.ids).toEqual([page.product.id]);
      } else expect(draft.ids).toEqual([]);
      if (page.series) expect(items[0].series, page.path).toBe(page.series);
      if (page.store) expect(items[0].stores, page.path).toContain(page.store);
      if (page.format) expect(page.format.match(items[0])).toBe(true);
      if (page.pair && products.some((p) => p.stores.includes(page.pair!.a) && p.stores.includes(page.pair!.b)))
        expect(context?.shops.every((s) => items[0].stores.includes(s))).toBe(true);
    }
  });

  it.each(["costco", "multipacks", "30th-celebration/costco"])("scopes Select all to the visible series of Costco packs for %s", (focus) => {
    const draft = setupState({ focus });
    const { groups, count } = productOrder(draft.focus);
    expect(count).toBe(focus === "30th-celebration/costco" ? 3 : 5);
    expect(groups[0].items).toHaveLength(3);
    expect(groups[0].items[0].name).toContain("Day and Night");
    const existing = setupState({ focus, picks: products[0].id, caps: "4999" });
    const expanded = toggleVisible(existing, groups[0].items);
    expect(expanded.ids).toEqual([products[0].id, ...groups[0].items.map((p) => p.id)]);
    expect(toggleVisible(expanded, groups[0].items)).toEqual(existing);
    expect(setupState(query(setupUrl(expanded)))).toEqual(expanded);
    expect(setupState(query(setupFromQuery({ focus }, "/account/pokemon")), [products[0].id])).toMatchObject({ focus, ids: [products[0].id] });
  });

  it("retains the Costco context and exact charge selection when resuming a sign-in", () => {
    const caps = costco.map((p) => priceGuide(p.id).cents).join(".");
    const draft = setupState({ focus: "costco", picks: costco.map((p) => p.id).join(","), caps, step: "3", mail: "1", events: "1", plan: "5" });
    expect(draft.ids).toEqual(costco.map((p) => p.id));
    expect(draft.caps).toEqual({}); // Legacy bundle limits cannot be verified with stock-only checks.
    const next = setupUrl(draft);
    expect(socialDestination(next)).toEqual(next);
    expect(setupState(query(setupFromQuery(query(next), "/account/pokemon")))).toEqual(draft);
    expect(setupState({ add: costco[0].id }).focus).toBe("costco");
    expect(socialDestination("/pokemon/setup?focus=..%2Fcostco")).toBeNull();
  });

  it("ignores broken and mismatched hints without overriding a product or filter", () => {
    for (const focus of ["unknown", "costco/123", "prismatic-evolutions/costco", ["costco", "target"]])
      expect(setupState({ focus })).toEqual(setupState({}));
    expect(setupState({ focus: "costco", add: products[0].id })).toEqual(setupState({ add: products[0].id }));
    expect(setupState({ series: "prismatic-evolutions" }).series).toEqual(["prismatic-evolutions"]);
  });
});

describe("Pokémon package filters", () => {
  it.each([
    ["elite-trainer-boxes", "ETB", 12],
    ["booster-bundles", "Booster Bundle", 12],
    ["booster-display-boxes", "Booster Box", 2],
    ["collections", "Collection", 16],
    ["tins", "Tin", 4],
    ["multipacks", "Multipack", 5],
  ] as const)("shows only %s without changing the draft", (format, label, count) => {
    const initial = setupState({ format, focus: "walmart", picks: products[0].id, caps: "5999", exclude: "target", plan: "10", step: "1" });
    const url = setupUrl(initial);
    expect(initial.format).toBe(format);
    expect(socialDestination(url)).toBe(url);
    expect(setupState(query(setupFromQuery(query(url), "/account/pokemon")))).toEqual(initial);
    const html = renderToStaticMarkup(createElement(PokemonSetup, { initial }));
    expect(html).toContain("Filter by packaging");
    expect(html).toMatch(new RegExp('aria-pressed="true"[^>]*>' + label + '</button>'));
    expect(html.match(/type="checkbox"/g)).toHaveLength(count);
    expect(html).toContain("Showing " + count + " of " + products.length);
    expect(initial.ids).toEqual([products[0].id]);
    expect(initial.excludedRetailers).toEqual(["target"]);
    expect(initial.usd).toBe(10);
    if (format === "elite-trainer-boxes" || format === "booster-bundles")
      expect(html).toContain("Elite Trainer Box and Booster Bundle 2-pack");
  });
  it("intersects a series with its packaging and ignores unknown filters", () => {
    for (const format of ["other", ["tins", "collections"]]) expect(setupState({ format })).toEqual(setupState({}));
    expect(setupFromQuery({ format: "tins" })).toBe("/pokemon/setup?format=tins");
    const render = (series: string) => renderToStaticMarkup(createElement(PokemonSetup, { initial: setupState({ format: "tins", series }) }));
    expect(render("30th-celebration")).toContain("Showing 2 of " + products.length);
    expect(render("151")).toContain("No matches");
    expect(render("151")).toContain("Clear filters");
  });
});
