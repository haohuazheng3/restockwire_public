import { describe, expect, it } from "vitest";
import { listings, products, shops } from "@/lib/pokemon/catalog";
import { productMsrp } from "@/lib/pokemon/prices";
import {
  drawingReports,
  groupReports,
  preorderReports,
  productReports,
  reportPeriod,
  reports,
  type AccessReport,
  type OnlineReport,
  type ReportData,
} from "@/lib/pokemon/reportArchive";

const sold = (id: string) => new Set(listings.filter((l) => l.product.id === id).map((l) => l.store));
const target = listings.find(
  (l) =>
    l.store === "target" &&
    !l.variant &&
    !!productMsrp(l.product.id) &&
    sold(l.product.id).has("walmart") &&
    sold(l.product.id).has("amazon") &&
    !sold(l.product.id).has("costco"),
)!;
const rows = listings.filter((l) => l.product.id === target.product.id);
const walmart = rows.find((l) => l.store === "walmart")!;
const amazon = rows.find((l) => l.store === "amazon")!;
const msrp = productMsrp(target.product.id)!;
const title = target.product.title;
const hour = 3600_000;
// 5:00 PM Eastern on Oct 7, 2026, during daylight time.
const oct7 = Date.parse("2026-10-07T21:00:00Z");
const alert = (listing: string, at: number, cents: number | null = null): OnlineReport => ({
  listing,
  at,
  kind: "alert",
  cents,
  timed: true,
});
const stage = (listing: string, at: number, s: AccessReport["stage"], cents: number | null = null): AccessReport => ({
  listing,
  at,
  stage: s,
  cents,
  timed: true,
});
const data = (part: Partial<ReportData>): ReportData => ({
  from: "2026-09-27",
  to: "2026-12-21",
  online: [],
  access: [],
  local: [],
  quotes: [],
  ...part,
});

describe("the shipped report file", () => {
  const keys = new Set(listings.map((l) => l.key));
  const first = Date.parse("2026-09-27T04:00:00Z");
  // Midnight Eastern on Dec 22, 2026: RestockWire's own record starts that day.
  const end = Date.parse("2026-12-22T05:00:00Z");

  it("matches every row to a catalog listing", () => {
    for (const r of [...reports.online, ...reports.access, ...reports.local, ...reports.quotes])
      expect(keys.has(r.listing), r.listing).toBe(true);
  });
  it("stays before RestockWire's own record", () => {
    for (const r of [...reports.online, ...reports.access]) {
      expect(r.at).toBeGreaterThanOrEqual(first);
      expect(r.at).toBeLessThan(end);
    }
    for (const r of [...reports.local, ...reports.quotes]) {
      expect(r.day >= reports.from).toBe(true);
      expect(r.day <= reports.to).toBe(true);
    }
    expect(reportPeriod).toBe("Sep 27 to Dec 21, 2026");
  });
  it("keeps only reported times for online rows and no Costco price", () => {
    expect(reports.online.every((r) => r.timed)).toBe(true);
    for (const r of [...reports.online, ...reports.access])
      if (r.listing.startsWith("costco-")) expect(r.cents).toBeNull();
    expect(reports.local.some((r) => r.listing.startsWith("costco-"))).toBe(false);
    for (const r of [...reports.online, ...reports.access]) if (r.cents !== null) expect(r.cents).toBeGreaterThan(0);
    for (const q of reports.quotes) expect(q.low > 0 && q.low <= q.high).toBe(true);
  });
  it("words every sentence as a report, never as a restock on record", () => {
    const views = [
      ...products.flatMap((product) => {
        const mine = listings.filter((l) => l.product.id === product.id);
        return [undefined, ...shops].map((store) => productReports({ product, store, rows: mine }));
      }),
      ...shops.map((store) =>
        groupReports({ subject: "Pokémon cards at " + store, rows: listings.filter((l) => l.store === store) }),
      ),
      groupReports({ subject: "Pokémon cards at US retailers", rows: listings }),
      drawingReports({ subject: "Pokémon cards at Walmart", rows: listings.filter((l) => l.store === "walmart") }),
      preorderReports({ subject: "Pokémon card preorders", rows: listings }),
    ];
    const shown = views.filter((v) => v.facts.length >= 2);
    expect(shown.length).toBeGreaterThan(80);
    for (const view of shown) {
      for (const fact of view.facts) {
        expect(fact, fact).toMatch(/report/i);
        expect(fact, fact).not.toMatch(/restock|in stock at|sold out|undefined|NaN|\$0\.00/i);
        expect(fact.endsWith("."), fact).toBe(true);
      }
      // The FAQ can only repeat sentences the block already shows.
      for (const { q, a } of view.answers) {
        expect(q.endsWith("?"), q).toBe(true);
        let rest = a;
        for (const fact of view.facts) rest = rest.replace(fact, "");
        expect(rest.trim(), a).toBe("");
      }
    }
  });
});

describe("product reports", () => {
  it("counts days, not alerts, and shows a price only where a report carried one", () => {
    const view = productReports(
      { product: target.product, rows },
      data({
        online: [
          alert(target.key, oct7, msrp + 2000),
          alert(target.key, oct7 + hour, msrp + 2000),
          alert(target.key, oct7 + 2 * hour),
          alert(amazon.key, oct7 + 30 * hour),
        ],
      }),
    );
    const text = view.facts.join("\n");
    expect(text).toContain(
      "Stock alerts for " +
        title +
        " were reported on 2 days between Oct 7, 2026 and Oct 8, 2026: Target on 1 day and Amazon on 1 day.",
    );
    expect(text).toContain("The latest reported stock alert for " + title + " was Oct 8, 2026, 11:00 PM ET at Amazon.");
    expect(text).toContain(
      "Every priced stock alert reported for " + title + " at Target showed $" + ((msrp + 2000) / 100).toFixed(2),
    );
    expect(text).toContain("above the $" + (msrp / 100).toFixed(2) + " US MSRP.");
    expect(text).not.toContain("priced stock alert reported for " + title + " at Amazon");
    expect(view.rows[0]).toMatchObject({ day: "Oct 8, 2026", times: "11:00 PM ET", label: "Stock alert", price: "" });
    expect(view.rows[1]).toMatchObject({
      day: "Oct 7, 2026",
      times: "5:00 PM to 7:00 PM ET",
      label: "Stock alerts (3)",
    });
    expect(view.answers[0].q).toBe("How often was " + title + " reported in stock from September to December 2026?");
  });

  it("scopes a retailer page to that retailer and shows nothing where the product is not monitored", () => {
    const source = data({
      online: [alert(target.key, oct7), alert(target.key, oct7 + 30 * hour), alert(amazon.key, oct7)],
    });
    const view = productReports({ product: target.product, store: "target", rows }, source);
    expect(view.subject).toBe(title + " at Target");
    expect(view.facts[0]).toBe(
      "Stock alerts for " + title + " at Target were reported on 2 days between Oct 7, 2026 and Oct 8, 2026.",
    );
    expect(view.rows.every((r) => r.listing.store === "target")).toBe(true);
    const guide = productReports({ product: target.product, store: "costco", rows }, source);
    expect(guide.facts).toEqual([]);
    expect(guide.answers).toEqual([]);
  });

  it("states a weekday and an hour only from 30 distinct reported hours", () => {
    const many = (n: number) =>
      data({
        online: Array.from({ length: n }, (_, i) => alert(amazon.key, oct7 + i * 7 * 24 * hour + (i % 3) * 5 * 60_000)),
      });
    const few = productReports({ product: target.product, store: "amazon", rows }, many(29));
    expect(few.facts.join("\n")).not.toContain("most common weekday");
    const enough = productReports({ product: target.product, store: "amazon", rows }, many(30));
    expect(enough.facts.join("\n")).toContain(
      "Across 30 hours with a reported stock alert for " +
        title +
        " at Amazon, the most common weekday was Wednesday (30)",
    );
    expect(enough.answers.map((a) => a.q)).toContain(
      "What day and time was " + title + " at Amazon most often reported in stock?",
    );
  });

  it("pairs a drawing with its deadline and winner notice", () => {
    const view = productReports(
      { product: target.product, store: "walmart", rows },
      data({
        access: [
          stage(walmart.key, oct7, "drawing-open", 6999),
          stage(walmart.key, oct7 + hour, "drawing-close", 6999),
          stage(walmart.key, oct7 + 17 * hour, "winners", 6999),
        ],
      }),
    );
    expect(view.facts).toEqual([
      "Reported Walmart drawings for " + title + " opened for entries on Oct 7, 2026, priced at $69.99.",
      "Winner notices for Walmart drawings for " + title + " were reported on Oct 8, 2026.",
    ]);
    expect(view.rows.map((r) => r.label)).toEqual([
      "Winner notices",
      "Drawing entries closed",
      "Drawing entries opened",
    ]);
  });
});

describe("report sentences in a page FAQ", () => {
  const source = data({
    online: [
      ...Array.from({ length: 16 }, (_, i) => alert(amazon.key, oct7 + i * 7 * 24 * hour, i % 2 ? msrp : msrp + 500)),
      // The same sixteen weeks on Mondays at 9 AM Eastern: two weekdays and two hours share the lead.
      ...Array.from({ length: 16 }, (_, i) => alert(amazon.key, oct7 + (i * 7 * 24 - 56) * hour, msrp + 900)),
    ].filter((r) => r.at < Date.parse("2026-11-01T06:00:00Z")),
  });

  it("names both leaders of a tie in calendar order", () => {
    const tied = data({
      online: Array.from({ length: 30 }, (_, i) =>
        alert(amazon.key, Date.parse("2026-10-05T13:00:00Z") + Math.floor(i / 2) * 7 * 24 * hour + (i % 2) * 56 * hour),
      ),
    });
    // Weeks past Nov 1 move an hour on the Eastern clock, so the hour lead holds no tie here.
    const view = productReports({ product: target.product, store: "amazon", rows }, tied);
    expect(view.facts.join("\n")).toContain("the most common weekdays were Monday and Wednesday (15 each)");
  });

  it("keeps every answer to two sentences", () => {
    const view = productReports({ product: target.product, store: "amazon", rows }, source);
    expect(view.answers.length).toBeGreaterThan(1);
    for (const { a } of view.answers) expect(a.split(/(?<=\.)\s+(?=[A-Z])/).length, a).toBeLessThanOrEqual(2);
    expect(view.facts.join("\n")).toMatch(/ran \$\d+\.\d\d–\$\d+\.\d\d, with \d+ of the \d+ at or below the \$/);
  });
});

describe("group and guide reports", () => {
  const source = data({
    online: [
      alert(target.key, oct7),
      alert(target.key, oct7 + 30 * hour),
      alert(amazon.key, oct7),
      { ...alert(amazon.key, oct7 + 50 * hour, 3999), kind: "preorder" },
    ],
    access: [
      stage(walmart.key, oct7, "drawing-open", 6999),
      stage(walmart.key, oct7 + hour, "drawing-close"),
      stage(walmart.key, oct7 + 7 * 24 * hour, "drawing-open"),
      stage(walmart.key, oct7 + 7 * 24 * hour + hour, "drawing-close"),
      stage(walmart.key, oct7 + 14 * 24 * hour, "drawing-open"),
      stage(walmart.key, oct7 + 14 * 24 * hour + hour, "drawing-close"),
      stage(walmart.key, oct7 + 14 * 24 * hour + 17 * hour, "winners"),
    ],
  });

  it("ranks listings by days reported and lists the drawings newest first", () => {
    const view = groupReports({ subject: "Pokémon cards at US retailers", rows }, source);
    expect(view.facts[0]).toBe(
      "Stock alerts were reported for 2 of " +
        rows.length +
        " monitored listings for Pokémon cards at US retailers on 2 days between Oct 7, 2026 and Oct 8, 2026.",
    );
    expect(view.ranking.map((r) => [r.listing.key, r.days])).toEqual([
      [target.key, 2],
      [amazon.key, 1],
    ]);
    expect(view.drawings.map((d) => d.opened)).toEqual([
      "Oct 21, 2026, 5:00 PM ET",
      "Oct 14, 2026, 5:00 PM ET",
      "Oct 7, 2026, 5:00 PM ET",
    ]);
    expect(view.drawings[0].winners).toBe("Oct 22, 2026");
    expect(view.drawings[2].price).toBe("$69.99");
  });

  it("gives the drawing guide the gap between a reported opening and its deadline", () => {
    const view = drawingReports({ subject: "Pokémon cards at Walmart", rows: [walmart] }, source);
    expect(view.facts).toContain(
      "Across 3 reported Walmart drawings with both times, the deadline came 1 hour after the reported opening.",
    );
    expect(view.facts[0]).toContain("Reported drawings for Pokémon cards at Walmart covered 1 listing");
    expect(view.ranking).toEqual([]);
    const two = drawingReports(
      { subject: "Pokémon cards at Walmart", rows: [walmart] },
      data({ access: source.access.slice(0, 4) }),
    );
    expect(two.facts.join("\n")).not.toContain("the deadline came");
  });

  it("keeps the preorder guide to preorder listings", () => {
    const view = preorderReports({ subject: "Pokémon card preorders", rows }, source);
    expect(view.facts).toEqual([
      "Preorder listings at Amazon were reported for 1 monitored listing on Oct 9, 2026, priced at $39.99.",
    ]);
    expect(view.answers).toEqual([]);
    expect(view.ranking.map((r) => r.listing.key)).toEqual([amazon.key]);
  });
});
