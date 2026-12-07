import { PRODUCTS } from "@/lib/seo/products";
import { GEAR_QUESTION_SLUGS } from "@/content/gear-questions";
import { NATIVE_LOCALES } from "@/lib/i18n/locales";
import { describe, expect, it } from "vitest";
import { publicRouteCheck } from "@/lib/seo/routes";
import { storesOf, storePath, placeTarget, statesWithStores, citiesWithStores, hasStatePage } from "@/lib/apple/catalog";
import { INTL_CODES } from "@/lib/apple/countries";
import sitemap, { countryEntries } from "@/app/sitemap";
import { switchHref, type SwitchCountry } from "@/components/site/CountrySwitcher";
import { hreflangFor } from "@/components/pages/shared";
import { liveKey, parseLiveKey } from "@/lib/liveScope";
import { alertHref as barHref } from "@/components/site/AlertBar";
import { alertHref } from "@/lib/seo/enrich";

const only = (cc: (typeof INTL_CODES)[number]) => storesOf(cc)[0];

describe("country routes (proxy: real 404 / 308 before the page streams)", () => {
  it("lets every country's home, index, regions, cities, stores, model pages, map and log through", () => {
    for (const cc of INTL_CODES) {
      expect(publicRouteCheck(`/${cc}`), cc).toBeNull();
      expect(publicRouteCheck(`/${cc}/live-map`), cc).toBeNull();
      expect(publicRouteCheck(`/${cc}/restock-log`), cc).toBeNull();
      expect(publicRouteCheck(`/${cc}/in-stock/iphone-duo`), cc).toBeNull();
      for (const s of storesOf(cc)) expect(publicRouteCheck(storePath(s)), storePath(s)).toBeNull();
    }
  });
  it("answers 404 for an unknown country, region, city, store, product or page", () => {
    expect(publicRouteCheck("/xx")).toEqual({ notFound: true });
    expect(publicRouteCheck("/zz/apple-stores")).toEqual({ notFound: true });
    expect(publicRouteCheck("/uk/apple-stores/narnia")).toEqual({ notFound: true });
    expect(publicRouteCheck("/uk/apple-stores/greater-london/atlantis")).toEqual({ notFound: true });
    expect(publicRouteCheck("/uk/apple-stores/greater-london/london/nope")).toEqual({ notFound: true });
    expect(publicRouteCheck("/uk/apple-stores/greater-london/london/regentstreet/extra")).toEqual({ notFound: true });
    expect(publicRouteCheck("/uk/in-stock/iphone-nope")).toEqual({ notFound: true });
    expect(publicRouteCheck("/uk/in-stock/iphone-duo/narnia")).toEqual({ notFound: true });
    expect(publicRouteCheck("/uk/pricing")).toEqual({ notFound: true });
    expect(publicRouteCheck("/uk/live-map/extra")).toEqual({ notFound: true });
    // A US store under another country's prefix is not a page there.
    expect(publicRouteCheck("/ca/apple-stores/new-york/new-york/fifthavenue")).toEqual({ notFound: true });
  });
  it("never uses /us as a prefix: it folds into the root", () => {
    expect(publicRouteCheck("/us")).toEqual({ redirect: "/" });
    expect(publicRouteCheck("/us/apple-stores")).toEqual({ redirect: "/apple-stores" });
  });
  it("Singapore: one region, one city = the whole country, so both fold into /sg/apple-stores", () => {
    expect(publicRouteCheck("/sg/apple-stores")).toBeNull();
    expect(publicRouteCheck("/sg/apple-stores/singapore")).toEqual({ redirect: "/sg/apple-stores" });
    expect(publicRouteCheck("/sg/apple-stores/singapore/singapore")).toEqual({ redirect: "/sg/apple-stores" });
  });
  it("Hong Kong: the region is the country, every district one store", () => {
    expect(publicRouteCheck("/hk/apple-stores")).toBeNull();
    expect(publicRouteCheck("/hk/apple-stores/hong-kong")).toEqual({ redirect: "/hk/apple-stores" });
    expect(publicRouteCheck("/hk/apple-stores/hong-kong/central")).toEqual({ redirect: "/hk/apple-stores/hong-kong/central/ifcmall" });
  });
  it("Austria and Belgium: one store, so the store index, region and city are the store page", () => {
    for (const cc of ["at", "be"] as const) {
      const s = only(cc);
      expect(publicRouteCheck(`/${cc}/apple-stores`)).toEqual({ redirect: storePath(s) });
      expect(publicRouteCheck(`/${cc}/apple-stores/${storePath(s).split("/")[3]}`)).toEqual({ redirect: storePath(s) });
      expect(publicRouteCheck(storePath(s).split("/").slice(0, 5).join("/"))).toEqual({ redirect: storePath(s) });
      expect(publicRouteCheck(storePath(s))).toBeNull();
    }
    expect(storePath(only("at"))).toBe("/at/apple-stores/vienna/vienna/kaerntnerstrasse");
  });
  it("UK: Greater London (8 stores, 2 cities) and London (7) are pages; Glasgow's region is its city", () => {
    expect(publicRouteCheck("/uk/apple-stores")).toBeNull();
    expect(publicRouteCheck("/uk/apple-stores/greater-london")).toBeNull();
    expect(publicRouteCheck("/uk/apple-stores/greater-london/london")).toBeNull();
    expect(placeTarget("uk", "greater-london")?.stores).toHaveLength(8);
    expect(placeTarget("uk", "greater-london", "london")?.stores).toHaveLength(7);
    expect(publicRouteCheck("/uk/apple-stores/glasgow")).toEqual({ redirect: "/uk/apple-stores/glasgow/glasgow" });
    expect(publicRouteCheck("/uk/apple-stores/aberdeen")).toEqual({ redirect: "/uk/apple-stores/aberdeen/aberdeen/unionsquare" });
    expect(publicRouteCheck("/uk/apple-stores/aberdeen/aberdeen", "?x=1")).toEqual({ redirect: "/uk/apple-stores/aberdeen/aberdeen/unionsquare?x=1" });
  });
  it("Canada: Ontario and Toronto are pages; a one-store province is its store", () => {
    expect(publicRouteCheck("/ca/apple-stores/ontario")).toBeNull();
    expect(publicRouteCheck("/ca/apple-stores/ontario/toronto")).toBeNull();
    expect(placeTarget("ca", "ontario")?.stores).toHaveLength(12);
    const mb = storesOf("ca").find((s) => s.state === "Manitoba")!;
    expect(publicRouteCheck("/ca/apple-stores/manitoba")).toEqual({ redirect: storePath(mb) });
  });
  it("Japan: Tokyo prefecture (5 stores, one city) is the Tokyo city page", () => {
    expect(publicRouteCheck("/jp/apple-stores/tokyo")).toEqual({ redirect: "/jp/apple-stores/tokyo/tokyo" });
    expect(publicRouteCheck("/jp/apple-stores/tokyo/tokyo")).toBeNull();
    expect(publicRouteCheck("/jp/apple-stores/kyoto/kyoto")).toEqual({ redirect: "/jp/apple-stores/kyoto/kyoto/kyoto" });
  });
  it("product pages: country products and places, a one-store city 308s to its store, the old query form to its page", () => {
    expect(publicRouteCheck("/uk/in-stock/iphone-duo-256gb-night-sky")).toBeNull();
    expect(publicRouteCheck("/uk/in-stock/iphone-duo/greater-london")).toBeNull();
    expect(publicRouteCheck("/uk/in-stock/iphone-duo/greater-london/london/regentstreet")).toBeNull();
    expect(publicRouteCheck("/uk/in-stock/iphone-duo/aberdeen/aberdeen")).toEqual({ redirect: "/uk/in-stock/iphone-duo/aberdeen/aberdeen/unionsquare" });
    expect(publicRouteCheck("/uk/in-stock/iphone-duo", "?storage=1TB")).toEqual({ redirect: "/uk/in-stock/iphone-duo-1tb" });
  });
});

describe("sitemap: every indexable country page, once, and nothing else", () => {
  const base = "https://restockwire.com";
  const now = new Date();
  const per = Object.fromEntries(INTL_CODES.map((cc) => [cc, countryEntries(cc, base, now, () => now).map((e) => e.url)]));
  it("counts per country (home + index + region/city pages + stores + 3 models + log + map + restock times; then the Apple TV 4K page and its restock-hours answer, and the same pair for the Apple HomeView in CA, UK, AU, SG)", () => {
    const counts = Object.fromEntries(INTL_CODES.map((cc) => [cc, per[cc].length]));
    expect(counts).toEqual({ ca: 48, uk: 60, au: 37, de: 33, fr: 35, it: 32, es: 25, jp: 23, kr: 18, hk: 16, sg: 15, ae: 18, ch: 15, nl: 14, se: 13, tw: 12, at: 10, be: 10 });
    for (const cc of INTL_CODES) {
      expect(per[cc]).toContain(`${base}/${cc}/in-stock/apple-tv-4k`);
      expect(per[cc]).toContain(`${base}/${cc}/when-does-apple-tv-4k-restock`);
      const homeview = ["ca", "uk", "au", "sg"].includes(cc);
      expect(per[cc].includes(`${base}/${cc}/in-stock/apple-homeview`), cc).toBe(homeview);
      expect(per[cc].includes(`${base}/${cc}/when-does-apple-homeview-restock`), cc).toBe(homeview);
    }
    for (const cc of INTL_CODES) expect(per[cc]).toContain(`${base}/${cc}/when-does-iphone-duo-restock`);
  });
  it("lists no URL the proxy would redirect or reject, and every store", () => {
    for (const cc of INTL_CODES) {
      for (const url of per[cc]) {
        const u = new URL(url);
        expect(publicRouteCheck(u.pathname, u.search), url).toBeNull();
        // Product pages here: model pages only (the phones, the Apple TV 4K, the Apple HomeView); the rest sit in /sitemap-wide.xml.
        if (u.pathname.includes("/in-stock/")) expect(u.pathname).toMatch(new RegExp(`^/${cc}/in-stock/(iphone-(duo|18-pro|18-pro-max)|apple-homeview|apple-tv-4k)$`));
      }
      for (const s of storesOf(cc)) expect(per[cc]).toContain(`${base}${storePath(s)}`);
    }
  });
  it("has no duplicates and lists every page, native versions included (index scope lifted 2026-11-18)", async () => {
    const every = (await sitemap()).map((e) => e.url);
    expect(new Set(every).size).toBe(every.length);
    for (const url of every) { const u = new URL(url); expect(publicRouteCheck(u.pathname, u.search), url).toBeNull(); }
    const OWN = /\/(apple-pickup-status|restock-reports|fastest-selling-apple-stores|compare-apple-stores|restock-alerts-on-apple-watch|restock-alerts-in-focus-mode|restock-alerts-on-android)(\/|$)/;
    const ownUrls = every.filter((u) => OWN.test(new URL(u).pathname));
    for (const l of NATIVE_LOCALES) expect(ownUrls, l.id).toContain(`${base}/${l.id}/apple-pickup-status`);
    for (const cc of INTL_CODES) expect(ownUrls, cc).toContain(`${base}/${cc}/apple-pickup-status`);
    expect(ownUrls).toContain(`${base}/restock-alerts-on-apple-watch`);
    expect(ownUrls).not.toContain(`${base}/jp/restock-alerts-on-apple-watch`);
    const all = every.filter((u) => !OWN.test(new URL(u).pathname));
    const prefixes = [...INTL_CODES, ...NATIVE_LOCALES.map((l) => l.id)];
    const us = all.filter((u) => !prefixes.some((p) => u === `${base}/${p}` || u.startsWith(`${base}/${p}/`)));
    for (const p of ["/when-does-iphone-duo-restock", "/when-does-iphone-duo-restock/california", "/in-stock/iphone-duo", "/in-stock/iphone-duo-512gb", "/in-stock/iphone-18-pro-max-burgundy"]) expect(us).toContain(`${base}${p}`);
    // US product pages here: the five models (three phones, HomeView, Apple TV 4K) and every storage, style and color page (the rest: /sitemap-wide.xml).
    expect(us.filter((u) => u.includes("/in-stock/"))).toHaveLength(5 + PRODUCTS.filter((p) => p.kind === "storage" || p.kind === "color").length);
    // The fifteen answer pages of the two products, US edition; native trees carry none of them.
    for (const slug of GEAR_QUESTION_SLUGS) expect(us).toContain(`${base}/${slug}`);
    expect(GEAR_QUESTION_SLUGS).toHaveLength(15);
    expect(every.filter((u) => /\/(ja-jp|de-de|fr-fr)\/when-does-apple-/.test(u))).toEqual([]);
    // Every other country: all of its country pages, in English and in each native version.
    for (const cc of INTL_CODES) for (const url of per[cc]) expect(all, url).toContain(url);
    for (const l of NATIVE_LOCALES) expect(all, l.id).toContain(`${base}/${l.id}`);
  });
});

describe("hreflang between equivalent pages", () => {
  it("homes, store indexes and model pages point at each other; x-default is the US", () => {
    const home = hreflangFor("home");
    expect(home["en-US"]).toBe("/");
    expect(home["en-GB"]).toBe("/uk");
    expect(home["x-default"]).toBe("/");
    // English pages keep exactly the cluster they had (pages with traffic are not touched): 19 trees + x-default.
    expect(home["ja-JP"]).toBeUndefined();
    expect(Object.keys(home)).toHaveLength(20);
    const stores = hreflangFor("stores");
    // Austria's and Belgium's /apple-stores is their only store: no equivalent index.
    expect(stores["en-AT"]).toBeUndefined();
    expect(stores["en-BE"]).toBeUndefined();
    expect(stores["de-DE"]).toBeUndefined();
    expect(stores["en-CA"]).toBe("/ca/apple-stores");
    expect(hreflangFor({ model: "iphone-duo" })["en-JP"]).toBe("/jp/in-stock/iphone-duo");
    const times = hreflangFor("restock-times");
    expect(times["x-default"]).toBe("/when-does-iphone-duo-restock");
    expect(times["en-AU"]).toBe("/au/when-does-iphone-duo-restock");
    expect(Object.keys(times)).toHaveLength(20);
  });
});

describe("country switch keeps the page type where the other country has it", () => {
  const C = (cc: SwitchCountry["cc"], index = true): SwitchCountry => ({ cc, name: cc, short: cc, index });
  it("maps equivalent pages and falls back to the country home", () => {
    expect(switchHref("/", C("uk"))).toBe("/uk");
    expect(switchHref("/uk", C("us"))).toBe("/");
    expect(switchHref("/apple-stores", C("ca"))).toBe("/ca/apple-stores");
    expect(switchHref("/apple-stores", C("at", false))).toBe("/at");
    expect(switchHref("/in-stock/iphone-duo", C("jp"))).toBe("/jp/in-stock/iphone-duo");
    expect(switchHref("/uk/in-stock/iphone-18-pro-max", C("us"))).toBe("/in-stock/iphone-18-pro-max");
    expect(switchHref("/uk/live-map", C("de"))).toBe("/de/live-map");
    expect(switchHref("/restock-log", C("fr"))).toBe("/fr/restock-log");
    expect(switchHref("/apple-stores/texas", C("uk"))).toBe("/uk");
    expect(switchHref("/in-stock/iphone-duo-1tb", C("uk"))).toBe("/uk");
    expect(switchHref("/uk/apple-stores/greater-london", C("us"))).toBe("/");
  });
});

describe("live scopes with a country", () => {
  it("adds c:{cc} only to another country's model scope; US keys are unchanged", () => {
    expect(liveKey({ model: "duo", country: "uk" })).toBe("c:uk|m:duo");
    expect(liveKey({ model: "duo", country: "us" })).toBe("m:duo");
    expect(liveKey({ model: "duo" })).toBe("m:duo");
    expect(liveKey({ model: "duo", stores: ["R092"], country: "uk" })).toBe("m:duo|s:R092");
    expect(parseLiveKey("c:uk|m:duo")).toEqual({ model: "duo", stores: [], country: "uk" });
    expect(parseLiveKey("c:us|m:duo")).toBeNull();
    expect(parseLiveKey("c:uk")).toBeNull();
    expect(parseLiveKey("c:xx|m:duo")).toBeNull();
  });
});

describe("alert links on another country's pages go to that country's home", () => {
  it("builds /{cc}?…#notify and keeps the US form", () => {
    expect(alertHref({ model: "duo", store: "R092", country: "uk" })).toBe("/uk?model=duo&store=R092#notify");
    expect(alertHref({ model: "duo", store: "R095" })).toBe("/?model=duo&store=R095#notify");
    expect(barHref("/uk/apple-stores/greater-london/london/regentstreet")).toBe("/uk?store=regentstreet#notify");
    expect(barHref("/ca/in-stock/iphone-duo-1tb/ontario")).toBe("/ca?model=duo&storage=1TB&state=ontario#notify");
    expect(barHref("/jp")).toBe("/jp#notify");
    expect(barHref("/apple-stores/texas/austin/barton-creek")).toBe("/?store=barton-creek#notify");
  });
});

describe("country copy: prices, tax and titles", async () => {
  const { priceSection, taxSentence, homeTitle, storesIndexTitle, modelPageTitles, placeLabel } = await import("@/lib/seo/countryCopy");
  const { COUNTRIES, formatPrice } = await import("@/lib/apple/countries");
  it("Canada adds the province's tax to Apple's pre-tax price; elsewhere the price already includes it", () => {
    const on = priceSection("ca", "Toronto", "Ontario");
    expect(on.h2).toBe("What does the iPhone Duo cost in Toronto after sales tax?");
    expect(on.lead).toContain("C$2,999 before tax");
    expect(on.lead).toContain("13% HST");
    expect(on.lead).toContain("C$3,389"); // 2,999 × 1.13
    expect(priceSection("ca", "Canada").h2).toBe("What does the iPhone Duo cost in Canada after sales tax, by province?");
    expect(priceSection("uk", "London").h2).toBe("How much is the iPhone Duo in the UK? £1,999, VAT (20%) included");
    expect(priceSection("hk", "Hong Kong").lead).toContain("no sales tax");
    expect(taxSentence("ca", "Quebec")).toContain("14.975%");
    expect(taxSentence("jp")).toContain("10% consumption tax included");
  });
  it("other dollars never read as US dollars", () => {
    expect(formatPrice(COUNTRIES.ca, 2999)).toBe("C$2,999");
    expect(formatPrice(COUNTRIES.au, 3499)).toBe("A$3,499");
    expect(formatPrice(COUNTRIES.sg, 3099)).toBe("S$3,099");
    expect(formatPrice(COUNTRIES.tw, 74900)).toBe("NT$74,900");
    expect(formatPrice(COUNTRIES.hk, 17499)).toBe("HK$17,499");
  });
  it("titles follow the SEO plan §12", () => {
    expect(homeTitle("uk")).toBe("iPhone Stock Checker UK: Live Pickup at 39 Apple Stores");
    expect(homeTitle("at")).toBe("iPhone Stock Checker Austria: Live Pickup at 1 Apple Store");
    expect(storesIndexTitle("ca")).toBe("Apple Stores in Canada: iPhone Duo Pickup at All 28, Live");
    expect(storesIndexTitle("tw")).toBe("Apple Stores in Taiwan: iPhone Duo Pickup at Both, Live");
    expect(modelPageTitles("uk", "duo").title).toBe("Is the iPhone Duo in Stock in the UK? All 39 Apple Stores, Live");
    expect(placeLabel("uk", "Manchester")).toBe("Manchester, UK"); // also a US Apple Store city
    expect(placeLabel("uk", "Glasgow")).toBe("Glasgow");
  });
});

describe("first segments that are not a country", async () => {
  const { readdirSync, statSync } = await import("node:fs");
  const { TOP_LEVEL } = await import("@/lib/seo/routes");
  it("every top-level route of src/app and folder of public/ is known, so the proxy never 404s a real page", () => {
    const dirs = (d: string) => readdirSync(d).filter((f) => statSync(`${d}/${f}`).isDirectory() && !f.startsWith("[") && !f.startsWith("(") && !f.includes(".") /* llms.txt: a file-like path, never 404ed */);
    for (const f of [...dirs("src/app"), ...dirs("public")]) expect(TOP_LEVEL.has(f), f).toBe(true);
  });
  it("an unknown first segment is a real 404 at any depth; files and real routes pass", () => {
    expect(publicRouteCheck("/foo")).toEqual({ notFound: true });
    expect(publicRouteCheck("/foo/apple-stores")).toEqual({ notFound: true });
    expect(publicRouteCheck("/__not_found__")).toEqual({ notFound: true });
    expect(publicRouteCheck("/zip/100.json")).toBeNull();
    expect(publicRouteCheck("/pricing")).toBeNull();
    expect(publicRouteCheck("/api/stores/uk")).toBeNull();
    expect(publicRouteCheck("/opengraph-image")).toBeNull();
  });
});
