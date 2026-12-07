/**
 * Answer pages for the Apple HomeView and the Apple TV 4K (content/gear-questions.ts, pages/GearQuestionPage.tsx),
 * built on the iPhone Duo's question set. Checked here: each slug is routable and discoverable (route file,
 * TOP_LEVEL, sitemap, footer, llms.txt); a country edition exists exactly where Apple sells the product, English
 * tree only; the live snapshot counts the product's own rows and nothing else.
 */
import { describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("@vercel/functions", () => ({ attachDatabasePool: () => undefined }));
vi.mock("@/lib/errors", () => ({ recordError: async () => undefined, errorMessage: (e: unknown) => String(e) }));

const { GEAR_COUNTRY_QUESTION_SLUGS, GEAR_QUESTIONS, GEAR_QUESTION_SLUGS, gearQuestion, gearQuestionOf, gearQuestionsOf, gearSince } = await import("@/content/gear-questions");
const { TOP_LEVEL, publicRouteCheck } = await import("@/lib/seo/routes");
const { catalogFor, storesOf } = await import("@/lib/apple/catalog");
const { COUNTRIES, INTL_CODES } = await import("@/lib/apple/countries");
const { gearCountries, gearSnapshotFrom } = await import("@/lib/content/gearNow");
const { gearQuestionExists, gearQuestionMetadata, gearQuestionPath } = await import("@/components/pages/GearQuestionPage");
const { countryEntries } = await import("@/app/sitemap");

const root = join(__dirname, "..");
const KINDS = ["restock-times", "back-in-stock", "stock-checker", "stock-alerts", "near-me", "where-to-buy", "sell-out-times"];

describe("question registry", () => {
  it("gives the Apple TV 4K seven questions and the HomeView those seven plus the version ranking", () => {
    expect(gearQuestionsOf("apple-tv-4k").map((q) => q.kind)).toEqual(KINDS);
    expect(gearQuestionsOf("homeview").map((q) => q.kind)).toEqual([...KINDS, "restocks-most"]);
    expect(gearQuestionOf("apple-tv-4k", "restocks-most")).toBeUndefined();
    expect(new Set(GEAR_QUESTION_SLUGS).size).toBe(15);
  });

  it("uses RestockWire's own slug pattern, the one the Duo pages follow", () => {
    expect(gearQuestionsOf("homeview").map((q) => q.slug)).toEqual([
      "when-does-apple-homeview-restock", "is-apple-homeview-back-in-stock", "apple-homeview-availability-checker", "apple-homeview-restock-alerts",
      "apple-homeview-in-stock-near-me", "where-to-buy-apple-homeview-today", "how-fast-does-apple-homeview-sell-out", "apple-homeview-most-restocked-versions",
    ]);
    expect(GEAR_COUNTRY_QUESTION_SLUGS).toEqual(["when-does-apple-homeview-restock", "when-does-apple-tv-4k-restock"]);
  });

  it("holds titles to 60 characters and words each H1 as a question", () => {
    for (const q of GEAR_QUESTIONS) {
      expect(q.title.length, q.title).toBeLessThanOrEqual(60);
      expect(q.h1, q.slug).toMatch(/\?$/);
      expect(q.label.length, q.slug).toBeGreaterThan(8);
    }
  });

  it("is backed by a route file per slug, plus the two country routes", () => {
    for (const slug of GEAR_QUESTION_SLUGS) {
      expect(existsSync(join(root, "src/app", slug, "page.tsx")), slug).toBe(true);
      expect(TOP_LEVEL.has(slug), slug).toBe(true);
    }
    for (const slug of GEAR_COUNTRY_QUESTION_SLUGS) expect(existsSync(join(root, "src/app/[cc]", slug, "page.tsx")), slug).toBe(true);
  });

  it("dates each log from its first day on the wire", () => {
    expect([gearSince("us"), gearSince("uk"), gearSince("jp")]).toEqual(["2026-12-06", "2026-12-07", "2026-12-07"]);
  });
});

describe("country editions", () => {
  it("exist for the restock-hours question, in the English tree of a country with the product", () => {
    const ok = (path: string) => publicRouteCheck(path) === null;
    expect(ok("/when-does-apple-homeview-restock")).toBe(true);
    expect(ok("/uk/when-does-apple-homeview-restock")).toBe(true);
    expect(ok("/jp/when-does-apple-tv-4k-restock")).toBe(true);
    expect(publicRouteCheck("/jp/when-does-apple-homeview-restock")).toEqual({ notFound: true });
    expect(publicRouteCheck("/ja-jp/when-does-apple-tv-4k-restock")).toEqual({ notFound: true });
    expect(publicRouteCheck("/uk/when-does-apple-tv-4k-restock/greater-london")).toEqual({ notFound: true });
    // Every other question is a US page.
    expect(publicRouteCheck("/uk/is-apple-tv-4k-back-in-stock")).toEqual({ notFound: true });
    expect(publicRouteCheck("/ca/where-to-buy-apple-homeview-today")).toEqual({ notFound: true });
  });

  it("follow the catalogue, one country at a time", () => {
    expect([...gearCountries("homeview")].sort()).toEqual(["au", "ca", "sg", "uk", "us"]);
    expect(gearCountries("apple-tv-4k")).toHaveLength(INTL_CODES.length + 1);
    expect(gearCountries("apple-tv-4k")[0]).toBe("us");
    for (const slug of GEAR_COUNTRY_QUESTION_SLUGS) {
      const q = gearQuestion(slug)!;
      for (const cc of INTL_CODES) {
        const sold = catalogFor(q.key, cc).length > 0;
        expect(gearQuestionExists(q, cc), `${cc} ${slug}`).toBe(sold);
        expect(publicRouteCheck(`/${cc}/${slug}`) === null, `${cc} ${slug}`).toBe(sold);
      }
    }
    const near = gearQuestionOf("homeview", "near-me")!;
    expect([gearQuestionExists(near, "us"), gearQuestionExists(near, "uk")]).toEqual([true, false]);
  });

  it("enter the sitemap through the English tree alone", () => {
    const day = new Date("2026-12-07T00:00:00Z");
    const urls = (cc: "au" | "kr", english = true) => countryEntries(cc, "https://w", day, () => day, english).map((e) => e.url);
    expect(urls("au")).toContain("https://w/au/when-does-apple-homeview-restock");
    expect(urls("au")).toContain("https://w/au/when-does-apple-tv-4k-restock");
    expect(urls("kr")).toContain("https://w/kr/when-does-apple-tv-4k-restock");
    expect(urls("kr")).not.toContain("https://w/kr/when-does-apple-homeview-restock");
    expect(urls("kr", false)).toEqual(urls("kr").filter((u) => !u.endsWith("/when-does-apple-tv-4k-restock")));
  });
});

describe("head tags", () => {
  it("canonicalise to the page itself and cross-link only the countries that have it", () => {
    const us = gearQuestionMetadata("homeview", "restock-times");
    expect(us.alternates?.canonical).toBe("/when-does-apple-homeview-restock");
    const langs = us.alternates?.languages as Record<string, string>;
    expect(langs["x-default"]).toBe("/when-does-apple-homeview-restock");
    expect([...new Set(Object.values(langs))].sort()).toEqual(["/au/when-does-apple-homeview-restock", "/ca/when-does-apple-homeview-restock", "/sg/when-does-apple-homeview-restock", "/uk/when-does-apple-homeview-restock", "/when-does-apple-homeview-restock"]);
    const uk = gearQuestionMetadata("apple-tv-4k", "restock-times", COUNTRIES.uk);
    expect(uk.alternates?.canonical).toBe("/uk/when-does-apple-tv-4k-restock");
    expect(JSON.stringify(uk.title)).toContain("UK");
    expect(gearQuestionMetadata("apple-tv-4k", "near-me").alternates?.languages).toBeUndefined();
    expect(gearQuestionMetadata("homeview", "restock-times", COUNTRIES.jp)).toEqual({});
    expect(gearQuestionMetadata("homeview", "sell-out-times", COUNTRIES.uk)).toEqual({});
  });

  it("carry a description of 140 to 160 characters, the RestockWire name, and no superlative", () => {
    for (const q of GEAR_QUESTIONS) {
      const m = gearQuestionMetadata(q.key, q.kind);
      const d = String(m.description);
      expect(d.length, `${q.slug}: ${d}`).toBeGreaterThanOrEqual(140);
      expect(d.length, `${q.slug}: ${d}`).toBeLessThanOrEqual(160);
      expect(d).not.toMatch(/fastest|refund/i);
      expect(JSON.stringify(m.title)).toContain(q.title);
      expect(gearQuestionPath(q)).toBe(`/${q.slug}`);
    }
    for (const cc of ["uk", "ae", "ch", "jp"] as const) {
      const d = String(gearQuestionMetadata("apple-tv-4k", "restock-times", COUNTRIES[cc]).description);
      expect(d.length, d).toBeLessThanOrEqual(165);
      expect(gearQuestionPath(gearQuestionOf("apple-tv-4k", "restock-times")!, cc)).toBe(`/${cc}/when-does-apple-tv-4k-restock`);
    }
  });
});

describe("live snapshot", () => {
  const stores = storesOf("us");
  const parts = catalogFor("homeview", "us");
  const row = (storeNumber: string, partNumber: string, status: "available" | "unavailable", lastAvailableAt: string | null = null) =>
    ({ storeNumber, partNumber, status, quote: null, since: null, lastCheckedAt: "2026-12-07T01:00:10.000Z", lastAvailableAt });

  it("counts one store per store and one listing per version", () => {
    const snap = gearSnapshotFrom("homeview", "us", [
      row(stores[3].storeNumber, parts[2].partNumber, "available", "2026-12-07T01:00:00.000Z"),
      row(stores[3].storeNumber, parts[5].partNumber, "available", "2026-12-07T01:00:00.000Z"),
      row(stores[4].storeNumber, parts[2].partNumber, "available", "2026-12-07T01:00:05.000Z"),
      row(stores[5].storeNumber, parts[2].partNumber, "unavailable", "2026-12-06T21:00:00.000Z"),
    ] as never);
    expect(snap.unknown).toBe(false);
    expect(snap.total).toBe(stores.length);
    expect(snap.now).toHaveLength(2);
    expect(snap.byConfig).toHaveLength(6);
    expect(snap.byConfig.find((v) => v.item.partNumber === parts[2].partNumber)!.stores).toBe(2);
    expect(snap.byConfig.find((v) => v.item.partNumber === parts[5].partNumber)!.stores).toBe(1);
    expect(snap.byRegion.reduce((a, r) => a + r.now, 0)).toBe(2);
    expect(snap.byRegion.reduce((a, r) => a + r.total, 0)).toBe(stores.length);
    expect(snap.checkedAt).toBe("2026-12-07T01:00:10.000Z");
  });

  it("drops rows of the other product and of foreign stores; zero rows read as unknown", () => {
    const snap = gearSnapshotFrom("homeview", "us", [
      row(stores[0].storeNumber, catalogFor("apple-tv-4k", "us")[0].partNumber, "available"),
      row(storesOf("uk")[0].storeNumber, parts[0].partNumber, "available"),
    ] as never);
    expect(snap.now).toHaveLength(0);
    expect(gearSnapshotFrom("homeview", "us", []).unknown).toBe(true);
  });
});

describe("restock history", () => {
  it("is tallied over the product's versions, never the Duo's", async () => {
    const { restockTimesFrom } = await import("@/lib/content/restockTimes");
    const store = storesOf("us")[0].storeNumber;
    const parts = catalogFor("homeview", "us").map((i) => i.partNumber);
    const slot = (partNumber: string, n: number) => ({ storeNumber: store, partNumber, slot: "2026-12-06T19:00:00.000Z", n, last: "2026-12-06T19:20:00.000Z" });
    const t = restockTimesFrom("us", [slot(parts[1], 2), slot(parts[5], 5)], [], [], new Date("2026-12-07T02:00:00Z"), undefined, "2026-12-06", "homeview");
    expect(t.n).toBe(7);
    expect(t.byPart.map((p) => p.partNumber).sort()).toEqual([...parts].sort());
    expect(t.byPart[0]).toMatchObject({ partNumber: parts[5], restocks: 5 });
    expect(t.since).toBe("2026-12-06");
  });
});

describe("ways in", () => {
  it("has a footer row per product on English pages", () => {
    const footer = readFileSync(join(root, "src/components/site/Footer.tsx"), "utf8");
    expect(footer).toContain("gearQuestionsOf(g.key).map");
    expect(footer).toContain("Asked about the iPhone Duo");
  });

  it("is listed in llms.txt, product by product, without the refund policy", async () => {
    vi.doMock("@/lib/content/siteFacts", async (orig) => ({ ...(await orig<typeof import("@/lib/content/siteFacts")>()), siteFacts: async () => ({ at: "2026-12-07T01:00:00.000Z", restocks: 10, soldouts: 9, restockStores: 5, duoSellout: null, patterns: {} }) }));
    const { llmsTxt } = await import("@/lib/content/llms");
    const t = await llmsTxt();
    expect(t).toContain("## The Apple HomeView, read from the log");
    expect(t).toContain("## The Apple TV 4K, read from the log");
    for (const slug of GEAR_QUESTION_SLUGS) expect(t, slug).toContain(`https://restockwire.com/${slug}`);
    expect(t).toContain("https://restockwire.com/in-stock/apple-homeview");
    expect(t).toContain("https://restockwire.com/in-stock/apple-tv-4k");
    expect(t).toContain("Canada, United Kingdom, Australia, Singapore");
    expect(t.toLowerCase()).not.toMatch(/refund|fastest published/);
  });

  it("takes its cadence from SPEED", () => {
    const page = readFileSync(join(root, "src/components/pages/GearQuestionPage.tsx"), "utf8");
    expect(page).not.toMatch(/once a minute|PickupChecker/i);
    expect(page).toMatch(/SPEED\.checkSec|GEAR_CHECKS|CHECK_NOTE/);
  });
});
