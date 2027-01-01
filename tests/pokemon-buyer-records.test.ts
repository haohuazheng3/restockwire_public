import { describe, expect, it } from "vitest";
import { listings } from "@/lib/pokemon/catalog";
import { atRetail, boardRows, type PublicBoard } from "@/lib/pokemon/liveBoard";
import { buyerItems, buyingOptions, doubleUpc, sellerExamples, singleUpc } from "@/lib/pokemon/buyerData";
import { productMsrp, priceGuide } from "@/lib/pokemon/prices";
import { dayMs, observations, type HistorySnapshot, type ReturnRow } from "@/lib/pokemon/history";
import {
  compareEvidence,
  historicalAmazon,
  pastSignal,
  difference,
  durationRange,
  elapsed,
  listingEvidence,
  observedSpan,
  priceSteps,
  shippingPrices,
  weeklyFacts,
} from "@/lib/pokemon/retailHistory";
import type { HistoryItem, Quoted, TimelinePoint } from "@/lib/pokemon/offerHistory";
import { stockClock } from "@/lib/pokemon/stockClock";

const now = Date.parse("2026-12-24T05:00:00Z");
const target = listings.find((l) => l.store === "target" && l.product.name === "Elite Trainer Box")!;
const amazon = listings.find((l) => l.store === "amazon" && !!productMsrp(l.product.id))!;
const costco = listings.find((l) => l.store === "costco")!;
const mixed = listings.find((l) => priceGuide(l.product.id).kind === "variant")!;
const msrp = productMsrp(target.product.id)!;
const iso = (t: number) => new Date(t).toISOString();

describe("buying recommendations use only verifiable public shipping offers", () => {
  it("uses an exact edition at or below MSRP, without interpreting a catalog price or a warehouse pack as retail", () => {
    expect(atRetail(target.product.id, msrp)).toBe(true);
    expect(atRetail(target.product.id, msrp - 1)).toBe(true);
    for (const price of [msrp + 1, 0, -1, 12.5, null, NaN]) expect(atRetail(target.product.id, price)).toBe(false);
    expect(atRetail(mixed.product.id, 1)).toBe(false);
    expect(buyerItems("at-msrp")).not.toContain(mixed);
    expect(new Set(buyerItems("30th-celebration-upc-price").map((l) => l.product.id))).toEqual(
      new Set([singleUpc, doubleUpc]),
    );
    expect(buyerItems("costco-restock-alerts").every((l) => l.store === "costco")).toBe(true);
    expect(buyerItems("walmart-drawings").every((l) => l.store === "walmart")).toBe(true);
    expect(new Set(buyerItems("preorders").map((l) => l.store))).toEqual(new Set(["walmart", "amazon"]));
    expect(difference(msrp, msrp)).toBe("At MSRP");
    expect(difference(msrp + 300, msrp)).toBe("$3.00 above MSRP");
  });
  it("applies the same stock check to the board and guide, including stale data, marketplace and budget edges", () => {
    const sample = { key: target.key, at: now - 8000, state: "available", price: msrp } as const;
    const snapshot: PublicBoard = { now, rows: [sample, { ...sample, key: costco.key, price: 1 }] };
    const offers = buyingOptions(snapshot, [target, costco], now);
    expect(offers.active).toHaveLength(2);
    expect(offers.priced.map((r) => r.l.key)).toEqual([target.key]);
    expect(offers.matches.map((r) => r.price)).toEqual([msrp]);
    expect(offers.rows[1].price).toBeNull();
    const run = (price: number) => buyingOptions({ now, rows: [{ ...sample, price }] }, [target], now);
    expect(run(5999).under).toHaveLength(1);
    expect(run(6000).under).toHaveLength(0);
    expect(run(msrp + 123).premium[0].extra).toBe(123);
    expect(buyingOptions(null, [target], now).active).toEqual([]);
    expect(buyingOptions({ ...snapshot, now: now - 90001 }, [target], now).active).toEqual([]);
    for (const patch of [
      { at: now - 90001 },
      { at: now + 1 },
      { state: "marketplace" },
      { state: "drawing" },
      { state: "preorder" },
      { state: "unavailable" },
      { state: "unknown" },
    ] as const) {
      const board = { now, rows: [{ ...sample, ...patch }] };
      expect(buyingOptions(board, [target], now).active).toEqual([]);
      expect(boardRows(board, "target", now).find((r) => r.product.id === target.product.id)!.available).toEqual([]);
    }
  });
  it("presents stable US local times across DST and midnight", () => {
    expect(stockClock(now)).toBe("Dec 24, 2026, 12:00:00 AM ET");
    expect(stockClock(Date.parse("2026-07-03T16:01:02Z"), true)).toBe("12:01:02 PM ET");
    expect(stockClock(Date.parse("2026-03-08T07:00:00Z"), true)).toBe("3:00:00 AM ET");
  });
});

const data = (): HistoryItem => ({
  confirmed: now - 600000,
  confirmedPrice: 4437,
  confirmedLow: 4200,
  quotes: [],
  spots: [],
  events: [],
  activity: [],
});
const quote: Quoted = {
  listing: amazon.key,
  first: now - 5000,
  last: now,
  merchant: "marketplace",
  seller: "Example",
  route: "shipping",
  low: 5599,
  high: 5599,
  latest: 5599,
  sum: 5599,
  n: 1,
  lowAt: now,
  highAt: now,
  lastState: "marketplace",
  lowState: "marketplace",
};
function point(mins: number, cents: number, patch: Partial<TimelinePoint> = {}): TimelinePoint {
  const last = now - mins * 60000;
  return {
    listing: amazon.key,
    first: last - 61000,
    last,
    merchant: "direct",
    route: "shipping",
    seller: "Amazon",
    cents,
    state: "available",
    track: "listing",
    starts: null,
    ends: null,
    ...patch,
  };
}
describe("historical price, stock and duration are different facts", () => {
  it("prevents seller, edition, shipping and preorder crossovers", () => {
    const record = data();
    record.quotes = [
      quote,
      { ...quote, route: "preorder", latest: 100 },
      { ...quote, listing: target.key, latest: 1 },
      { ...quote, merchant: "direct", seller: "Amazon", lastState: "unavailable", latest: 1799 },
    ];
    const prices = shippingPrices(amazon, record);
    expect(prices.market?.n).toBe(1);
    expect(prices.market?.latest.latest).toBe(5599);
    expect(prices.retailer?.latest.latest).toBe(1799);
    expect(prices.low).toBe(4200);
    expect(shippingPrices(costco, record).confirmed).toBeNull();
    expect(shippingPrices(costco, record).low).toBeNull();
    const market = { items: new Map([[amazon.key, record]]), checks: new Map() };
    expect(sellerExamples(market).map((s) => s.quote.seller)).toEqual(["Example"]);
    record.quotes = [{ ...quote, lastState: "unavailable" }];
    expect(sellerExamples(market)).toEqual([]);
  });
  it("limits a chart to one seller and SKU, folds repeated observations and drops ambiguous merchants", () => {
    const resold = { merchant: "marketplace", seller: "Market", state: "marketplace" } as const;
    const rows = [
      point(2, 1500, resold),
      point(6, 1500, resold),
      point(8, 1400, resold),
      point(5, 1255),
      point(3, 999, { ...resold, seller: "Other" }),
      point(7, 99, { ...resold, listing: target.key }),
      point(1, 250, { ...resold, route: "preorder" }),
      point(4, 345, { ...resold, seller: null }),
    ];
    const chart = priceSteps(amazon, rows)!;
    expect(chart.seller).toBe("Market");
    expect(chart.steps.map((s) => s.price)).toEqual([1400, 1500]);
    expect(chart.peak).toBe(1500);
    expect(chart.steps.at(-1)?.last).toBe(now - 120000);
    expect(priceSteps(amazon, [point(4, 2750), point(3, 2750)])).toBeUndefined();
    expect(priceSteps(amazon, [...rows, point(2, 2222)])?.direct).toBe(true);
    expect(priceSteps(costco, rows)).toBeUndefined();
  });
  it("distinguishes a matching offer from a later signal and never guesses when the buyer lost access", () => {
    const record = data();
    const episode = point(5, 4437, { first: now - 660000 });
    expect(observedSpan(amazon, record, [episode])).toMatchObject({ sameOffer: true, delta: 300000 });
    expect(observedSpan(amazon, record, [{ ...episode, merchant: "marketplace" }])).toBeUndefined();
    record.activity = [
      {
        listing: amazon.key,
        route: "shipping",
        first: now - 710000,
        last: now,
        positive: now - 274000,
        state: "unverified",
        mentions: 3,
        sellers: 2,
      },
    ];
    const span = observedSpan(amazon, record, [])!;
    expect(span.sameOffer).toBe(false);
    expect(elapsed(span.delta)).toBe("5m 26s");
    record.activity[0].positive = now + 1000;
    expect(observedSpan(amazon, record, [])).toBeUndefined();
    expect(durationRange({ lo: 10999, hi: 31001 })).toBe("under 32s");
  });
  it("keeps each archived Amazon observation tied to the original return and out of sellout statistics", () => {
    expect(historicalAmazon).toHaveLength(5);
    for (const row of historicalAmazon) {
      expect(row.l.store).toBe("amazon");
      expect(row.delta).toBeGreaterThan(0);
      expect(row.observed).toBeLessThan(row.changed);
      const entry = { l: row.l, time: row.confirmed, price: null, msrp: null, window: null, prior: true };
      expect(pastSignal(entry)).toBe(row);
      expect(pastSignal({ ...entry, time: row.confirmed + 1000 })).toBeUndefined();
      expect(pastSignal({ ...entry, prior: false })).toBeUndefined();
      expect(pastSignal({ ...entry, l: target })).toBeUndefined();
    }
  });

  it("requires 30 completed returns for a typical duration, 30 gaps for a typical interval and excludes old time-only records", () => {
    const one = (i: number, outcome: ReturnRow["outcome"] = "out"): ReturnRow => {
      const t = now - i * 1800000;
      return {
        listing: amazon.key,
        confirmed_at: iso(t),
        price_cents: 4437,
        outcome,
        last_positive: iso(t + 252000),
        first_negative: iso(t + 273000),
      };
    };
    const slice = (n: number): NonNullable<HistorySnapshot> => ({
      asOf: now,
      since: now - 20 * dayMs,
      local: [],
      events: observations([...Array.from({ length: n }, (_, i) => one(i + 1)), one(36, "prior"), one(1)], now),
    });
    const short = listingEvidence([amazon], slice(29), null)[0];
    expect(short.earlier?.price).toBeNull();
    expect(short.returns).toBe(29);
    expect(short.medianWindow).toBeNull();
    expect(short.medianGap).toBeNull();
    const long = listingEvidence([target, amazon], slice(30), null).sort(compareEvidence)[0];
    expect(long.l).toBe(amazon);
    expect(long.medianWindow).toBe("under 4m 33s");
    expect(long.medianGap).toBeNull();
    expect(listingEvidence([amazon], slice(31), null)[0].medianGap).toBe(1800000);
    const week = weeklyFacts(slice(30), [amazon, target]);
    expect(week).toMatchObject({ count: 30, productCount: 1 });
    expect(week.products[0]).toMatchObject({ n: 30, product: amazon.product, last: now - 1800000 });
    expect([...week.products[0].stores]).toEqual(["amazon"]);
    const interrupted = { ...slice(0), events: observations([one(1, "interrupted"), one(2, "watching")], now) };
    expect(listingEvidence([amazon], interrupted, null)[0].windows).toHaveLength(0);
    expect(listingEvidence([amazon], null, null)[0].last).toBeUndefined();
  });
});
