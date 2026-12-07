/**
 * Apple HomeView and Apple TV 4K on the wire (2026-12-06). The contract: phone lists and phone figures do not move;
 * each country gets the products its Apple Stores carry; a statistic that names no parts counts phones; an alert
 * rule on either product behaves as a phone rule does, down to the 5-second lane.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  ALL_GEAR_PART_NUMBERS, ALL_MODELS, ALL_PART_NUMBERS, CATALOG, GEAR, GEAR_CATALOG, GEAR_PART_NUMBERS, MODELS, PART_INDEX, STORES,
  appleBuyUrl, catalogFor, catalogOf, colorsFor, gearOf, gearPartsOf, isGearKey, itemFor, modelByKey, modelKeyFor, partNumbersForStore, partNumbersOf,
  phoneKeyFor, priceFor, productModelByKey, storagesFor, storesOf,
} from "@/lib/apple/catalog";
import { COUNTRIES, INTL_CODES, formatPrice } from "@/lib/apple/countries";
import { GEAR_PRODUCTS, PHONE_PRODUCTS, US, productBySlug, productFor } from "@/lib/seo/products";
import { treeOf } from "@/lib/seo/tree";
import { facetsFor, indexStock, storeLines } from "@/lib/seo/productData";
import { productDescription, productJsonLdFor, productTitle } from "@/lib/seo/productCopy";
import { countryScope, countryStoreNumbers, type PartStatus } from "@/lib/stock/queries";
import { notGear } from "@/lib/stock/phoneOnly";
import { targetsFromRules, type RuleRow, type SubRow } from "@/lib/stock/fastlane";
import { ruleMatches } from "@/lib/stock/notify";
import { Body, ruleConfig, unsoldAt } from "@/app/api/watches/route";
import { buildPhoneCatalog } from "@/components/alerts/catalog";
import { startFromPool } from "@/lib/alertStart";
import { wizardStartFrom } from "@/lib/wizardStart";
import { liveKey, parseLiveKey } from "@/lib/liveScope";
import { GEAR_CHECKS, GEAR_COPY, GEAR_LISTING_TIME, gearCopy, gearIntro } from "@/content/gear-pages";
import { SPEED } from "@/lib/plans";

const HOMEVIEW = ["MDH14LL/A", "MDH24LL/A", "MDH34LL/A", "MDH44LL/A", "MDV64LL/A", "MDV74LL/A"];
const TV = "MLFF4LL/A";
const EVERYWHERE = ["us", ...INTL_CODES] as const;

describe("the catalogue gains two products and the phone lists stay put", () => {
  it("has seven US parts priced $299", () => {
    expect(GEAR_PART_NUMBERS).toEqual([...HOMEVIEW, TV]);
    expect(GEAR_CATALOG.map((c) => c.price)).toEqual(Array(7).fill(299));
    expect(storagesFor("homeview")).toEqual(["Tabletop", "Wall-mounted"]);
    expect(colorsFor("homeview", "Tabletop")).toHaveLength(4);
    expect(colorsFor("homeview", "Wall-mounted")).toEqual(["Silver", "Space Gray"]);
    expect(catalogFor("apple-tv-4k")).toMatchObject([{ storage: "128GB", partNumber: TV }]);
  });
  it("still counts 3 phone models and 40 phone parts", () => {
    expect(MODELS.map((m) => m.key)).toEqual(["duo", "18-pro", "18-pro-max"]);
    expect(ALL_MODELS.map((m) => m.key)).toEqual(["duo", "18-pro", "18-pro-max", "homeview", "apple-tv-4k"]);
    expect(CATALOG).toHaveLength(40);
    expect(ALL_PART_NUMBERS).toHaveLength(40);
    expect(catalogOf("us")).toHaveLength(40);
    expect(partNumbersOf("us")).toEqual(ALL_PART_NUMBERS);
    expect(GEAR_PART_NUMBERS.filter((p) => ALL_PART_NUMBERS.includes(p))).toEqual([]);
    expect(modelByKey("apple-tv-4k")).toBeUndefined();
    expect(productModelByKey("apple-tv-4k")?.name).toBe("Apple TV 4K");
  });
  it("resolves a part to its product and keeps phone lookups for phones", () => {
    expect(HOMEVIEW.map((p) => modelKeyFor(PART_INDEX.get(p)!.model))).toEqual(Array(6).fill("homeview"));
    expect(modelKeyFor(itemFor(TV)!.model)).toBe("apple-tv-4k");
    expect([phoneKeyFor("Apple HomeView"), phoneKeyFor("Apple TV 4K"), phoneKeyFor("iPhone Duo")]).toEqual([null, null, "duo"]);
    expect([isGearKey("homeview"), isGearKey("apple-tv-4k"), isGearKey("18-pro")]).toEqual([true, true, false]);
  });
  it("gives the Apple TV 4K to all 19 countries and the Apple HomeView to five", () => {
    expect(EVERYWHERE).toHaveLength(19);
    expect(EVERYWHERE.filter((cc) => catalogFor("homeview", cc).length > 0)).toEqual(["us", "ca", "uk", "au", "sg"]);
    for (const cc of INTL_CODES) {
      const hv = catalogFor("homeview", cc).length;
      expect([0, 6], cc).toContain(hv);
      expect(catalogFor("apple-tv-4k", cc), cc).toHaveLength(1);
      expect(gearOf(cc), cc).toHaveLength(hv + 1);
      for (const item of gearOf(cc)) {
        expect(item.currency, cc).toBe(COUNTRIES[cc].currency);
        expect(priceFor(item.partNumber, cc), cc).toBe(item.price);
        expect(partNumbersOf(cc), cc).not.toContain(item.partNumber);
      }
    }
    expect(formatPrice(COUNTRIES.uk, catalogFor("homeview", "uk")[0].price)).toBe("£299");
    // A part number shared by several countries carries each country's own price.
    expect([priceFor("MLFF4FD/A", "de"), priceFor("MLFF4FD/A", "ch")]).toEqual([349, 299]);
    expect(new Set(ALL_GEAR_PART_NUMBERS).size).toBe(ALL_GEAR_PART_NUMBERS.length);
    expect(ALL_GEAR_PART_NUMBERS.slice(0, 7)).toEqual(GEAR_PART_NUMBERS);
  });
  it("picks the store's own country when a rule is turned into parts", () => {
    const [us, uk, de] = [STORES[0], storesOf("uk")[0], storesOf("de")[0]].map((s) => s.storeNumber);
    expect(partNumbersForStore(us, "homeview", ["Tabletop"], ["Silver"])).toEqual(["MDH14LL/A"]);
    expect(partNumbersForStore(uk, "homeview", ["Tabletop"], ["Silver"])).toEqual(["MDH14B/A"]);
    expect(partNumbersForStore(de, "homeview", ["Tabletop"], ["Silver"])).toEqual([]);
    expect(partNumbersForStore(de, "apple-tv-4k", [], [])).toEqual(["MLFF4FD/A"]);
  });
  it("points at apple.com's buy page in the right country", () => {
    expect(appleBuyUrl(itemFor("MDH14LL/A")!)).toBe("https://www.apple.com/shop/buy-home/apple-homeview");
    expect(appleBuyUrl(itemFor("MLFF4J/A", "jp")!, "jp")).toBe("https://www.apple.com/jp/shop/buy-tv/apple-tv-4k");
    expect(appleBuyUrl(itemFor("MDH14B/A", "uk")!, "uk")).toBe("https://www.apple.com/uk/shop/buy-home/apple-homeview");
  });
  it("ships the same parts in the data files and in the two migrations", () => {
    const sqlParts = (f: string) => [...readFileSync(join(process.cwd(), "drizzle", f), "utf8").matchAll(/\('([A-Z0-9]+\/[A-Z])'/g)].map((m) => m[1]);
    expect(sqlParts("0026_gear_skus.sql").sort()).toEqual([...GEAR_PART_NUMBERS].sort());
    expect(sqlParts("0027_gear_skus_intl.sql").sort()).toEqual(ALL_GEAR_PART_NUMBERS.slice(7).sort());
  });
});

describe("a figure that names no parts is a phone figure", () => {
  const three = STORES.slice(0, 3).map((s) => s.storeNumber);
  it("turns a bare store list, or a bare country, into phone parts", () => {
    expect(countryScope("us", three, null)).toEqual({ stores: three, parts: ALL_PART_NUMBERS });
    expect(countryScope("us", null, null)).toEqual({ stores: null, parts: ALL_PART_NUMBERS });
    expect(countryScope("jp", null, null)).toEqual({ stores: null, parts: partNumbersOf("jp") });
    expect(countryScope("de", null, null).parts).toEqual(partNumbersOf("de"));
  });
  it("hands a product page exactly the parts it asked for", () => {
    expect(countryScope("us", three, HOMEVIEW)).toEqual({ stores: three, parts: HOMEVIEW });
    expect(countryScope("us", null, [TV])).toEqual({ stores: null, parts: [TV] });
  });
  it("adds the store list when a part number belongs to more than one country", () => {
    expect(countryScope("fr", null, ["MLFF4FD/A"])).toEqual({ stores: countryStoreNumbers("fr"), parts: ["MLFF4FD/A"] });
    expect(countryScope("sg", null, gearPartsOf("sg")).stores).toEqual(countryStoreNumbers("sg"));
    expect(countryScope("jp", null, ["MLFF4J/A"])).toEqual({ stores: null, parts: ["MLFF4J/A"] });
  });
  it("renders the exclusion over every country's parts", () => {
    const q = new PgDialect().sqlToQuery(notGear());
    expect(q.sql).toMatch(/^part_number not in \(\$1, \$2/);
    expect(q.params).toEqual(ALL_GEAR_PART_NUMBERS);
  });
  it("is applied by the reads that take no part list", () => {
    const src = (f: string) => readFileSync(join(process.cwd(), "src", "lib", f), "utf8");
    expect(src("stock/fallback.ts")).toContain("${notGear()}");
    expect(src("content/siteFacts.ts").match(/\$\{notGear\(\)\}/g)).toHaveLength(3);
    // RestockWire's own store ranking and store comparison count restocks per store.
    expect(src("content/insight.ts")).toContain("and ${notGear()}");
  });
});

describe("product pages under /in-stock", () => {
  it("lists ten pages: nine for the HomeView, one for the Apple TV 4K", () => {
    expect(GEAR_PRODUCTS.map((p) => p.slug)).toEqual([
      "apple-homeview", "apple-homeview-tabletop", "apple-homeview-wall-mounted",
      "apple-homeview-tabletop-rose-pink", "apple-homeview-tabletop-silver", "apple-homeview-tabletop-space-gray", "apple-homeview-tabletop-starlight",
      "apple-homeview-wall-mounted-silver", "apple-homeview-wall-mounted-space-gray",
      "apple-tv-4k",
    ]);
    expect([...productBySlug("apple-homeview")!.parts].sort()).toEqual(HOMEVIEW);
    expect(productBySlug("apple-homeview-wall-mounted-space-gray")).toMatchObject({ kind: "config", parts: ["MDV74LL/A"] });
    expect(productBySlug("apple-tv-4k")).toMatchObject({ kind: "model", parts: [TV] });
    expect(PHONE_PRODUCTS.filter((p) => isGearKey(p.model))).toEqual([]);
    expect(PHONE_PRODUCTS).toHaveLength(65);
  });
  it("sends an option that has no page to the closest one that does", () => {
    expect(productFor("apple-tv-4k", "128GB", "Black").slug).toBe("apple-tv-4k");
    expect(productFor("homeview", undefined, "Starlight").slug).toBe("apple-homeview");
    expect(productFor("homeview", "Wall-mounted", "Rose Pink").slug).toBe("apple-homeview-wall-mounted");
    expect(productFor("homeview", "Wall-mounted", "Silver").slug).toBe("apple-homeview-wall-mounted-silver");
  });
  it("builds each country's tree from what that country sells", () => {
    const au = treeOf("au");
    expect(au.products.slice(65).map((x) => x.slug)).toEqual(GEAR_PRODUCTS.map((x) => x.slug));
    expect(au.productBySlug("apple-homeview")?.parts).toHaveLength(6);
    const kr = treeOf("kr");
    expect(kr.products.slice(65).map((x) => x.slug)).toEqual(["apple-tv-4k"]);
    expect(kr.productBySlug("apple-homeview")).toBeUndefined();
    expect(isGearKey(kr.productFor("homeview").model)).toBe(false);
    for (const cc of INTL_CODES) expect(treeOf(cc).products.slice(0, 65).some((x) => isGearKey(x.model)), cc).toBe(false);
  });
  it("offers chips for the two products, and only where a page exists", () => {
    const row = (store: string, part: string, on: boolean): PartStatus => ({ storeNumber: store, partNumber: part, status: on ? "available" : "unavailable", quote: null, since: null, lastCheckedAt: "2026-12-06T12:00:00.000Z", lastAvailableAt: on ? "2026-12-06T12:00:00.000Z" : null });
    const [a, b] = STORES;
    const ix = indexStock({ homeview: [row(a.storeNumber, "MDH44LL/A", true), row(b.storeNumber, "MDH44LL/A", false)], "apple-tv-4k": [row(a.storeNumber, TV, true), row(b.storeNumber, TV, true)] });
    const hv = facetsFor(ix, productBySlug("apple-homeview")!, US);
    expect(hv.models.map((f) => f.label)).toEqual(GEAR.map((g) => g.short));
    expect(hv.models.map((f) => f.count)).toEqual([1, 2]);
    expect(hv.storages.map((f) => f.label)).toEqual(["All", "Tabletop", "Wall-mounted"]);
    expect(hv.colors).toEqual([]);
    expect(facetsFor(ix, productBySlug("apple-homeview-tabletop")!, US).colors).toHaveLength(5);
    const tv = facetsFor(ix, productBySlug("apple-tv-4k")!, US);
    expect([tv.storages, tv.colors]).toEqual([[], []]);
    expect(facetsFor(ix, productBySlug("iphone-duo")!, US).models).toHaveLength(3);
    expect(storeLines(ix, productBySlug("apple-homeview")!, [a, b]).map((l) => l.available.length)).toEqual([1, 0]);
    const kr = treeOf("kr");
    expect(facetsFor(indexStock({ homeview: [], "apple-tv-4k": [] }), kr.productBySlug("apple-tv-4k")!, kr.root).models).toHaveLength(1);
  });
  it("names the product in every native dictionary's title", async () => {
    const { NATIVE_LOCALES } = await import("@/lib/i18n/locales");
    const { dict } = await import("@/lib/i18n/dict");
    for (const loc of NATIVE_LOCALES) {
      const t = treeOf(loc.cc);
      expect(String(dict(loc.lang).views.product.title(t.productBySlug("apple-tv-4k")!, t.root, 0)), loc.id).toContain("Apple TV 4K");
    }
  });
  it("writes head tags and structured data about the product, never about an iPhone", () => {
    const hv = productBySlug("apple-homeview")!;
    for (const text of [productTitle(hv, US, 12), productDescription(hv, US, 12, { week: 3 } as never)]) {
      expect(text).toContain("Apple HomeView");
      expect(text).not.toMatch(/iPhone/);
    }
    expect(productJsonLdFor(hv, US, 12)).toMatchObject({ name: "Apple HomeView", offers: { "@type": "AggregateOffer", lowPrice: 299, highPrice: 299, offerCount: 6 } });
    expect(productJsonLdFor(productBySlug("apple-tv-4k")!, US, 0)).toMatchObject({ sku: TV, offers: { "@type": "Offer", price: 299, availability: "https://schema.org/OutOfStock" } });
  });
  it("states the cadence from SPEED, the country and its price", () => {
    expect(GEAR_CHECKS).toContain(`${SPEED.checkSec}-second`);
    expect(GEAR_CHECKS).toContain(`${SPEED.fastSec}-second`);
    expect(gearIntro("apple-tv-4k", "Apple TV 4K", 7, 269)).toMatch(/^Right now the Apple TV 4K is listed for pickup at 7 of the 269 Apple Stores in the US\. /);
    expect(gearIntro("homeview", "Apple HomeView", 0, 39, { inName: "in the UK", price: "£299" })).toMatch(/^Right now the Apple HomeView is listed for pickup at none of the 39 Apple Stores in the UK\. .*£299/);
    for (const g of GEAR) {
      expect(GEAR_COPY[g.key].faq.length).toBeGreaterThanOrEqual(3);
      const abroad = JSON.stringify(gearCopy(g.key, { inName: "in Japan", price: "¥49,800" }));
      expect(abroad).toContain("¥49,800");
      expect(abroad).not.toMatch(/\$299|once a minute|fastest/i);
    }
    expect(GEAR_LISTING_TIME).not.toMatch(/minute/);
  });
  it("lets the live 'checked … ago' counter follow them", () => {
    expect(parseLiveKey(liveKey({ model: "apple-tv-4k" })!)).toEqual({ model: "apple-tv-4k", stores: [] });
    expect(parseLiveKey("m:homeview|s:R085")).toEqual({ model: "homeview", stores: ["R085"] });
  });
});

describe("alert rules on the two products", () => {
  const us = STORES[0].storeNumber, uk = storesOf("uk")[0].storeNumber, de = storesOf("de")[0].storeNumber;
  const sub: SubRow = { userId: "m1", plan: "plus", status: "active", alertLimit: 10 };
  const rule = (o: Partial<RuleRow>): RuleRow => ({ id: "r", userId: "m1", active: true, paused: false, createdAt: new Date("2026-12-06T00:00:00Z"), model: "homeview", storages: ["Wall-mounted"], colors: ["Silver"], storeNumbers: [us], ...o });
  it("are accepted by the save request; an unknown product is not", () => {
    expect(Body.safeParse({ items: [{ model: "apple-tv-4k", storage: "128GB", color: "Black" }], storeNumbers: [us] }).success).toBe(true);
    expect(Body.safeParse({ items: [{ model: "homeview", storage: "Tabletop", color: "Starlight" }], storeNumbers: [us] }).success).toBe(true);
    expect(Body.safeParse({ items: [{ model: "airtag", storage: "x", color: "y" }], storeNumbers: [us] }).success).toBe(false);
  });
  it("are refused for a store whose country has no such product", () => {
    const hv = [{ model: "homeview" as const, storage: "Tabletop", color: "Silver" }];
    expect([unsoldAt(hv, [us]), unsoldAt(hv, [uk])]).toEqual([null, null]);
    expect(unsoldAt(hv, [de])).toEqual(expect.any(String));
    expect(unsoldAt([{ model: "apple-tv-4k" as const, storage: "128GB", color: "Black" }], [uk, de])).toBeNull();
  });
  it("resolve to the country's part and price, and match that configuration alone", () => {
    const w = { model: "homeview", storages: ["Tabletop"], colors: ["Rose Pink"], storeNumbers: [us] };
    expect(ruleConfig(w)).toMatchObject({ partNumber: "MDH44LL/A", price: 299 });
    expect(ruleConfig({ ...w, storages: ["Wall-mounted"], colors: ["Silver"], storeNumbers: [uk] })).toMatchObject({ partNumber: "MDV64ZD/A", price: 299 });
    expect(ruleMatches(w, "homeview", "Tabletop", "Rose Pink", us)).toBe(true);
    expect(ruleMatches(w, "homeview", "Tabletop", "Starlight", us)).toBe(false);
    expect(ruleMatches(w, "apple-tv-4k", "128GB", "Black", us)).toBe(false);
  });
  it("move the store onto the 5-second lane with the product's part, in any country", () => {
    const targets = targetsFromRules([rule({}), rule({ id: "r2", model: "apple-tv-4k", storages: ["128GB"], colors: ["Black"] }), rule({ id: "r3", model: "apple-tv-4k", storages: ["128GB"], colors: ["Black"], storeNumbers: [de] })], [sub]);
    expect(targets.get(us)).toEqual(["MDV64LL/A", TV].sort());
    expect(targets.get(de)).toEqual(["MLFF4FD/A"]);
    expect(targetsFromRules([rule({})], []).size).toBe(0);
  });
  it("can be set up from the alert panel wherever the product is sold", () => {
    const usCat = buildPhoneCatalog("us");
    expect(usCat.configs.homeview?.map((c) => c.partNumber).sort()).toEqual(HOMEVIEW);
    expect(usCat.configs["apple-tv-4k"]).toHaveLength(1);
    expect(usCat.configs.duo.length).toBeGreaterThan(0);
    expect(buildPhoneCatalog("uk").configs["apple-tv-4k"]).toMatchObject([{ partNumber: "MLFF4B/A", price: 299 }]);
    const deCat = buildPhoneCatalog("de", "de");
    expect("homeview" in deCat.configs).toBe(false);
    expect(deCat.configs["apple-tv-4k"]).toHaveLength(1);
  });
  it("open preselected from a product page's alert link", () => {
    const q = (o: Record<string, string>) => (k: string) => o[k];
    expect(wizardStartFrom(q({ model: "homeview", storage: "Tabletop", color: "Silver" }))).toMatchObject({ requested: true, initialModel: "homeview", initialStorage: "Tabletop", initialColor: "Silver" });
    expect(wizardStartFrom(q({ model: "apple-tv-4k" }))).toMatchObject({ requested: true, initialModel: "apple-tv-4k" });
    expect(startFromPool(q({ model: "homeview", storage: "Wall-mounted" }), [], buildPhoneCatalog("us").configs)).toMatchObject({ model: "homeview", storage: "Wall-mounted" });
    expect(startFromPool(q({ model: "homeview", storage: "Wall-mounted" }), [], buildPhoneCatalog("de").configs)).toMatchObject({ model: "homeview", storage: undefined });
  });
});
