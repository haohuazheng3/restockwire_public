import { describe, expect, it } from "vitest";
import { listings, type Listing } from "@/lib/pokemon/catalog";
import { dayMs, observations, type HistorySnapshot, type ReturnRow } from "@/lib/pokemon/history";
import type { HistoryItem, Market, Quoted, Spot } from "@/lib/pokemon/offerHistory";
import { productMsrp } from "@/lib/pokemon/prices";
import {
  against,
  groupAnswers,
  groupFacts,
  productAnswers,
  productFacts,
  type LiveRow,
  type ProductInput,
} from "@/lib/pokemon/recordFacts";
import { listingEvidence } from "@/lib/pokemon/retailHistory";

// 4:00 AM Eastern on Dec 28, 2026; the record starts five days earlier.
const now = Date.parse("2026-12-28T09:00:00Z");
const since = now - 5 * dayMs;
const hour = 3600_000;
const iso = (t: number) => new Date(t).toISOString();
const sold = (id: string) => new Set(listings.filter((l) => l.product.id === id).map((l) => l.store));
const target = listings.find(
  (l) =>
    l.store === "target" &&
    !!productMsrp(l.product.id) &&
    sold(l.product.id).has("walmart") &&
    sold(l.product.id).has("amazon"),
)!;
const same = listings.filter((l) => l.product.id === target.product.id);
const walmart = same.find((l) => l.store === "walmart")!,
  amazon = same.find((l) => l.store === "amazon")!;
const costco = listings.find((l) => l.store === "costco")!;
const msrp = productMsrp(target.product.id)!;
const title = target.product.title;
const usd = (cents: number) => "$" + (cents / 100).toFixed(2);

const quote = (
  l: Listing,
  merchant: Quoted["merchant"],
  low: number,
  high: number,
  state: Quoted["lowState"] = "unavailable",
): Quoted => ({
  listing: l.key,
  merchant,
  route: "shipping",
  first: since + hour,
  last: now - hour,
  low,
  high,
  sum: low + high,
  n: 2,
  latest: high,
  seller: null,
  lowAt: since + hour,
  highAt: now - hour,
  lowState: state,
  lastState: state,
});
const spot = (l: Listing, kind: Spot["kind"], merchant: Spot["merchant"], cents: number): Spot => ({
  listing: l.key,
  day: "2026-12-26",
  at: null,
  kind,
  merchant,
  seller: null,
  cents,
  offers: 4,
  area: null,
});
const held = (quotes: Quoted[], spots: Spot[] = []): HistoryItem => ({
  quotes,
  activity: [],
  events: [],
  spots,
  confirmed: null,
  confirmedPrice: null,
  confirmedLow: null,
});
const market: Market = {
  items: new Map([
    [target.key, held([quote(target, "unspecified", msrp + 2000, msrp + 2000)])],
    [
      walmart.key,
      held(
        [quote(walmart, "marketplace", msrp + 6000, msrp + 12000, "available")],
        [spot(walmart, "comparison", "marketplace", msrp + 5000)],
      ),
    ],
    [costco.key, held([], [spot(costco, "catalog", "direct", 9999)])],
  ]),
  checks: new Map(),
};
const back = (i: number): ReturnRow => ({
  listing: amazon.key,
  confirmed_at: iso(now - i * 10 * hour),
  price_cents: msrp,
  outcome: "out",
  last_positive: iso(now - i * 10 * hour + 240_000),
  first_negative: iso(now - i * 10 * hour + 270_000),
});
const history: NonNullable<HistorySnapshot> = {
  asOf: now,
  since,
  local: [],
  events: observations([back(1), back(2)], now),
};
const at = new Date(now - 60_000);
const rows: LiveRow[] = [
  { ...target, state: "unavailable", price: msrp + 2000, at },
  { ...walmart, state: "marketplace", price: msrp + 6000, at },
  { ...amazon, state: "no_offer", price: null, at },
];
const input: ProductInput = {
  product: target.product,
  rows,
  evidence: listingEvidence(rows, history, market),
  since,
};
const page = (store?: ProductInput["store"]) => ({ ...input, store });

describe("Pokémon record sentences repeat only the delayed public record", () => {
  it("compares a price with MSRP in dollars and percent", () => {
    expect(against(6999, 4999)).toBe("$20.00 (40%) above the $49.99 US MSRP");
    expect(against(3999, 4999)).toBe("$10.00 (20%) below the $49.99 US MSRP");
    expect(against(4999, 4999)).toBe("matching the $49.99 US MSRP");
  });

  it("states stock, restocks, listed and third-party prices and item numbers on a product page", () => {
    const facts = productFacts(page());
    expect(facts[0]).toBe(
      "At the last check, Dec 28, 2026, 3:59 AM ET, " +
        title +
        " was sold out at Target, had only a third-party offer at Walmart, and had no featured offer at Amazon.",
    );
    const text = facts.join("\n");
    expect(text).toContain("RestockWire has recorded 2 confirmed online restocks of " + title + " since Dec 23, 2026.");
    expect(text).toContain(
      "The latest confirmed restock of " +
        title +
        " was at Amazon on Dec 27, 2026, 6:00 PM ET at " +
        usd(msrp) +
        ", at or below MSRP.",
    );
    expect(text).toContain(
      "The Target listing showed " + title + " at " + usd(msrp + 2000) + " on Dec 28, 2026, sold out when seen, ",
    );
    expect(text).toContain(against(msrp + 2000, msrp));
    // The seller comparison is the lowest third-party ask on record.
    expect(text).toContain(
      "Third-party asking prices on record at Walmart for " +
        title +
        " run " +
        usd(msrp + 5000) +
        "–" +
        usd(msrp + 12000),
    );
    expect(text).toContain("TCIN " + target.sku);
    expect(text).toContain("ASIN " + amazon.sku);
    const answers = productAnswers(page());
    expect(answers.map((x) => x.q)).toEqual([
      "When did " + title + " last restock online?",
      "What is the lowest price on record for " + title + "?",
      "Which item numbers does RestockWire track for " + title + "?",
    ]);
    // A confirmed restock beats a higher asking price and carries no caveat.
    expect(answers[1].a).toBe(
      usd(msrp) + " at a confirmed restock at Amazon on Dec 27, 2026, " + against(msrp, msrp) + ".",
    );
  });

  it("keeps a retailer page to its own listing, with one pointer to a lower price elsewhere", () => {
    const facts = productFacts(page("target"));
    const text = facts.join("\n");
    expect(facts[0]).toBe("At the last check, Dec 28, 2026, 3:59 AM ET, " + title + " was sold out at Target.");
    expect(text).toContain("no confirmed online restock of " + title + " at Target since Dec 23, 2026.");
    expect(text).toContain(
      "Elsewhere, the lowest price on record for " +
        title +
        " is " +
        usd(msrp) +
        " at a confirmed restock at Amazon on Dec 27, 2026.",
    );
    expect(text).not.toContain("Walmart");
    expect(text).not.toContain(usd(msrp + 6000));
    const low = productAnswers(page("target")).find((x) => x.q.startsWith("What is the lowest price"))!;
    expect(low.a).toBe(
      usd(msrp + 2000) +
        " on a sold-out listing at Target on Dec 23, 2026, " +
        against(msrp + 2000, msrp) +
        ". An asking price alone doesn’t confirm shipping.",
    );
    const own = productFacts(page("amazon")).join("\n");
    expect(own).toContain("The latest confirmed restock of " + title + " at Amazon was on Dec 27, 2026, 6:00 PM ET");
    expect(own).not.toContain("Elsewhere");
  });

  it("turns a retailer without a monitored listing into a pointer to the tracked ones", () => {
    const facts = productFacts(page("costco"));
    expect(facts[0]).toContain("RestockWire tracks " + title + " at Target (TCIN " + target.sku + ")");
    expect(facts.join("\n")).not.toMatch(/At the last check|at Costco/);
    expect(productAnswers(page("costco"))).toEqual([
      {
        q: "Where does RestockWire track " + title + " instead of Costco?",
        a: facts[0],
      },
    ]);
  });

  it("never states a Costco catalog figure as a recorded price", () => {
    const row: LiveRow[] = [{ ...costco, state: "unavailable", price: null, at }];
    const own = {
      product: costco.product,
      rows: row,
      evidence: listingEvidence(row, history, market),
      since,
    };
    const text = [...productFacts(own), ...productAnswers(own).map((x) => x.a)].join("\n");
    expect(text).not.toContain("$99.99");
    expect(text).not.toMatch(/lowest price on record|asking price/);
    expect(text).toContain("was sold out at Costco.");
  });

  it("summarises a group and answers from the same sentences", () => {
    const group = {
      subject: "Pokémon cards",
      rows,
      evidence: input.evidence,
      since,
    };
    const facts = groupFacts(group);
    expect(facts[0]).toBe(
      "At the last check, Dec 28, 2026, 3:59 AM ET, 0 of 3 monitored listings for Pokémon cards were in stock for shipping. 1 was sold out, 1 had only a third-party offer, and 1 had no featured offer.",
    );
    expect(facts.join("\n")).toContain("1 of 1 listed price on record for Pokémon cards is above US MSRP");
    for (const { q, a } of groupAnswers(group)) {
      expect(q.endsWith("?")).toBe(true);
      expect(facts.join(" ")).toContain(a);
    }
    expect(groupFacts({ ...group, rows: [], evidence: [] })).toEqual([]);
    expect(groupAnswers({ ...group, rows: [], evidence: [] })).toEqual([]);
  });

  it("writes complete, distinct sentences and short answers for every page scope", () => {
    for (const store of [undefined, "target", "walmart", "amazon", "costco"] as const) {
      const facts = productFacts(page(store));
      expect(new Set(facts).size).toBe(facts.length);
      for (const fact of facts) {
        expect(fact).not.toMatch(/undefined|NaN|null|\[object|fastest|!|  /);
        expect(fact.endsWith("."), fact).toBe(true);
      }
      const answers = productAnswers(page(store));
      expect(new Set(answers.map((x) => x.q)).size).toBe(answers.length);
      for (const { q, a } of answers) {
        expect(q.endsWith("?"), q).toBe(true);
        expect(a.split(/(?<=\.)\s+(?=[A-Z])/).length, a).toBeLessThanOrEqual(2);
      }
    }
    // Without readings there is nothing to say beyond the reference price.
    expect(
      productFacts({
        product: target.product,
        rows: [],
        evidence: [],
        since: null,
      }).length,
    ).toBeLessThan(2);
  });
});

describe("a listing added after the archive began", () => {
  // First seen six hours before the read: 10:00 PM Eastern on Dec 27.
  const late: Market = {
    items: new Map([
      [target.key, held([{ ...quote(target, "unspecified", msrp + 2000, msrp + 2000), first: now - 6 * hour }])],
      [walmart.key, market.items.get(walmart.key)!],
    ]),
    checks: new Map(),
  };
  const quiet: NonNullable<HistorySnapshot> = { ...history, events: [] };
  const fresh = rows.filter((r) => r.store !== "amazon");

  it("starts a no-restock sentence at that listing's first check", () => {
    const facts = productFacts({ ...input, store: "target", evidence: listingEvidence(rows, quiet, late) });
    expect(facts.join("\n")).toContain("no confirmed online restock of " + title + " at Target since Dec 27, 2026.");
    const old = productFacts({ ...input, store: "walmart", evidence: listingEvidence(rows, quiet, late) });
    expect(old.join("\n")).toContain("no confirmed online restock of " + title + " at Walmart since Dec 23, 2026.");
  });

  it("starts a group's no-restock sentence at its newest listing", () => {
    const facts = groupFacts({
      subject: "Pokémon cards",
      rows: fresh,
      evidence: listingEvidence(fresh, quiet, late),
      since,
    });
    expect(facts.join("\n")).toContain("no confirmed online restock across Pokémon cards since Dec 27, 2026.");
  });

  it("counts restocks from the oldest listing's start", () => {
    const facts = productFacts({ ...input, evidence: listingEvidence(rows, history, late) });
    expect(facts.join("\n")).toContain("2 confirmed online restocks of " + title + " since Dec 23, 2026.");
  });
});
