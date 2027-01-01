import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { amazonConfirmMs, amazonDiscoveryMs, amazonMainMs, dueListings, normalMs, vendorStores, watchedMs } from "../src/lib/pokemon/cadence";
import { AmazonFollowups, worthChecking } from "../poller/amazonFollowups";
import { sharedLimit, unwatchedPriceRule } from "../src/lib/pokemon/priceLimits";
import { listings } from "../src/lib/pokemon/catalog";

it("adapts variable retailer check intervals to subscriptions and cancellations", () => {
  expect([normalMs, watchedMs]).toEqual([30_000, 5_000]);
  for (const [store, interval] of Object.entries({
    target: 5000, walmart: 15000,
  })) {
    const [tracked, ordinary] = listings.filter((l) => l.store === store);
    const all = [tracked, ordinary];
    const paid = new Set([tracked.key]);
    const last = new Map(all.map(l => [l.key, 0]));
    const due = (ms: number) => dueListings(all, paid, last, new Set(), ms);
    for (let t = interval; t < normalMs; t += interval) {
      expect(due(t - 1)).toEqual([]);
      expect(due(t)).toEqual([tracked]);
      last.set(tracked.key, t);
    }
    expect(due(normalMs - 1)).toEqual([]);
    expect(due(normalMs)).toEqual(all);
    for (const l of all) last.set(l.key, normalMs);
    paid.clear();
    expect(due(59_999)).toEqual([]);
    expect(due(60_000)).toEqual(all);
    paid.add(ordinary.key);
    expect(due(30_000 + interval)).toEqual([ordinary]);
  }
});

const amazon = listings.filter(l => l.store === "amazon");
const item = amazon.find(l => sharedLimit(l.product.id, unwatchedPriceRule))!;
const quote = { listing: item, price: sharedLimit(item.product.id, unwatchedPriceRule)! };

it("keeps all 35 Amazon main checks on the same minute regardless of membership", () => {
  expect([amazonMainMs, amazonDiscoveryMs, amazonConfirmMs]).toEqual([60_000, 120_000, 5_000]);
  expect(amazon).toHaveLength(35);
  const last = new Map(amazon.map(l => [l.key, 0]));
  const paid = new Set([item.key]);
  const due = (ms: number) => dueListings(amazon, paid, last, new Set(), ms);
  expect(due(59_999)).toEqual([]);
  expect(new Set(due(60_000))).toEqual(new Set(amazon));
  paid.clear();
  expect(due(59_999)).toEqual([]);
  expect(due(60_000)).toEqual(amazon);
});

it("uses the actual shipping cap, with MSRP +10% only for unwatched Amazon listings", () => {
  const above = { ...quote, price: quote.price + 1 };
  expect(worthChecking(quote, new Map())).toBe(true);
  expect(worthChecking(above, new Map())).toBe(false);
  expect(worthChecking(above, new Map([[item.key, above.price]]))).toBe(true);
  expect(worthChecking(above, new Map([[item.key, Infinity]]))).toBe(true);
  expect(worthChecking(quote, new Map([[item.key, quote.price - 1]]))).toBe(false);
  expect(worthChecking({ ...quote, price: 0 }, new Map())).toBe(false);
  expect(worthChecking({ ...quote, listing: listings.find(l => l.store !== "amazon")! }, new Map())).toBe(false);
});

it("coalesces discovery and primary quotes, waits for capacity, and never loops a confirmation", () => {
  const queue = new AmazonFollowups();
  const caps = new Map<string, number>();
  const busy = new Set<string>();
  const last = new Map([[item.key, 0]]);
  const due = (ms: number) => queue.due(ms, caps, busy, last).get(item.key)?.job;
  queue.schedule("regular", [quote, quote], [], caps, 1000);
  expect(due(5999)).toBeUndefined();
  expect(due(6000)).toBe("lead");
  queue.started(item.key);
  queue.schedule("lead", [quote], [quote], caps, 8000);
  queue.schedule("regular", [quote], [], caps, 8500);
  expect(due(12_999)).toBeUndefined();
  busy.add(item.key);
  expect(due(13_000)).toBeUndefined();
  busy.clear();
  expect(due(13_250)).toBe("confirm");
  expect(due(13_500)).toBe("confirm");
  queue.started(item.key);
  queue.schedule("confirm", [quote], [quote], caps, 15_000);
  expect(due(20_000)).toBeUndefined();
  queue.schedule("lead", [quote], [], caps, 20_000);
  expect(due(25_000)).toBeUndefined();
  expect(dueListings([item], new Set(), last, busy, 60_000)).toEqual([item]);
});

it("cancels stale, newly over-limit and superseded Amazon jobs", () => {
  const queue = new AmazonFollowups();
  const caps = new Map([[item.key, quote.price]]);
  const last = new Map([[item.key, 0]]);
  const due = (ms: number) => queue.due(ms, caps, new Set(), last).size;
  queue.schedule("regular", [], [quote], caps, 0);
  expect(due(4999)).toBe(0);
  expect(due(5000)).toBe(1);
  caps.set(item.key, quote.price - 1);
  expect(due(5250)).toBe(0);
  caps.clear();
  expect(due(5500)).toBe(0);
  queue.schedule("regular", [], [quote], caps, 6000);
  expect(due(36_000)).toBe(0);
  queue.schedule("regular", [], [quote], caps, 55_000);
  expect(due(60_000)).toBe(0);
});

it("sends only Amazon and Target listings to the vendor, never Walmart or Costco", () => {
  expect([...vendorStores].sort()).toEqual(["amazon", "target"]);
  const sent = listings.filter((l) => vendorStores.has(l.store));
  expect(sent.length).toBe(listings.filter((l) => l.store === "amazon" || l.store === "target").length);
  expect(sent.some((l) => l.store === "walmart" || l.store === "costco")).toBe(false);
  // The worker takes its schedule from this list and keeps the Walmart calendar loops.
  const worker = readFileSync(join(process.cwd(), "poller", "pokemon.ts"), "utf8");
  expect(worker).toContain("listings.filter((l) => vendorStores.has(l.store))");
  expect(worker).not.toMatch(/new Set<Retailer>\(\[/);
  expect(worker).toContain('walmartCalendar("drawing")');
  expect(worker).toContain('walmartCalendar("queue")');
});

it("checks each Walmart SKU once at 15s watched or 30s regular, including watch changes", () => {
  const all = listings.filter((l) => l.store === "walmart");
  const [a, b] = all;
  const last = new Map<string, number>();
  const paid = new Set([a.key]);
  const busy = new Set<string>();
  const due = (now: number) => dueListings(all, paid, last, busy, now);
  expect(due(0)).toEqual([a, ...all.slice(1)]);
  for (const l of all) last.set(l.key, 0);
  expect(due(14_999)).toEqual([]);
  expect(due(15_000)).toEqual([a]);
  last.set(a.key, 15_000);
  expect(due(29_999)).toEqual([]);
  expect(due(30_000)).toEqual(all);
  paid.delete(a.key);
  paid.add(b.key);
  busy.add(b.key);
  expect(due(30_000)).toEqual(all.slice(2));
  busy.clear();
  expect(due(30_000)).toEqual(all.slice(1));
  for (const l of all.slice(1)) last.set(l.key, 30_000);
  expect(due(44_999)).toEqual([]);
  expect(due(45_000)).toEqual([b, a]);
});

it("uses due time before paid priority when retailer requests compete for limited slots", () => {
  const [fast, regular] = listings.filter((l) => l.store === "target");
  const all = [regular, fast];
  const paid = new Set([fast.key]);
  const last = new Map([[regular.key, 0], [fast.key, 25_000]]);
  expect(dueListings(all, paid, last, new Set(), 30_000)).toEqual([fast, regular]);
  last.set(fast.key, 25_001);
  expect(dueListings(all, paid, last, new Set(), 30_001)).toEqual([regular, fast]);
  expect(dueListings(all, paid, last, new Set([regular.key]), 30_001)).toEqual([fast]);
});

it("keeps passive usage logs in regular mode even with legacy test flags and a positive balance", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pokemon-metrics-"));
  try {
    vi.stubEnv("POKEMON_METRICS_DIR", dir);
    vi.stubEnv("POKEMON_TEST_UNTIL", "2099-12-31T23:59:59Z");
    vi.stubEnv("POKEMON_ALL_UNTIL", "2099-12-31T23:59:59Z");
    const { metric, accountBalance } = await import("../poller/pokemonMetrics");
    const now = Date.now();
    accountBalance("0.9");
    metric([listings[0]], now, 25, 0.001, [{ state: "unavailable", price: null }], true);
    const path = join(dir, "reads-" + new Date(now).toISOString().slice(0, 10) + ".jsonl");
    const row = JSON.parse(readFileSync(path, "utf8"));
    expect(row).toHaveLength(10);
    expect(row.slice(7, 9)).toEqual(["regular", 0.9]);
  } finally {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
});

it("wakes push and email on commit and leaves the next wait ready", async () => {
  const { deliveryWake } = await import("../poller/pokemonWake");
  const pulse = deliveryWake();
  const beforePush = pulse.signal(), beforeEmail = pulse.signal();
  pulse.notify();
  expect(beforePush.aborted && beforeEmail.aborted).toBe(true);
  expect(pulse.signal().aborted).toBe(false);
});
