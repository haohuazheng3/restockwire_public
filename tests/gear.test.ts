/**
 * Apple HomeView and Apple TV 4K. Both came onto the site on 2026-12-07 and left it on 2026-12-11
 * (lib/apple/offered.ts): no stock page, no answer page, no alert option, no chip. Their rows still arrive through
 * the relay, so the catalogue keeps their part numbers and the contract of the first half of this file holds as
 * before: phone lists and phone figures do not move, and a statistic that names no parts counts phones. The
 * low-level helpers still turn a rule on either product into parts; the save request no longer accepts one.
 *
 * The Mac Studio (2026-12-12) is the third product the catalogue knows and the first the site never carried: the
 * polling cluster reads it, its rows arrive, and it is defined for one purpose, staying out of phone figures.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  ALL_GEAR_PART_NUMBERS, ALL_MODELS, ALL_PART_NUMBERS, CATALOG, GEAR, GEAR_CATALOG, GEAR_PART_NUMBERS, MODELS, PART_INDEX, STORES,
  appleBuyUrl, catalogFor, catalogOf, colorsFor, gearOf, gearPartsOf, isGearKey, itemFor, modelByKey, modelKeyFor, partNumbersForStore, partNumbersOf,
  phoneKeyFor, priceFor, productModelByKey, storagesFor, storesOf,
} from "@/lib/apple/catalog";
import { COUNTRIES, INTL_CODES, formatPrice } from "@/lib/apple/countries";
import { GEAR_PRODUCTS, PHONE_PRODUCTS, PRODUCTS, productBySlug, productFor } from "@/lib/seo/products";
import { publicRouteCheck } from "@/lib/seo/routes";
import { OFFERED_GEAR, OFFERED_MODELS, isOfferedGear } from "@/lib/apple/offered";
import { GEAR_COUNTRY_QUESTION_SLUGS, GEAR_QUESTIONS, GEAR_QUESTION_SLUGS } from "@/content/gear-questions";
import { treeOf } from "@/lib/seo/tree";
import { countryScope, countryStoreNumbers } from "@/lib/stock/queries";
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
const STUDIO = ["MHL64LL/A", "MHL74LL/A"];
const EVERYWHERE = ["us", ...INTL_CODES] as const;

describe("the catalogue gains two products and the phone lists stay put", () => {
  it("has seven US parts priced $299, and the Mac Studio's two behind them", () => {
    expect(GEAR_PART_NUMBERS).toEqual([...HOMEVIEW, TV, ...STUDIO]);
    expect(GEAR_CATALOG.map((c) => c.price)).toEqual([...Array(7).fill(299), 2499, 5499]);
    expect(catalogFor("mac-studio")).toMatchObject([{ storage: "M5 Max", color: "Silver", partNumber: STUDIO[0] }, { storage: "M5 Ultra", color: "Silver", partNumber: STUDIO[1] }]);
    expect(storagesFor("homeview")).toEqual(["Tabletop", "Wall-mounted"]);
    expect(colorsFor("homeview", "Tabletop")).toHaveLength(4);
    expect(colorsFor("homeview", "Wall-mounted")).toEqual(["Silver", "Space Gray"]);
    expect(catalogFor("apple-tv-4k")).toMatchObject([{ storage: "128GB", partNumber: TV }]);
  });
  it("still counts 3 phone models and 40 phone parts", () => {
    expect(MODELS.map((m) => m.key)).toEqual(["duo", "18-pro", "18-pro-max"]);
    expect(ALL_MODELS.map((m) => m.key)).toEqual(["duo", "18-pro", "18-pro-max", "homeview", "apple-tv-4k", "mac-studio"]);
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
    // A Mac Studio part must never read as a phone: the fallback of modelKeyFor is "18-pro".
    expect(STUDIO.map((p) => modelKeyFor(PART_INDEX.get(p)!.model))).toEqual(["mac-studio", "mac-studio"]);
    expect([phoneKeyFor("Mac Studio"), isGearKey("mac-studio")]).toEqual([null, true]);
    for (const cc of INTL_CODES) for (const i of catalogFor("mac-studio", cc)) expect(phoneKeyFor(i.model), `${cc} ${i.partNumber}`).toBeNull();
  });
  it("gives the Apple TV 4K to all 19 countries, the Apple HomeView to five, and knows the Mac Studio's two parts in each", () => {
    expect(EVERYWHERE).toHaveLength(19);
    expect(EVERYWHERE.filter((cc) => catalogFor("homeview", cc).length > 0)).toEqual(["us", "ca", "uk", "au", "sg"]);
    for (const cc of INTL_CODES) {
      const hv = catalogFor("homeview", cc).length;
      expect([0, 6], cc).toContain(hv);
      expect(catalogFor("apple-tv-4k", cc), cc).toHaveLength(1);
      expect(catalogFor("mac-studio", cc).map((c) => c.storage), cc).toEqual(["M5 Max", "M5 Ultra"]);
      expect(gearOf(cc), cc).toHaveLength(hv + 1 + 2);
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
    expect(ALL_GEAR_PART_NUMBERS.slice(0, 9)).toEqual(GEAR_PART_NUMBERS);
    // 2 US parts and 26 abroad: 13 part-number pairs for 18 countries (Germany, France, the Netherlands, Austria and Belgium share one; Hong Kong and Singapore another).
    expect(ALL_GEAR_PART_NUMBERS.filter((p) => /^MHL[67]4/.test(p))).toHaveLength(28);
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
    expect(appleBuyUrl(itemFor("MHL74J/A", "jp")!, "jp")).toBe("https://www.apple.com/jp/shop/buy-mac/mac-studio");
  });
  it("ships the same parts in the data files and in the three migrations", () => {
    const sqlParts = (f: string) => [...readFileSync(join(process.cwd(), "drizzle", f), "utf8").matchAll(/\('([A-Z0-9]+\/[A-Z])'/g)].map((m) => m[1]);
    const studio = (p: string) => /^MHL[67]4/.test(p);
    expect(sqlParts("0026_gear_skus.sql").sort()).toEqual(GEAR_PART_NUMBERS.filter((p) => !studio(p)).sort());
    expect(sqlParts("0027_gear_skus_intl.sql").sort()).toEqual(ALL_GEAR_PART_NUMBERS.slice(9).filter((p) => !studio(p)).sort());
    expect(sqlParts("0028_mac_studio_skus.sql").sort()).toEqual(ALL_GEAR_PART_NUMBERS.filter(studio).sort());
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
    // The Mac Studio's parts of every country on the wire are in it: its rows never count as phone stock or phone restocks.
    for (const cc of EVERYWHERE) for (const i of catalogFor("mac-studio", cc)) expect(q.params, `${cc} ${i.partNumber}`).toContain(i.partNumber);
    for (const p of STUDIO) expect(ALL_PART_NUMBERS).not.toContain(p);
    for (const cc of INTL_CODES) for (const i of catalogFor("mac-studio", cc)) expect(partNumbersOf(cc), cc).not.toContain(i.partNumber);
  });
  it("is applied by the reads that take no part list", () => {
    const src = (f: string) => readFileSync(join(process.cwd(), "src", "lib", f), "utf8");
    expect(src("stock/fallback.ts")).toContain("${notGear()}");
    expect(src("content/siteFacts.ts").match(/\$\{notGear\(\)\}/g)).toHaveLength(3);
    // RestockWire's own store ranking and store comparison count restocks per store.
    expect(src("content/insight.ts")).toContain("and ${notGear()}");
  });
});

describe("the site carries none of the three products", () => {
  it("offers the three phones and nothing else", () => {
    expect(OFFERED_GEAR).toEqual([]);
    expect(OFFERED_MODELS.map((m) => m.key)).toEqual(["duo", "18-pro", "18-pro-max"]);
    expect([isOfferedGear("homeview"), isOfferedGear("apple-tv-4k"), isOfferedGear("mac-studio"), isOfferedGear("duo")]).toEqual([false, false, false, false]);
    // The catalogue still knows all three, which is what keeps their rows out of phone figures.
    expect(GEAR.map((g) => g.key)).toEqual(["homeview", "apple-tv-4k", "mac-studio"]);
    expect(ALL_GEAR_PART_NUMBERS.length).toBeGreaterThan(9);
  });
  it("has no stock page for either one, in any country or language", () => {
    expect(GEAR_PRODUCTS).toEqual([]);
    expect(PRODUCTS).toEqual(PHONE_PRODUCTS);
    expect(PHONE_PRODUCTS).toHaveLength(65);
    for (const slug of ["apple-homeview", "apple-homeview-tabletop", "apple-homeview-wall-mounted-space-gray", "apple-tv-4k", "mac-studio", "mac-studio-m5-max", "mac-studio-m5-ultra"]) expect(productBySlug(slug), slug).toBeUndefined();
    for (const cc of INTL_CODES) {
      const t = treeOf(cc);
      expect(t.products, cc).toHaveLength(65);
      expect(t.products.some((x) => isGearKey(x.model)), cc).toBe(false);
      expect([t.productBySlug("apple-homeview"), t.productBySlug("apple-tv-4k"), t.productBySlug("mac-studio")], cc).toEqual([undefined, undefined, undefined]);
    }
    for (const path of [
      "/in-stock/apple-homeview", "/in-stock/apple-homeview-tabletop-silver", "/in-stock/apple-tv-4k", "/in-stock/apple-tv-4k/california",
      "/uk/in-stock/apple-homeview", "/jp/in-stock/apple-tv-4k", "/ja-jp/in-stock/apple-tv-4k", "/fr-ca/in-stock/apple-homeview-tabletop",
      "/in-stock/mac-studio", "/in-stock/mac-studio-m5-ultra", "/in-stock/mac-studio/texas", "/de/in-stock/mac-studio", "/de-de/in-stock/mac-studio-m5-max",
    ]) expect(publicRouteCheck(path), path).toEqual({ notFound: true });
    expect(publicRouteCheck("/in-stock/iphone-duo")).toBeNull();
    expect(publicRouteCheck("/uk/in-stock/iphone-duo")).toBeNull();
  });
  it("sends a link that still names one of them to a phone page", () => {
    expect(productFor("apple-tv-4k", "128GB", "Black").slug).toBe("iphone-duo");
    expect(productFor("homeview", "Wall-mounted", "Silver").slug).toBe("iphone-duo");
    expect(productFor("mac-studio", "M5 Ultra", "Silver").slug).toBe("iphone-duo");
    expect(isGearKey(treeOf("au").productFor("homeview").model)).toBe(false);
    expect(productFor("duo", "512GB").slug).toBe("iphone-duo-512gb");
  });
  it("has no answer page: empty registry, no route file, a 404 from the route check", () => {
    expect([GEAR_QUESTIONS, GEAR_QUESTION_SLUGS, GEAR_COUNTRY_QUESTION_SLUGS]).toEqual([[], [], []]);
    const app = join(process.cwd(), "src", "app");
    const left = [...readdirSync(app), ...readdirSync(join(app, "[cc]"))].filter((d) => /apple-(homeview|tv-4k)|mac-studio/.test(d));
    expect(left).toEqual([]);
    expect(existsSync(join(process.cwd(), "src", "components", "pages", "GearQuestionPage.tsx"))).toBe(false);
    for (const path of [
      "/when-does-apple-homeview-restock", "/is-apple-tv-4k-back-in-stock", "/apple-homeview-most-restocked-versions", "/where-to-buy-apple-tv-4k-today",
      "/uk/when-does-apple-homeview-restock", "/jp/when-does-apple-tv-4k-restock", "/when-does-mac-studio-restock", "/where-to-buy-mac-studio-today",
    ]) expect(publicRouteCheck(path), path).toEqual({ notFound: true });
    expect(publicRouteCheck("/when-does-iphone-duo-restock")).toBeNull();
  });
  it("keeps the two products' sentences honest for the day one comes back", () => {
    expect(GEAR_CHECKS).toContain(`${SPEED.checkSec}-second`);
    expect(GEAR_CHECKS).toContain(`${SPEED.fastSec}-second`);
    expect(gearIntro("apple-tv-4k", "Apple TV 4K", 7, 269)).toMatch(/^Right now the Apple TV 4K is listed for pickup at 7 of the 269 Apple Stores in the US\. /);
    // The Mac Studio has no sentences here: it never had a page (GEAR_COPY has the two products that did).
    expect(Object.keys(GEAR_COPY)).toEqual(["homeview", "apple-tv-4k"]);
    for (const key of ["homeview", "apple-tv-4k"] as const) {
      expect(GEAR_COPY[key].faq.length).toBeGreaterThanOrEqual(3);
      const abroad = JSON.stringify(gearCopy(key, { inName: "in Japan", price: "¥49,800" }));
      expect(abroad).toContain("¥49,800");
      expect(abroad).not.toMatch(/\$299|once a minute|fastest/i);
    }
    expect(GEAR_LISTING_TIME).not.toMatch(/minute/);
  });
  it("gives the live 'checked … ago' counter to phones only", () => {
    expect(parseLiveKey(liveKey({ model: "duo" })!)).toEqual({ model: "duo", stores: [] });
    expect(parseLiveKey("m:apple-tv-4k")).toBeNull();
    expect(parseLiveKey("m:homeview|s:R085")).toBeNull();
    expect(parseLiveKey("c:uk|m:apple-tv-4k")).toBeNull();
    expect(parseLiveKey("m:mac-studio")).toBeNull();
  });
  it("leaves both out of the map's rows", () => {
    const src = readFileSync(join(process.cwd(), "src", "lib", "stock", "queries.ts"), "utf8");
    expect(src).toContain("const gear = OFFERED_GEAR.flatMap((g) => partNumbersFor(g.key, [], [], country));");
    expect(readFileSync(join(process.cwd(), "src", "components", "pages", "MapPage.tsx"), "utf8")).not.toContain("gearOf(");
  });
});

describe("alert rules: the helpers still resolve the two products, the site takes no such rule", () => {
  const us = STORES[0].storeNumber, uk = storesOf("uk")[0].storeNumber, de = storesOf("de")[0].storeNumber;
  const sub: SubRow = { userId: "m1", plan: "plus", status: "active", alertLimit: 10 };
  const rule = (o: Partial<RuleRow>): RuleRow => ({ id: "r", userId: "m1", active: true, paused: false, createdAt: new Date("2026-12-06T00:00:00Z"), model: "homeview", storages: ["Wall-mounted"], colors: ["Silver"], storeNumbers: [us], ...o });
  it("are turned down by the save request, like any product the site does not carry", () => {
    expect(Body.safeParse({ items: [{ model: "apple-tv-4k", storage: "128GB", color: "Black" }], storeNumbers: [us] }).success).toBe(false);
    expect(Body.safeParse({ items: [{ model: "homeview", storage: "Tabletop", color: "Starlight" }], storeNumbers: [us] }).success).toBe(false);
    expect(Body.safeParse({ items: [{ model: "mac-studio", storage: "M5 Max", color: "Silver" }], storeNumbers: [us] }).success).toBe(false);
    expect(Body.safeParse({ items: [{ model: "airtag", storage: "x", color: "y" }], storeNumbers: [us] }).success).toBe(false);
    expect(Body.safeParse({ items: [{ model: "duo", storage: "512GB", color: "Black" }], storeNumbers: [us] }).success).toBe(true);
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
  it("are absent from the alert panel in every country", () => {
    for (const cc of ["us", "uk", "de", "jp"] as const) {
      const cat = buildPhoneCatalog(cc);
      expect(Object.keys(cat.configs).sort(), cc).toEqual(["18-pro", "18-pro-max", "duo"]);
      expect(cat.configs.duo.length, cc).toBeGreaterThan(0);
    }
  });
  it("open on the default phone when an old alert link still names one of them", () => {
    const q = (o: Record<string, string>) => (k: string) => o[k];
    expect(wizardStartFrom(q({ model: "homeview", storage: "Tabletop", color: "Silver" }))).toMatchObject({ requested: false, initialModel: "duo" });
    expect(wizardStartFrom(q({ model: "apple-tv-4k" }))).toMatchObject({ requested: false, initialModel: "duo" });
    expect(wizardStartFrom(q({ model: "mac-studio", storage: "M5 Max" }))).toMatchObject({ requested: false, initialModel: "duo" });
    expect(wizardStartFrom(q({ model: "18-pro" }))).toMatchObject({ requested: true, initialModel: "18-pro" });
    // No model is preselected, so the panel opens on its default phone.
    expect(startFromPool(q({ model: "homeview", storage: "Wall-mounted" }), [], buildPhoneCatalog("us").configs)).toMatchObject({ model: undefined, storage: undefined });
    expect(startFromPool(q({ model: "apple-tv-4k" }), [], buildPhoneCatalog("de").configs).model).toBeUndefined();
    expect(startFromPool(q({ model: "18-pro" }), [], buildPhoneCatalog("us").configs).model).toBe("18-pro");
  });
});
