import { describe, expect, it } from "vitest";
import { byKey as gpuOffers } from "@/lib/gpu/listings";
import { carried as gpuCarried, publicReading as gpuPublic } from "@/lib/gpu/store";
import type { Reading as GpuReading } from "@/lib/gpu/signals";
import { byKey as psOffers } from "@/lib/ps5/catalog";
import { carried as psCarried, publicReading as psPublic } from "@/lib/ps5/store";
import type { Reading as PsReading } from "@/lib/ps5/signals";
import { listings } from "@/lib/pokemon/catalog";
import { boardRows } from "@/lib/pokemon/liveBoard";
import { lastStates } from "@/lib/pokemon/publicRead";
import type { PublicStock, State, Stock } from "@/lib/pokemon/signals";
import { publicListing } from "@/app/pokemon/[[...parts]]/publicListing";

// A check that gives no answer must never surface as a fault on a public page: a listing keeps its last
// confirmed state without a check time, stock is never carried over, and no check time is invented.
const now = Date.UTC(2026, 11, 30, 22);
const day = 86400_000;

describe("graphics card and PS5 pages during a gap in checks", () => {
  const gpuKey = [...gpuOffers.keys()][0];
  const psKey = [...psOffers.keys()][0];
  const gpu = (state: GpuReading["state"], age: number, price: number | null = 199900): GpuReading => ({
    key: gpuKey,
    route: "shipping",
    store: "",
    state,
    price,
    seller: "Retailer",
    observed: now - age,
  });
  const ps = (state: PsReading["state"], age: number, price: number | null = 49999): PsReading => ({
    key: psKey,
    route: "shipping",
    store: "",
    state,
    price,
    seller: "Retailer",
    observed: now - age,
  });

  it("keeps a current reading as it is", () => {
    expect(gpuPublic(gpu("sold-out", 30_000), true, now)).toEqual(gpu("sold-out", 30_000));
    expect(psPublic(ps("sold-out", 30_000), true, now)).toEqual(ps("sold-out", 30_000));
    expect(gpuPublic(gpu("available", 30_000), true, now)?.observed).toBe(now - 30_000);
  });

  it("carries the last confirmed state without a check time after a check gave no answer", () => {
    for (const shown of [
      gpuPublic(gpu("sold-out", 12 * 3600_000), false, now),
      gpuPublic(gpu("sold-out", 2 * day), true, now),
    ]) {
      expect(shown).toMatchObject({ state: "sold-out", observed: 0, price: 199900 });
      expect(gpuCarried(shown!)).toBe(true);
    }
    const console = psPublic(ps("sold-out", 12 * 3600_000), false, now);
    expect(console).toMatchObject({ state: "sold-out", observed: 0 });
    expect(psCarried(console!)).toBe(true);
    // A third-party price is not a retailer's price: it is dropped with the check time.
    expect(gpuPublic(gpu("marketplace", day), false, now)).toMatchObject({
      state: "marketplace",
      price: null,
      observed: 0,
    });
    expect(psPublic(ps("marketplace", day), false, now)).toMatchObject({
      state: "marketplace",
      price: null,
      observed: 0,
    });
  });

  it("never carries stock, an open queue, an unread listing or a state older than a week", () => {
    for (const state of ["available", "low", "open"] as const) {
      expect(gpuPublic(gpu(state, 12 * 3600_000), false, now)).toBeUndefined();
      expect(psPublic(ps(state, 12 * 3600_000), false, now)).toBeUndefined();
    }
    expect(gpuPublic(gpu("unknown", 1000), false, now)).toBeUndefined();
    expect(psPublic(ps("unknown", 1000), false, now)).toBeUndefined();
    expect(gpuPublic(gpu("sold-out", 8 * day), false, now)).toBeUndefined();
    expect(psPublic(ps("sold-out", 8 * day), false, now)).toBeUndefined();
  });
});

describe("Pokemon pages during a gap in checks", () => {
  const listing = listings.find((l) => l.store === "target")!;
  const row = (state: State, age = 20_000): Stock => ({
    listing: listing.key,
    checked_at: new Date(now - age),
    state,
    candidate: state,
    streak: 2,
    price: state === "available" ? 4999 : null,
    last_restock: null,
  });
  const stock = (rows: Stock[], held?: "unavailable" | "no_offer" | "marketplace"): PublicStock => {
    const map: PublicStock = new Map(rows.map((r) => [r.listing, r]));
    if (held) map.held = new Map([[listing.key, held]]);
    return map;
  };

  it("shows the last confirmed state without a check time when the latest check gave no answer", () => {
    expect(publicListing(listing, stock([row("unknown")], "unavailable"), now)).toMatchObject({
      state: "unavailable",
      price: null,
      at: undefined,
    });
    expect(publicListing(listing, stock([], "marketplace"), now)).toMatchObject({
      state: "marketplace",
      at: undefined,
    });
    // An overdue row is no better than a row that gave no answer.
    expect(publicListing(listing, stock([row("unavailable", 10 * 60_000)], "unavailable"), now)).toMatchObject({
      state: "unavailable",
      at: undefined,
    });
  });

  it("prefers a current reading and shows nothing but Tracking without a held state", () => {
    const fresh = publicListing(listing, stock([row("available")], "unavailable"), now);
    expect(fresh).toMatchObject({ state: "available", price: 4999 });
    expect(fresh.at?.getTime()).toBe(now - 20_000);
    expect(publicListing(listing, stock([row("unknown")]), now).state).toBe("unknown");
    expect(publicListing(listing, stock([]), now)).toMatchObject({ state: "unknown", at: undefined });
  });

  it("holds only states that are not for sale, for one week", () => {
    const item = (state: string, age: number) => ({
      quotes: [],
      events: [],
      spots: [],
      confirmed: null,
      confirmedPrice: null,
      confirmedLow: null,
      activity: [
        { listing: "x", route: "shipping", first: 0, last: now - age, state, mentions: 1, positive: null, sellers: 1 },
      ],
    });
    const market = {
      checks: new Map(),
      items: new Map([
        ["a", item("unavailable", 3600_000)],
        ["b", item("marketplace", 6 * day)],
        ["c", item("no_offer", 60_000)],
        ["d", item("available", 60_000)],
        ["e", item("preorder", 60_000)],
        ["f", item("unavailable", 8 * day)],
        ["g", item("unverified", 60_000)],
        ["h", item("drawing", 60_000)],
      ]),
    };
    const held = lastStates({ market } as unknown as Parameters<typeof lastStates>[0], now);
    expect([...held]).toEqual([
      ["a", "unavailable"],
      ["b", "marketplace"],
      ["c", "no_offer"],
    ]);
  });

  it("lists a held row on the live board and never treats an undated row as stock", () => {
    const board = (state: State) => ({
      now,
      rows: [{ key: listing.key, state, price: state === "available" ? 4999 : null, at: null }],
    });
    const offer = (state: State) =>
      boardRows(board(state), "", now)
        .flatMap((p) => p.offers)
        .find((o) => o.key === listing.key)!;
    expect(offer("unavailable").state).toBe("unavailable");
    expect(offer("marketplace").state).toBe("marketplace");
    expect(offer("available")).toMatchObject({ state: "unknown", price: null });
    expect(offer("preorder").state).toBe("unknown");
  });
});

// The second pass, 30 December 2026: a check time is printed only next to a current reading, a warehouse
// follows the same rule, and the pages' own wording never says that a reading is missing or unverified.
describe("what is left of a reading that is no longer current", () => {
  const listing = listings.find((l) => l.store === "target")!;
  const row = (state: State, age: number): Stock => ({
    listing: listing.key,
    checked_at: new Date(now - age),
    state,
    candidate: state,
    streak: 2,
    price: state === "available" ? 4999 : null,
    last_restock: null,
  });
  const stock = (r: Stock): PublicStock => new Map([[r.listing, r]]);

  it("a listing that only reads Tracking carries no check time once the check is old", async () => {
    // It was in stock three hours ago and no check has answered since: not carried, and no time either.
    expect(publicListing(listing, stock(row("available", 3 * 3600_000)), now)).toMatchObject({
      state: "unknown",
      price: null,
      at: undefined,
    });
    expect(publicListing(listing, stock(row("preorder", 20 * 60_000)), now)).toMatchObject({ state: "unknown", at: undefined });
    // A current check with no usable state keeps its time: nothing is wrong with it.
    expect(publicListing(listing, stock(row("unknown", 20_000)), now).at?.getTime()).toBe(now - 20_000);
  });

  it("a warehouse keeps a confirmed 'out of stock' for a week, never stock, and never an old check time", async () => {
    const { publicWarehouseReading, shownWarehouseReading } = await import("@/lib/pokemon/costcoReadings");
    const min = 60_000;
    expect(shownWarehouseReading("NOSTOCK", now - 5 * min, now)).toEqual({ status: "NOSTOCK", checkedAt: new Date(now - 5 * min).toISOString() });
    expect(shownWarehouseReading("NOSTOCK", now - 3 * 3600_000, now)).toEqual({ status: "NOSTOCK", checkedAt: null });
    expect(shownWarehouseReading("INSTOCK", now - 3 * 3600_000, now)).toEqual({ status: "UNKNOWN", checkedAt: null });
    expect(shownWarehouseReading("LOWSTOCK", now - 45 * min, now)).toEqual({ status: "UNKNOWN", checkedAt: null });
    expect(shownWarehouseReading("NOSTOCK", now - 8 * day, now)).toEqual({ status: "UNKNOWN", checkedAt: null });
    expect(shownWarehouseReading(undefined, NaN, now)).toEqual({ status: "UNKNOWN", checkedAt: null });
    // What the worker publishes is not touched by this.
    expect(publicWarehouseReading("NOSTOCK", now - 3 * 3600_000, now)).toEqual({ status: "UNKNOWN", checkedAt: new Date(now - 3 * 3600_000).toISOString() });
  });

  it("the public pages' own wording says nothing about a reading that is missing or unverified", async () => {
    const { readFileSync, readdirSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const walk = (dir: string, out: string[] = []): string[] => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p, out);
        else if (/\.tsx?$/.test(name)) out.push(p);
      }
      return out;
    };
    const files = [
      ...walk("src/app/pokemon"),
      ...walk("src/components/pokemon"),
      ...walk("src/components/ps5"),
      ...walk("src/components/gpu"),
      ...["guides", "pages", "details", "costcoDirectory", "offer", "recordFacts", "liveBoard"].map((f) => "src/lib/pokemon/" + f + ".ts"),
      ...["report", "record", "buyer", "seo"].flatMap((f) => ["src/lib/ps5/" + f + ".ts", "src/lib/gpu/" + f + ".ts"]),
    ];
    const bad = /"[^"\n]*(?:\bunconfirmed\b|Offer unverified|Checkout (?:was )?unverified|stock is unverified|could not read|couldn’t (?:confirm|verify)|can’t verify|cannot confirm [^"]*right now|not returned|history unavailable|Sellout unknown|Availability is unknown|with a current reading|"current reading"|No reading on record|Unverified or overdue|stale readings|until a new check succeeds|are not checked)[^"\n]*"|>[^<{]*(?:\bunconfirmed\b|Checkout unverified|Availability is unknown|Current readings|are not checked)[^<{]*</i;
    const hits = files.flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l) && bad.test(l))
        .map((l) => f + ": " + l.trim().slice(0, 110)),
    );
    expect(hits).toEqual([]);
  });

  it("the home board keeps no stale stock and no endless 'Checking stock' after a failed refresh", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/pokemon/PokemonLive.tsx", "utf8");
    expect(src).not.toContain("setLoaded(null)");
    expect(src).toContain("isHeld(r.state) ? [{ ...r, price: null, at: null }] : []");
    expect(src).toContain("!loaded && !failed ? <span>Checking stock");
    // The carried rows of such a board read as before, the rest as Tracking.
    const held = boardRows({ now, rows: [{ key: listing.key, state: "unavailable", price: null, at: null }] }, "", now + 3600_000);
    expect(held.find((r) => r.product.id === listing.product.id)!.offers.find((o) => o.key === listing.key)!.state).toBe("unavailable");
  });
});
