import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PriceGuide } from "@/app/pokemon/[[...parts]]/PriceGuide";
import { MaxPrice, MaxPriceHelp } from "@/components/pokemon/MaxPrice";
import { base, listings, products } from "@/lib/pokemon/catalog";
import { details } from "@/lib/pokemon/details";
import { observations } from "@/lib/pokemon/history";
import { pokemonLinks } from "@/lib/pokemon/pages";
import { timingFaq } from "@/lib/pokemon/guides";
import { priceText, validCaps } from "@/lib/pokemon/options";
import { priceControls } from "@/lib/pokemon/priceLimits";
import { priceGuide, priceGuideDate, priceGuidePath } from "@/lib/pokemon/prices";
import prices from "@/lib/pokemon/prices.json";
import { setupPath, setupState } from "@/lib/pokemon/setup";

vi.mock("@/components/ui/PendingLink", () => ({ PendingLink: (props: Record<string, unknown>) => createElement("a", props) }));

describe("US Pokémon price references", () => {
  const tin = "30th-celebration-tin";
  it("assigns one sourced reference per edition and clearly identifies all Costco offers", () => {
    expect(Object.keys(prices).sort()).toEqual(products.map((p) => p.id).sort());
    expect(Object.values(prices).filter((p) => p.kind === "retail")).toHaveLength(5);
    expect(Object.values(prices).filter((p) => p.kind === "msrp")).toHaveLength(38);
    expect(Object.values(prices).filter((p) => p.kind === "variant")).toHaveLength(1);
    for (const product of products) {
      const entry = priceGuide(product.id);
      expect(entry.kind, product.id).toBe(product.links.costco ? "retail" : product.id === tin ? "variant" : "msrp");
      expect(entry.cents).toBeGreaterThan(0);
      expect(Number.isInteger(entry.cents)).toBe(true);
      for (const url of [entry.source, entry.source2]) {
        if (url) expect(new URL(url).protocol).toBe("https:");
      }
      if (product.name === "Elite Trainer Box") expect(entry.cents).toBe(4999);
      if (product.name === "Booster Bundle") expect(entry.cents).toBe(2694);
      if (product.links.costco) expect(entry.source).toBe(product.links.costco);
    }
    for (const id of ["__proto__", "toString", "not-a-product"]) expect(() => priceGuide(id)).toThrow();
  });

  it.each([
    ["30th-celebration-binder-collection", 3199],
    ["phantasmal-flames-booster-bundle", 2694],
    ["white-flare-elite-trainer-box", 4999],
    ["ascended-heroes-premium-poster-collection", 4999],
  ] as const)("uses one MSRP cap for %s across its retailers and variants", (id, cents) => {
    expect(priceGuide(id)).toMatchObject({ kind: "msrp", cents });
    expect(setupState({ add: id, msrp: "1" })).toMatchObject({ ids: [id], caps: { [id]: cents } });
  });

  it("keeps multipacks, individual collections and tin sizes separate", () => {
    const cases: Record<string, number> = {
      "30th-celebration-ultra-premium-collection": 17999,
      "30th-celebration-ultra-premium-collection-2-pack-day-and-night": 28799,
      "30th-celebration-elite-trainer-box-and-booster-bundle-2-pack": 12599,
      "30th-celebration-mini-tin": 999,
      "30th-celebration-tin": 2999,
      "30th-celebration-ex-box": 2199,
      "30th-celebration-mew-figure-collection": 2999,
      "30th-celebration-mewtwo-figure-collection": 2999,
      "30th-celebration-ditto-premium-collection": 3999,
      "30th-celebration-poster-collection": 1499,
      "prismatic-evolutions-super-premium-collection": 8999,
    };
    for (const [id, cents] of Object.entries(cases)) expect(priceGuide(id).cents, id).toBe(cents);
  });

  it("distinguishes Target’s five-pack retail price from the four-pack MSRP in stock and AI data", () => {
    const listing = listings.find((l) => l.product.id === tin && l.store === "target")!;
    expect(listing.sku).toBe("1010892069");
    expect(priceGuide(tin)).toMatchObject({ kind: "variant", source: listing.url, cents: 2999, fourPackMsrp: 2199 });
    expect(details(listing.product, "target")).toMatchObject({
      description: expect.stringContaining("five 30th Celebration booster packs"), source: listing.url,
    });
    for (const full of [true, false]) {
      expect(pokemonLinks(full)).toContain("4 packs · US MSRP $21.99. 5 packs · Target reference $29.99.");
    }
    const now = Date.now();
    const rows = observations([{ listing: listing.key, confirmed_at: new Date(now).toISOString(), price_cents: 2999,
      outcome: "watching", last_positive: null, first_negative: null }], now);
    expect(rows[0]).toMatchObject({ price: 2999, msrp: null });
  });

  it("avoids a universal tin limit on legacy and bulk shortcuts and keeps manual caps", () => {
    const query = { add: tin, msrp: "1" };
    expect(setupState(query).caps).toEqual({});
    for (const cents of [2199, 2999, 2400]) {
      expect(setupState(query, [tin], { [tin]: cents }).caps).toEqual({ [tin]: cents });
      expect(setupState({ picks: tin, caps: String(cents) }).caps).toEqual({ [tin]: cents });
    }
    const ids = [tin, "30th-celebration-mini-tin"];
    const controls = { ...priceControls(ids, {}), change: vi.fn() };
    const html = renderToStaticMarkup(createElement(MaxPrice, { productId: tin, product: "Tin", value: "", controls }));
    expect(html).toContain("4 packs $21.99");
    expect(html).toContain("5 packs $29.99");
    expect(html).not.toMatch(/MSRP|10%/);
    const bulk = renderToStaticMarkup(createElement(MaxPriceHelp, { ids, controls }));
    expect(bulk).toContain("Use MSRP where available");
  });

  it.each([
    ["perfect-order-elite-trainer-box-and-booster-bundle-2-pack", "2007493", "4201042378", 12499],
    ["ascended-heroes-5-mini-tins-and-5-promo-cards-2-pack", "2007495", "4201046749", 8699],
    ["30th-celebration-mew-and-mewtwo-figure-collection-2-pack", "2007498", "4201057705", 5099],
  ] as const)("maps the whole Costco multipack %s to its exact offer without accepting a price cap", (id, sku, page, cents) => {
    const url = "https://www.costco.com/p/-/" + page;
    expect(listings.filter((l) => l.product.id === id)).toMatchObject([{ sku, key: "costco-" + sku, url }]);
    expect(priceGuide(id)).toMatchObject({ kind: "retail", source: url, cents });
    expect(setupState({ add: id, msrp: "1" })).toMatchObject({ ids: [id], caps: {} });
    expect(setupState({ picks: id, caps: String(cents) }).caps).toEqual({});
    expect(validCaps([id], { [id]: cents })).toBe(false);
  });

  it("renders prices, sources, stock and alert links without reporting prices as live offers", () => {
    const html = renderToStaticMarkup(createElement(PriceGuide));
    const schema = Array.from(html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g), (m) => JSON.parse(m[1]));
    const list = schema.find((s) => s["@type"] === "ItemList");
    expect(list.url).toBe(base + priceGuidePath);
    expect(list.numberOfItems).toBe(products.length);
    expect(list.itemListElement).toHaveLength(products.length);
    const reviewed = html.match(/<time dateTime="([^"]+)">([^<]+)<\/time>/);
    expect(reviewed?.[1]).toBe(priceGuideDate);
    expect(new Date(reviewed![2] + " UTC").toISOString().slice(0, 10)).toBe(priceGuideDate);
    expect(html).not.toMatch(/<h1\b|"@type":"Offer"|"availability"|%/);
    expect(schema.some((s) => s["@type"] === "FAQPage" && JSON.stringify(s).includes(timingFaq.a))).toBe(true);
    for (const product of products) {
      const price = priceGuide(product.id);
      const usd = "$" + priceText(price.cents);
      const row = html.split('<li id="' + product.id + '"')[1]?.split("</li>")[0];
      expect(row, product.id).toContain('href="' + product.path + '"');
      expect(row).toContain('href="' + setupPath + "?add=" + product.id + (price.kind === "msrp" ? '&amp;msrp=1"' : '"'));
      expect(row).toContain(price.kind === "msrp" ? "Set price alert" : "Set stock alert");
      expect(row).toContain('href="' + price.source + '"');
      if (price.source2) expect(row).toContain('href="' + price.source2 + '"');
      expect(row).toContain(usd);
      if (price.kind === "variant") {
        expect(row).toContain("4 packs · US MSRP $21.99");
        expect(row).toContain("5 packs · Target reference");
        expect(row).not.toContain("Costco");
      } else {
        expect(row).toContain(price.kind === "msrp" ? "US MSRP" : "Costco online reference");
      }
      expect(list.itemListElement).toContainEqual(expect.objectContaining({
        name: product.title,
        url: base + product.path,
        description: expect.stringContaining(usd + " USD"),
      }));
    }
  });
});
