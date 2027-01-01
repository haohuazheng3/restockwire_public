import { mkdtempSync, rmSync, readdirSync, appendFileSync, truncateSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { it, expect, vi, describe } from "vitest";
import { listings } from "@/lib/pokemon/catalog";
import { sellerName, validPrice, type Point } from "@/lib/pokemon/offer";
import {
  namedSellers,
  offerTimeline,
  recordedRange,
  summarize,
  historyCursor,
  type Market,
  type HistoryItem,
  type Quoted,
} from "@/lib/pokemon/offerHistory";
import { OfferDetails, ProductVerdict, MarketIndex } from "@/app/pokemon/[[...parts]]/OfferHistory";
import { OfferBatch, earlyPoint, type RecordedPoll } from "../poller/pokemonObservations";
import { PollArchive } from "../poller/pokemonArchive";
import { readSegments } from "../poller/pokemonHistory";
const recordedSQL = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ db: () => ({ execute: recordedSQL }), hasDatabase: () => true }));
vi.mock("@/components/ui/PendingLink", () => ({
  PendingLink: (props: Record<string, unknown>) => createElement("a", props),
}));

const at = Date.parse("2026-12-23T01:00:00Z");
const w = listings.find((l) => l.key === "walmart-20640569221")!;
function sample(time = at, seller = "A seller", price = 109.99): RecordedPoll {
  return {
    v: 1,
    start: time,
    ms: 173,
    store: w.store,
    source: "scrapely",
    status: 200,
    items: [
      {
        sku: w.sku, publicSample: true,
        state: "marketplace",
        price: null,
        vendor: {
          id: w.sku,
          urlSku: w.sku,
          status: "ok",
          fetchedAt: time + 90,
          amount: price,
          currency: "USD",
          seller,
          title: "Pokémon TCG: 30th Celebration Elite Trainer Box",
          walmart: { thirdPartySeller: true, onlineAvailable: true, preOrder: false },
        },
      },
    ],
  };
}
function collect(...polls: RecordedPoll[]) {
  const batch = new OfferBatch();
  for (const poll of polls) batch.record(poll, at + 1e6);
  return batch.merge();
}
describe("Public listing observations", () => {
  it("filters unsaved accelerated and unmarked observations per SKU before computing prices, times or sellers", () => {
    const hidden = sample(at + 3000, "Hidden seller", 1);
    hidden.items[0].publicSample = false;
    const unmarked = sample(at + 5000, "Untagged seller", 2);
    delete unmarked.items[0].publicSample;
    const mixed = sample(at + 30000, "Public seller", 75);
    mixed.items.unshift(hidden.items[0], unmarked.items[0]);
    expect(collect(hidden, unmarked)).toEqual([]);
    expect(collect(sample(), hidden, unmarked, mixed)).toMatchObject([
      { seller: "A seller", cents: 10999, last: at + 173 },
      { seller: "Public seller", cents: 7500, first: at + 30173 },
    ]);
    const l = listings.find(l => l.store === "costco")!;
    const p = { ...sample(), store: l.store, source: "costco-online",
      items: [{ sku: l.sku, state: "available", publicSample: false }],
      evidence: { itemNumber: l.sku, isAvailable: true },
    };
    expect(collect(p)).toEqual([]);
    p.items[0].publicSample = true;
    expect(collect(p)).toHaveLength(1);
    expect(collect({ ...p, retest: true })).toEqual([]);
  });
  it("keeps saved accelerated prices and verified multi-seller quotes separate from checkout", () => {
    const paid = sample();
    paid.items[0].publicSample = false;
    paid.saved = true;
    expect(collect(paid)).toMatchObject([{ cents: 10999, merchant: "marketplace" }]);
    const sku = listings.find(l => l.store === "amazon")!.sku;
    const direct: RecordedPoll = { ...sample(), store: "amazon", source: "amazon-offers",
      items: [{ sku, state: "candidate", price: 4499, verifiedDirect: true,
        vendor: { id: sku, asin: sku, seller: "Amazon.com", currency: "USD", amount: 44.99, status: "ok", fetchedAt: at } }] };
    expect(collect(direct)).toMatchObject([{ track: "signal", state: "listed", cents: 4499, merchant: "direct" }]);
    expect(collect({ ...direct, source: "amazon-offer-check" })).toEqual([]);
    direct.items[0].verifiedDirect = false;
    expect(collect(direct)).toEqual([]);
  });
  it("retains a one-off seller at the same price and a one-poll price change, independently of checkout", () => {
    const entries = collect(
      sample(),
      sample(at + 5000),
      sample(at + 10000, "B"),
      sample(at + 15000, "B", 94.5),
      sample(at + 20000, "B"),
    );
    expect(entries.map((e) => [e.seller, e.cents])).toEqual([
      ["A seller", 10999],
      ["B", 10999],
      ["B", 9450],
      ["B", 10999],
    ]);
    expect(entries[0].last - entries[0].first).toBe(5000);
    expect(entries.every((e) => e.state === "marketplace" && e.merchant === "marketplace")).toBe(true);
    const next = new OfferBatch();
    next.record(sample(at + 25000, "B"), at + 30000);
    expect(next.merge(entries)).toMatchObject([{ first: entries[3].first, last: at + 25173 }]);
    expect(next.merge(next.merge(entries))).toEqual([]);
  });
  it("keeps direct, marketplace preorder and inconclusive listings distinct", () => {
    const direct = sample(at, "Walmart.com", 69.97);
    direct.items[0].vendor!.walmart!.thirdPartySeller = false;
    direct.items[0].state = "available";
    const third = sample(at + 20000, "Marketplace", 169);
    third.items[0].vendor!.walmart!.preOrder = true;
    const disputed = sample(at + 40000);
    disputed.items[0].state = "unknown";
    disputed.items[0].error = "offer_fields";
    expect(collect(direct, third, disputed)).toMatchObject([
      { merchant: "direct", route: "shipping", cents: 6997 },
      { merchant: "marketplace", route: "preorder", cents: 16900 },
      { state: "unverified", cents: 10999 },
    ]);
  });
  it("rejects errors, stale or mismatched quotes and private text", () => {
    const mismatch = sample(),
      stale = sample(),
      failed = sample(),
      badTitle = sample(),
      control = sample();
    mismatch.items[0].vendor!.walmart!.usItemId = "99999999";
    stale.items[0].vendor!.fetchedAt = at - 90000;
    failed.status = 429;
    badTitle.items[0].vendor!.title = "Trading card sleeves";
    control.items[0].control = true;
    expect(collect(mismatch, stale, failed, badTitle, control)).toEqual([]);
    expect(collect(sample(at, "<private@example.com>"))[0].seller).toBeNull();
    expect(sellerName("Cookie=abc")).toBeNull();
    expect([0, NaN, -1, 12.4, 1000000].map(validPrice)).toEqual([null, null, null, null, null]);
    expect(earlyPoint("retired-123", at, "available", 4000)).toBeUndefined();
    expect(earlyPoint(w.key, at, "marketplace")).toMatchObject({ track: "signal", cents: null });
  });
  it("keeps correctly identified sold-out Target prices without inferring a seller", () => {
    const t = listings.find((l) => l.store === "target")!;
    const p = sample();
    p.store = t.store;
    p.items = [
      {
        sku: t.sku, publicSample: true,
        state: "unavailable",
        vendor: {
          id: t.sku,
          target: { tcin: t.sku },
          title: w.product.title,
          status: "ok",
          amount: 69.99,
          currency: "USD",
          fetchedAt: at + 100,
        },
      },
    ];
    expect(collect(p)).toMatchObject([
      { merchant: "unspecified", seller: null, cents: 6999, state: "unavailable" },
    ]);
    p.items[0].vendor!.target!.tcin = "0";
    expect(collect(p)).toEqual([]);
  });
  it("does not reinterpret a retired GameStop price, Amazon invite or Costco site check as shipping", () => {
    const a = listings.find((l) => l.store === "amazon")!;
    const batch = new OfferBatch();
    batch.record({
      ...sample(),
      store: "gamestop",
      source: "gamestop",
      items: [{ sku: "449048", state: "available", publicSample: true, price: 9999 }],
    });
    batch.record({
      ...sample(),
      store: a.store,
      source: "amazon-invitation",
      items: [{ sku: a.sku, state: "invitation", price: 2999 }],
    });
    batch.record({
      ...sample(),
      store: "costco",
      source: "costco-queue",
      items: [],
      evidence: { integrations: 1 },
    });
    expect(batch.merge()).toMatchObject([
      { route: "invitation", state: "invitation" },
    ]);
    expect(batch.checks.has("costco-queue")).toBeTruthy();
  });
  it("captures a one-time calendar price without asserting queue access", () => {
    const p: RecordedPoll = {
      ...sample(),
      source: "walmart-queue",
      items: [
        {
          sku: w.sku,
          state: "scheduled",
          price: 5499,
          event: { kind: "queue", startsAt: at + 120000, endsAt: at + 180000 },
        },
      ],
    };
    expect(collect(p)).toMatchObject([
      { route: "queue", track: "queue", state: "scheduled", cents: 5499, starts: at + 120000 },
    ]);
    expect(collect({ ...p, items: [] })).toEqual([]);
  });
  it("resumes at gzip member boundaries and retries partial or uncommitted writes", async () => {
    const root = mkdtempSync(join(tmpdir(), "pokemon-offer-"));
    try {
      const archive = new PollArchive(root, 10000000, () => 5000000000);
      function send(time: number, price: number) {
        archive.record({
          source: "amazon-invitation",
          store: "amazon",
          status: 200,
          start: time,
          ms: 30,
          items: [{ sku: listings.find((l) => l.store === "amazon")!.sku, state: "invitation", price, publicSample: true }],
        });
        archive.flush();
      }
      const cursors = new Map<string, number>();
      const written: Point[] = [];
      const save = async (b: OfferBatch) => {
        written.push(...b.merge());
      };
      send(at, 1000);
      await expect(
        readSegments(root, cursors, async () => {
          throw Error("DB offline");
        }),
      ).rejects.toThrow("DB offline");
      expect(cursors.size).toBe(0);
      await readSegments(root, cursors, save);
      await readSegments(root, cursors, save);
      const folder = join(root, "poll-archive");
      const path = join(folder, readdirSync(folder)[0]);
      const size = statSync(path).size;
      appendFileSync(path, Buffer.from([31, 139, 8]));
      await expect(readSegments(root, cursors, save)).rejects.toThrow();
      expect([...cursors.values()]).toEqual([size]);
      truncateSync(path, size);
      send(at + 20000, 1200);
      await readSegments(root, cursors, save);
      expect(written.map((p) => p.cents)).toEqual([1000, 1200]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

const q: Quoted = {
  listing: w.key,
  merchant: "marketplace",
  route: "shipping",
  first: at,
  last: at + 40000,
  n: 2,
  sum: 30100,
  low: 13000,
  high: 17100,
  latest: 17100,
  lowAt: at,
  highAt: at + 40000,
  lowState: "marketplace",
  lastState: "marketplace",
  seller: "Card shop",
};
const item: HistoryItem = {
  quotes: [q],
  activity: [],
  spots: [
    {
      listing: w.key,
      kind: "comparison",
      day: "2026-12-22",
      at,
      merchant: "marketplace",
      area: "95829",
      cents: 11295,
      offers: 29,
      seller: null,
    },
  ],
  confirmed: null,
  confirmedPrice: null,
  confirmedLow: null,
  events: [
    {
      listing: w.key,
      kind: "drawing",
      first: at,
      last: at + 30000,
      starts: at + 60000,
      ends: at + 100000,
      cents: 6997,
      withdrawn: false,
      releaseDate: null,
    },
  ],
};
const market: Market = { items: new Map([[w.key, item]]), checks: new Map() };
describe("Seller history in server HTML", () => {
  it("uses each Target design's own historical shipping quote in a sold-out summary", () => {
    const rows = ["target-1012850570", "target-1012850572"].map((key) => ({
      ...listings.find((l) => l.key === key)!, state: "unavailable" as const, price: null,
    }));
    const [day, night] = rows;
    const quotes = (listing: string, price: number): Quoted => ({
      ...q, listing, merchant: "unspecified", seller: null, lowState: "unavailable", lastState: "unavailable",
      n: 1, low: price, high: price, sum: price, latest: price,
    });
    const history: Market = { items: new Map(), checks: new Map() };
    const verdict = () => renderToStaticMarkup(createElement(ProductVerdict, { rows, market: history }));
    history.items.set(day.key, { ...item, spots: [], quotes: [quotes(day.key, 24999)] });
    expect(verdict()).not.toContain("$249.99");
    history.items.set(night.key, { ...item, spots: [], quotes: [quotes(night.key, 24999)] });
    expect(verdict()).toContain("Last listed at $249.99 each.");
    history.items.set(night.key, { ...item, spots: [], quotes: [quotes(night.key, 19999)] });
    expect(verdict()).toContain("Last listed at $249.99 for Day and $199.99 for Night.");
    for (const wrong of [quotes(day.key, 24999), { ...quotes(night.key, 24999), merchant: "marketplace" as const },
      { ...quotes(night.key, 24999), route: "preorder" as const }]) {
      history.items.set(night.key, { ...item, spots: [], quotes: [wrong] });
      expect(verdict()).not.toContain("$249.99");
    }
  });
  it("isolates individual warehouse histories and never attaches them to another Costco item", async () => {
    const tracked = listings.find((l) => l.key === "costco-2007495")!;
    const other = listings.find((l) => l.key === "costco-2007493")!;
    const pg = new PgDialect();
    const queries: ReturnType<typeof pg.sqlToQuery>[] = [];
    recordedSQL.mockImplementation(async (statement: SQL) => {
      const q = pg.sqlToQuery(statement);
      queries.push(q);
      return {
        rows: q.params.includes("454")
          ? [
              {
                listing: tracked.key,
                track: "warehouse",
                route: "store",
                first: at,
                last: at,
                state: "store",
                merchant: "direct",
                cents: null,
                warehouse: "454",
                level: "NOSTOCK",
              },
            ]
          : [],
      };
    });
    const timeline = await offerTimeline([tracked], undefined, "454");
    await offerTimeline([tracked], undefined, "454");
    await offerTimeline([tracked], undefined, "1");
    await offerTimeline([tracked]);
    await offerTimeline([other], undefined, "454");
    expect(queries).toHaveLength(4);
    expect(queries[0].params).toContain("454");
    expect(queries[1].params).not.toContain("454");
    expect(queries[2].sql).toContain("where restocked");
    expect(queries[3].sql).not.toContain("pokemon_warehouse_history");
    const html = renderToStaticMarkup(
      createElement(OfferDetails, {
        items: [tracked],
        timeline,
        path: tracked.path,
        warehouse: "454",
        market,
      }),
    );
    expect(html).toContain("Costco warehouse #454");
    expect(html).toContain("In store · Out of stock");
    expect(html).not.toContain("Sold out online");
  });
  it("weights quote episodes, not sellers, and excludes a comparison minimum and drawing from the mean", () => {
    expect(summarize([q, { ...q, merchant: "direct", n: 1, sum: 7600 }])?.average).toBe(12567);
    expect(recordedRange(item)).toMatchObject({ low: 11295, high: 17100, quote: { average: 15050, n: 2 } });
    expect(recordedRange(item, "direct")).toBeUndefined();
    expect(summarize([])).toBeUndefined();
  });
  it("exposes four routes, a qualified verdict, history and working cursor links without product offer markup", () => {
    const html = renderToStaticMarkup(
      createElement(OfferDetails, {
        items: [w],
        path: w.path,
        market,
        timeline: { rows: collect(sample()), older: at },
      }),
    );
    for (const v of [
      "Shipping",
      "Preorder",
      "Queue",
      "Drawing",
      "A seller",
      "Card shop",
      "$112.95",
      "$150.50",
      "$69.97",
      "No direct price recorded",
      "Open entry was not verified",
      "?before=" + at + "#listing-timeline",
      "Lowest of 29 third-party offers",
    ])
      expect(html).toContain(v);
    expect(html).not.toMatch(/schema.org\/InStock|application\/ld\+json|credit|cookie|operator|scrapely/i);
    const first = renderToStaticMarkup(
      createElement(ProductVerdict, { rows: [{ ...w, price: null, state: "marketplace" }], market }),
    );
    expect(first).toContain("Walmart showed this edition from a third-party seller, not from Walmart itself.");
    expect(first).not.toMatch(/unconfirmed|unverified/);
    expect(first).toContain("$112.95");
    expect(first).not.toContain("in stock");
    const index = renderToStaticMarkup(createElement(MarketIndex, { items: [w], market }));
    expect(index).toContain(w.path + "#offer-history");
    expect(index).toContain("Low $112.95");
  });
  it("links a seller’s routes without folding another seller, a spot check or event into their average", () => {
    const rows = namedSellers({
      ...item,
      quotes: [
        q,
        { ...q, route: "preorder", n: 1, sum: 10100, latest: 10100, low: 10100, high: 10100, last: at + 66000 },
        { ...q, seller: "Second seller", n: 1, sum: 8000, latest: 8000, low: 8000, high: 8000 },
        { ...q, seller: null, merchant: "unspecified" },
      ],
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      n: 3,
      low: 10100,
      average: 13400,
      high: 17100,
      latest: { route: "preorder" },
    });
    expect(rows[1]).toMatchObject({ n: 1, average: 8000, latest: { seller: "Second seller" } });
  });
  it("distinguishes a sold-out low from a verified shipping low in the summary and breakdown", () => {
    const data: HistoryItem = {
      ...item,
      quotes: [{ ...q, low: 6997, lowState: "unavailable", sum: 24097 }],
      confirmed: at + 60000,
      confirmedLow: 8999,
      confirmedPrice: 9099,
    };
    const prices = { ...market, items: new Map([[w.key, data]]) };
    const first = renderToStaticMarkup(
      createElement(ProductVerdict, { rows: [{ ...w, price: null, state: "marketplace" }], market: prices }),
    );
    expect(first).toContain("showed sold out at $69.97");
    const html = renderToStaticMarkup(
      createElement(OfferDetails, { items: [w], market: prices, timeline: { rows: [] }, path: w.path }),
    );
    expect(html).toContain("Sold out when seen");
    expect(html).toContain("Lowest confirmed in stock · $89.99");
    expect(html).toContain("Prices by seller");
    expect(html).not.toContain("Lowest confirmed in stock · $69.97");
  });
  it("lists a one-off named seller and includes their range without turning a spot check into a regular price", () => {
    const data: HistoryItem = {
      ...item,
      spots: [
        ...item.spots,
        { ...item.spots[0], at: null, kind: "single", seller: "Once only", offers: 1, cents: 7700 },
        { ...item.spots[0], at: null, kind: "single", seller: "Card shop", offers: 1, cents: 8800 },
        { ...item.spots[0], at: null, kind: "invitation", seller: "Invitation only", offers: 1, cents: 2600 },
      ],
    };
    const sellers = namedSellers(data);
    expect(sellers).toHaveLength(2);
    expect(sellers[0]).toMatchObject({ seller: "Card shop", low: 8800, high: 17100, n: 2, average: 15050 });
    expect(sellers[1]).toMatchObject({ seller: "Once only", low: 7700, high: 7700, n: 0, average: null });
    const html = renderToStaticMarkup(
      createElement(OfferDetails, {
        items: [w],
        market: { ...market, items: new Map([[w.key, data]]) },
        timeline: { rows: [] },
        path: w.path,
      }),
    );
    const sellersSection = html.split("Prices by seller")[1].split("</details>")[0];
    expect(sellersSection).toContain("2 named sellers");
    expect(sellersSection).toContain("Once only");
    expect(sellersSection).toContain("$77.00");
    expect(sellersSection).not.toContain("Invitation only");
  });
  it("does not fabricate a price on a warehouse route or silently merge a manual combination", () => {
    const c = listings.find((l) => l.store === "costco" && l.sku !== "2007495")!;
    const empty: HistoryItem = { ...item, quotes: [], events: [], spots: [] };
    const html = renderToStaticMarkup(
      createElement(OfferDetails, {
        items: [c],
        market: { ...market, items: new Map([[c.key, empty]]) },
        timeline: { rows: [] },
        path: c.path,
      }),
    );
    expect(html).toContain("No warehouse feed for this item");
    expect(html).toContain("No item-level queue confirmation");
    expect(html).not.toContain("$0.00");
    const manual = renderToStaticMarkup(
      createElement(MarketIndex, { items: [w], market, product: true, manual: "Costco" }),
    );
    expect(manual).toContain("No matching monitored listing at Costco");
    expect(historyCursor(["1797900000000"])).toBeUndefined();
    expect(historyCursor("12+13")).toBeUndefined();
  });
});
