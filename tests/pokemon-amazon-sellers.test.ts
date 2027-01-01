import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listings } from "@/lib/pokemon/catalog";
import { vendor, type VendorRow } from "@/lib/pokemon/signals";
import { AmazonSellers } from "../poller/amazonSellers";
import type { AmazonQuote } from "../poller/amazonFollowups";
import { OfferBatch } from "../poller/pokemonObservations";
import { archivePoll } from "../poller/pokemonArchive";

vi.mock("../poller/pokemonArchive", () => ({ archivePoll: vi.fn() }));
const amazon = listings.filter(l => l.store === "amazon");
const [l, other] = amazon;
const asin = l.sku;
const now = () => new Date().toISOString();
const offer = (id: string) => ({ offerListingId: id, price: 44.37, condition: "new", currency: "USD",
  seller: { name: "Amazon.com", id: "ATVPDKIKX0DER" }, isBuybox: false, availability: "In Stock" });
const envelope = (row: object) => Response.json({ platform: "amazon", marketplace: "us", results: [row], credits: 0.000001 });
const fresh = (id: string) => envelope({ id: asin, asin, fetchedAt: now(), status: "ok", totalOffers: 2,
  offers: [{ ...offer("third"), price: 99.99, isBuybox: true, seller: { id: "market", name: "Reseller" } }, offer(id)] });
const check = (id: string, buyable = true) => envelope({ id, asin, offerListingId: id, fetchedAt: now(), status: "ok", buyable });
const missing = (totalOffers = 0) => envelope({ id: asin, asin, status: "ok", fetchedAt: now(), totalOffers, offers: [] });
const http = vi.fn();
const archive = vi.mocked(archivePoll);
const payload = (n: number) => JSON.parse(http.mock.calls[n][1].body);
let sellers: AmazonSellers;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", http.mockReset());
  archive.mockClear();
  sellers = new AmazonSellers("test-only", new AbortController().signal);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); });
async function scan() {
  http.mockResolvedValueOnce(fresh("discovery"));
  return sellers.scan(amazon);
}
async function read(patch: Partial<VendorRow> = {}) {
  const original: VendorRow = {
    id: asin, asin, title: l.product.title, url: l.url, fetchedAt: now(), status: "ok",
    availability: { inStock: true }, seller: { name: "Reseller" }, price: { currency: "USD", amount: 99.99 },
    buybox: { inStock: true, condition: "NEW", availabilityType: "IN_STOCK" }, ...patch,
  };
  const rows = new Map([[asin, original]]);
  const readings = [vendor(l, original, Date.now(), Date.now())];
  const [[focused]] = sellers.split([l]);
  const leads: AmazonQuote[] = [];
  const before = await sellers.supplement([l], rows, readings, Date.now(), focused, leads);
  return { observed: readings[0], row: rows.get(asin), featured: before.get(asin), leads };
}

describe("Amazon discovery and confirmation", () => {
  it("retains first-party prices for delayed history without advertising a failed checkout as stock", async () => {
    expect(await scan()).toEqual([{ listing: l, price: 4437 }]);
    expect(await scan()).toEqual([]);
    const first = archive.mock.calls[0][0].items.find(i => i.sku === asin);
    expect(first).toMatchObject({ verifiedDirect: true, state: "candidate", price: 4437,
      vendor: { seller: { name: "Amazon.com" }, asin, price: { amount: 44.37, currency: "USD" } } });
    expect(archive.mock.calls[0][0].items.find(i => i.sku === other.sku)).not.toHaveProperty("verifiedDirect");
    http.mockResolvedValueOnce(fresh("hidden")).mockResolvedValueOnce(check("hidden", false));
    expect((await read()).observed).toEqual({ state: "unverified", price: null });
    expect(archive.mock.calls.at(-1)![0].items[0]).toMatchObject({
      verifiedDirect: true, state: "not_buyable", price: 4437, confirm: true,
    });
    expect(JSON.stringify(archive.mock.calls)).not.toContain("offerListingId");
  });

  it("earns only one quick lookup for a persistently unbuyable or unresolved primary price", async () => {
    const patch = { seller: { name: "Amazon.com" }, buybox: { inStock: true, condition: "NEW", availabilityType: "IN_STOCK",
      offerListingId: "exact" } };
    const failed = async () => {
      http.mockResolvedValueOnce(check("exact", false));
      return read(patch);
    };
    expect((await failed()).leads).toEqual([{ listing: l, price: 9999 }]);
    vi.advanceTimersByTime(5000);
    expect((await failed()).leads).toEqual([]);
    vi.advanceTimersByTime(55_000);
    expect((await failed()).leads).toEqual([]);
    await read(); // separate seller, no first-party candidate
    expect((await failed()).leads).toHaveLength(1);
    http.mockResolvedValueOnce(check("exact", true));
    expect((await read(patch)).observed.state).toBe("available");
    const noId = { seller: patch.seller };
    expect((await read(noId)).leads).toHaveLength(1);
    expect((await read(noId)).leads).toHaveLength(0);
  });

  it("never falls back to an unconfirmed price during a purchase-check timeout or backoff", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await scan();
    http.mockResolvedValueOnce(fresh("short")).mockRejectedValueOnce(new DOMException("Timeout", "TimeoutError"));
    expect((await read()).observed.state).toBe("unverified");
    expect(sellers.canVerify(asin, Date.now())).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(sellers.canVerify(asin, Date.now())).toBe(true);
    http.mockResolvedValueOnce(fresh("again")).mockResolvedValueOnce(new Response("", { status: 429, headers: { "Retry-After": "60" } }));
    expect((await read()).observed.state).toBe("unverified");
    vi.advanceTimersByTime(30_000);
    expect(sellers.canVerify(asin, Date.now())).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(sellers.canVerify(asin, Date.now())).toBe(true);
  });
  it("scans the catalog once and never replays a discovery or a previous check as a second reading", async () => {
    expect((await read()).observed.state).toBe("marketplace");
    expect(http).not.toHaveBeenCalled();
    await scan();
    expect(payload(0)).toEqual({ platform: "amazon", marketplace: "us", condition: "new", ids: amazon.map(a => a.sku) });
    expect(sellers.split([other, l])).toEqual([[false, [other]], [true, [l]]]);
    for (const id of ["rotating-1", "rotating-2"]) {
      vi.advanceTimersByTime(5000);
      http.mockResolvedValueOnce(fresh(id)).mockResolvedValueOnce(check(id));
      const result = await read();
      const last = http.mock.calls.length - 1;
      expect(payload(last - 1).ids).toEqual([asin]);
      expect(http.mock.calls[last][0]).toBe("https://api.scrapelyserp.com/v1/offers/check");
      expect(payload(last)).toEqual({ platform: "amazon", marketplace: "us", offers: [{ asin, offerListingId: id }] });
      expect(result.observed).toEqual({ state: "available", price: 4437 });
      expect(result.featured?.price?.amount).toEqual(99.99);
      expect(result.row?.seller?.name).toEqual("Amazon.com");
      expect(result.row?.buybox).toBeUndefined();
    }
    expect(http).toHaveBeenCalledTimes(5);
    const history = new OfferBatch();
    for (const [p] of archive.mock.calls) {
      expect(p.saved).toBe(false);
      expect(JSON.stringify(p)).not.toMatch(/rotating-|test-only/);
      history.record({ v: 1, status: 200, store: p.store, source: p.source, ms: p.ms, start: p.start,
        items: p.items.map(({ sku, state, price }) => ({ sku, state, price })) });
    }
    expect(history.runs.size).toBe(0);
  });
  it("supports no featured offer, and won't arm on a partial list or failed buyability check", async () => {
    await scan();
    http.mockResolvedValueOnce(fresh("first")).mockResolvedValueOnce(check("first"));
    expect((await read({ availability: { inStock: false, message: "No featured offers" },
      buybox: { inStock: false, availabilityType: "OUT_OF_STOCK" } })).observed.state).toBe("available");
    for (const v of [check("negative", false), check("wrong")]) {
      http.mockResolvedValueOnce(fresh("negative")).mockResolvedValueOnce(v);
      expect((await read()).observed.state).toBe("unverified");
    }
    http.mockResolvedValueOnce(missing(10));
    expect((await read()).observed.state).toBe("unverified");
    for (let i = 0; i < 2; i++) {
      http.mockResolvedValueOnce(missing());
      expect((await read()).observed.state).toBe("marketplace");
    }
    expect(sellers.split([l])).toEqual([[false, [l]]]);
  });
  it("never bypasses product checks, explicit restrictions, or direct stock", async () => {
    await scan();
    expect((await read({ asin: other.sku })).observed.state).toBe("unknown");
    expect((await read({ title: "wrong" })).observed.state).toBe("unknown");
    expect((await read({ buybox: { inStock: true, availabilityMessage: "Available by invitation." } })).observed.state).toBe("invitation");
    for (const availabilityType of ["PRE_ORDER", "BACK_ORDER"]) {
      expect((await read({ buybox: { inStock: true, condition: "NEW", availabilityType } })).observed.state).not.toBe("available");
    }
    expect((await read({ seller: { name: "Amazon.com" } })).observed.state).toBe("unverified");
    expect(http).toHaveBeenCalledTimes(1);
  });
  it("does not apply a reseller's AVAILABLE_DATE to Amazon's own independent offer", async () => {
    await scan();
    const buybox = { inStock: true, condition: "NEW", availabilityType: "AVAILABLE_DATE" };
    http.mockResolvedValueOnce(fresh("separate")).mockResolvedValueOnce(check("separate"));
    expect((await read({ buybox })).observed).toEqual({ state: "available", price: 4437 });
    expect((await read({ buybox, seller: { name: "Amazon.com" } })).observed.state).toBe("unverified");
    expect(http).toHaveBeenCalledTimes(3);
  });
  it("checks the featured Amazon offer itself even between scans and vetoes an unbuyable IN_STOCK", async () => {
    const patch = { seller: { name: "Amazon.com" }, buybox: { inStock: true, condition: "NEW", availabilityType: "IN_STOCK",
      availabilityMessage: "Available to ship in 1-2 days", offerListingId: "exact-offer" } };
    http.mockResolvedValueOnce(check("exact-offer", false));
    expect((await read(patch)).observed.state).toBe("unverified");
    expect(archive.mock.calls[0][0].items[0].state).toBe("not_buyable");
    vi.advanceTimersByTime(5000);
    http.mockResolvedValueOnce(check("exact-offer", true));
    const result = await read(patch);
    expect(result.observed).toEqual({ state: "available", price: 9999 });
    expect(result.featured).toBeUndefined();
    expect(http).toHaveBeenCalledTimes(2);
    expect(http.mock.calls.every(([url]) => url.endsWith("/offers/check"))).toBe(true);
  });
  it("limits extra costs when supplier coverage is incomplete, then rechecks on discovery", async () => {
    await scan();
    vi.advanceTimersByTime(91_000);
    expect((await read()).observed.state).toBe("unverified");
    expect(http).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 2; i++) {
      http.mockResolvedValueOnce(missing());
      await sellers.scan([l]);
      expect((await read()).observed.state).toBe(i ? "marketplace" : "unverified");
    }
  });
  it("keeps a rate limit private, honors Retry-After and never falls back to stale results", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await scan();
    http.mockResolvedValueOnce(new Response("", { status: 429, headers: { "Retry-After": "60" } }));
    expect((await read()).observed.state).toBe("unverified");
    vi.advanceTimersByTime(35_000);
    expect((await read()).observed.state).toBe("unverified");
    expect(http).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(26_000);
    http.mockRejectedValueOnce(new Error("supplier"));
    expect((await read()).observed.state).toBe("unverified");
    expect(http).toHaveBeenCalledTimes(3);
  });
});
