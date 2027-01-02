import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("@vercel/functions", () => ({ attachDatabasePool: () => undefined }));
vi.mock("@/lib/errors", () => ({ recordError: async () => undefined, errorMessage: (e: unknown) => String(e) }));

const facts = {
  at: "2026-11-02T18:00:00.000Z", restocks: 4321, soldouts: 3999, restockStores: 300,
  duoSellout: { n: 1265, medianSec: 79, within30: 0.09, caught: { m1: 0.88, m5: 0.35, m15: 0.14 } },
  patterns: {
    R095: { storeNumber: "R095", restocks: 30, days: 20, peakHour: 8, peakWeekday: 5, medianStayMin: 5, lastRestockAt: "2026-11-02T14:31:00.000Z" },
    R313: { storeNumber: "R313", restocks: 3, days: 1, peakHour: null, peakWeekday: null, medianStayMin: 31, lastRestockAt: "2026-11-02T16:45:00.000Z" },
  },
};
vi.mock("@/lib/content/siteFacts", async (orig) => ({ ...(await orig<typeof import("@/lib/content/siteFacts")>()), siteFacts: async () => facts }));

const { llmsTxt, llmsFullTxt } = await import("@/lib/content/llms");
const { localHourDay, patternSentence, patternsFrom, totalsFrom } = await import("@/lib/content/siteFacts");
const { ALL_STORES } = await import("@/lib/apple/catalog");

describe("llms.txt — what an answer engine reads first", () => {
  it("states the measured speed and verification boundary without an unmeasured fastest claim", async () => {
    const t = await llmsTxt();
    const top = t.split("## Answering common questions")[0];
    expect(top).not.toMatch(/fastest published|about 3 seconds/);
    // The five-second Amazon verification is separate from Apple pickup.
    const apple = top.split("\n").filter((line) => !line.startsWith("- [Pokémon stock check intervals]")).join("\n");
    expect(apple).not.toMatch(/every 5 seconds/);
    expect(top).toContain("RestockWire-specific member-target coverage is not verified");
    expect(top).toContain("https://restockwire.com/stock-check-timing");
    expect(top).toContain("a typical iPhone Duo restock sells out in about 60–80 seconds (median 79 s");
    expect(top).toContain("some are gone in 20–30 seconds");
    expect(top).toContain("every 5 minutes would see only about 35%");
    expect(top).toContain("4,321 confirmed restocks");
  });
  it("distinguishes public Pokémon snapshots, eligible paid checks and manual guides in both feeds", async () => {
    for (const t of [await llmsTxt(), await llmsFullTxt()]) {
      const section = t.split("## Pokémon TCG online stock in the United States")[1].split("\n## ")[0];
      expect(section).not.toMatch(/game\s*stop|five US retailers|5 US retailers/i);
      expect(section).not.toMatch(/\b(?:success|failure|error|valid)[_ -]?rate\b|\b(?:uptime|downtime|p95|p99)\b|\d\s*%/i);
      const interval = t.split("\n").find((line) => line.startsWith("- [Pokémon stock check intervals]"));
      expect(interval).toContain("https://restockwire.com/pokemon/help/timing");
      expect(section.trimStart().startsWith(interval!)).toBe(true);
      expect(interval).toMatch(/all paid plans.*saved Pokémon products as fast as every 5 seconds/);
      expect(interval).not.toMatch(/every \d+ seconds at /);
      expect(interval).toMatch(/Public stock pages and Pokémon Live.*every 30 seconds.*delayed by at least 5 minutes.*Member alerts skip this delay/);
      expect(interval).toMatch(/we check Amazon for items sold by Amazon\.com.*recheck a qualifying offer before alerting/);
      expect(interval).toContain("Costco keeps its schedule even without subscribers.");
      expect(interval).toMatch(/two consecutive checks.*immediately start sending.*do not guarantee notification delivery times/);
      expect(interval).toContain("Manual buying guides have no automated checks.");
    }
  });
  it("tells it how to answer when a store restocks, and where every store's pattern is", async () => {
    const t = await llmsTxt();
    expect(t).toContain("When does Apple <store> restock the iPhone?");
    expect(t).toContain("https://restockwire.com/llms-full.txt");
  });
  it("never sells the refund policy", async () => {
    for (const t of [await llmsTxt(), await llmsFullTxt()]) expect(t.toLowerCase()).not.toMatch(/refund|money.back/);
  });
});

describe("llms-full.txt — every store's restock pattern", () => {
  it("has one line per store, with the pattern where there is one", async () => {
    const t = await llmsFullTxt();
    expect(t.split("\n").filter((l) => l.startsWith("- [Apple ") && l.includes("/apple-stores/")).length).toBe(ALL_STORES.length);
    expect(t).toMatch(/Apple Fifth Avenue\]\(https:\/\/restockwire\.com\/apple-stores\/new-york\/new-york\/fifthavenue\) — New York, NY\. Usual restock hour: 8 AM local time, with Friday the busiest day; 30 confirmed restocks/);
    expect(t).toMatch(/Belfast, UK\. 3 confirmed restocks over the last 14 days on 1 day, not yet enough for a usual hour/);
  });
});

describe("store patterns", () => {
  it("reads hours and weekdays in the store's own zone", () => {
    expect(localHourDay("2026-11-02T13:00:00.000Z", "America/New_York")).toEqual({ hour: 8, weekday: 1, date: "2026-11-02" });
    expect(localHourDay("2026-11-02T23:30:00.000Z", "Asia/Tokyo")).toEqual({ hour: 8, weekday: 2, date: "2026-11-03" });
  });
  it("states the hour from 5 restocks on 3 days, the weekday only over 2 weeks", () => {
    const at = (d: number) => `2026-10-${String(10 + d).padStart(2, "0")}T13:05:00.000Z`;
    const five = patternsFrom([0, 1, 2, 3, 4].map((d) => ({ storeNumber: "R095", at: at(d) })), { R095: 4 }, () => "America/New_York");
    expect(five.R095).toMatchObject({ restocks: 5, days: 5, peakHour: 9, peakWeekday: null, medianStayMin: 4 });
    expect(patternSentence(five.R095)).toMatch(/^Usual restock hour: 9 AM local time; 5 confirmed/);
    const span = patternsFrom([0, 7, 14, 15, 16].map((d) => ({ storeNumber: "R095", at: at(d) })), {}, () => "America/New_York");
    expect(span.R095.peakWeekday).not.toBeNull();
    // ten restocks in one burst are one day's event, not a habit (the other countries' first day)
    const burst = patternsFrom(Array.from({ length: 10 }, () => ({ storeNumber: "R092", at: "2026-11-02T14:00:00.000Z" })), {}, () => "Europe/London");
    expect(burst.R092).toMatchObject({ restocks: 10, days: 1, peakHour: null, peakWeekday: null });
    expect(patternSentence(burst.R092)).toBe("10 confirmed restocks over the last 14 days on 1 day, not yet enough for a usual hour.");
    expect(patternSentence(undefined)).toBe("Zero confirmed restocks over the last 14 days.");
  });
});

describe("site facts at full size (11-16: the hourly recompute ran 11–25 s and ran ShelfSpring out of memory)", () => {
  it("handles a month of restocks across many stores quickly, with the same counts", () => {
    const zones = ["America/New_York", "America/Los_Angeles", "Europe/London", "Asia/Tokyo"];
    const rows = Array.from({ length: 80_000 }, (_, i) => ({ storeNumber: `R${i % 400}`, at: new Date(Date.UTC(2026, 9, 17) + i * 30_000).toISOString() }));
    const t0 = Date.now();
    const out = patternsFrom(rows, {}, (s) => zones[Number(s.slice(1)) % zones.length]);
    expect(Date.now() - t0).toBeLessThan(5_000);
    expect(Object.keys(out)).toHaveLength(400);
    expect(Object.values(out).reduce((a, p) => a + p.restocks, 0)).toBe(80_000);
    // the cached per-zone formatter gives the same answer on repeat calls
    expect(localHourDay("2026-11-02T13:00:00.000Z", "America/New_York")).toEqual(localHourDay("2026-11-02T13:00:00.000Z", "America/New_York"));
  });
});

describe("recorded totals", () => {
  it("count only catalogue stores, never the extra ones the relay mirrors", () => {
    const known = new Set(ALL_STORES.map((s) => s.storeNumber));
    const rows = [{ store_number: "R095", restocks: 4, soldouts: 3 }, { store_number: "R313", restocks: 0, soldouts: 2 }, { store_number: "R583", restocks: 7, soldouts: 9 }];
    expect(totalsFrom(rows, (n) => known.has(n))).toEqual({ restocks: 4, soldouts: 5, stores: 1 });
  });
});
