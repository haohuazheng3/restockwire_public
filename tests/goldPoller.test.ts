// Which gold listing is asked about next, and which item numbers one price request carries. Pure: no Costco request.
import { describe, expect, it } from "vitest";
import { dormantEvery, hotFor, isHot, movedFor, pick, priceBatch, priceBatchSize, priceEvery, priceFresh, spacing, track, type Track } from "../poller/gold";
import type { Group } from "../src/lib/gold/catalog";
import { listings } from "../src/lib/gold/listings";
import { reading } from "../src/lib/gold/signals";

const T = Date.UTC(2027, 0, 10, 15);
const fresh = () => new Map<string, Track>(listings.map((l) => [l.key, track()]));
const seeds = listings.filter((l) => l.seed),
  resting = listings.filter((l) => !l.seed);

describe("the gold rotation", () => {
  it("keeps the agreed cadence in code", () => {
    expect(spacing).toBe(3000);
    expect(dormantEvery).toBe(30 * 60_000);
    expect(priceEvery).toBe(5 * 60_000);
    expect(hotFor).toBe(45 * 86400_000);
    expect(movedFor).toBe(14 * 86400_000);
    expect(priceBatchSize).toBe(50);
    expect(priceFresh).toBeGreaterThan(priceEvery * 2);
    expect(seeds).toHaveLength(26);
  });
  it("rotates a listing continuously while Costco sells it, sold it in the last 45 days, reprices it, or a member picked its group", () => {
    const l = resting[0],
      t = track();
    expect(isHot(l, t, T)).toBe(false);
    expect(isHot(seeds[0], track(), T)).toBe(true);
    expect(isHot(l, { ...t, last: reading(l, T, "available", 1) }, T)).toBe(true);
    expect(isHot(l, { ...t, seen: T - 44 * 86400_000 }, T)).toBe(true);
    expect(isHot(l, { ...t, seen: T - 46 * 86400_000 }, T)).toBe(false);
    expect(isHot(l, { ...t, moved: T - 13 * 86400_000 }, T)).toBe(true);
    expect(isHot(l, { ...t, moved: T - 15 * 86400_000 }, T)).toBe(false);
    expect(isHot(l, t, T, new Set<Group>([l.group]))).toBe(true);
    const other = (["oz-bars", "small-bars", "large-bars", "coins"] as const).find((g) => g !== l.group)!;
    expect(isHot(l, t, T, new Set<Group>([other]))).toBe(false);
  });
  it("asks about the one waiting longest, and reaches every resting listing once in thirty minutes", () => {
    const tracks = fresh();
    let now = T;
    const asked = new Map<string, number[]>();
    const slots = (60 * 60_000) / spacing;
    for (let slot = 0; slot < slots; slot++, now += spacing) {
      const l = pick(listings, tracks, now, slot)!;
      tracks.get(l.key)!.asked = now;
      asked.set(l.key, [...(asked.get(l.key) ?? []), now]);
    }
    const gaps = (keys: string[]) =>
      keys.flatMap((k) => {
        const times = asked.get(k) ?? [];
        return times.slice(1).map((t, i) => t - times[i]);
      });
    // Every listing was asked about, none twice in a row while another waited.
    expect(asked.size).toBe(listings.length);
    // The 26 listings in the rotation come round in well under two minutes.
    const hot = gaps(seeds.map((l) => l.key));
    expect(Math.max(...hot)).toBeLessThanOrEqual(120_000);
    expect(Math.min(...hot)).toBeGreaterThanOrEqual(seeds.length * spacing);
    // A resting listing: twice in the hour, never sooner than thirty minutes apart.
    for (const l of resting) expect(asked.get(l.key)!.length, l.sku).toBe(2);
    expect(Math.min(...gaps(resting.map((l) => l.key)))).toBeGreaterThanOrEqual(dormantEvery);
    expect(Math.max(...gaps(resting.map((l) => l.key)))).toBeLessThanOrEqual(dormantEvery + 5 * 60_000);
  });
  it("puts a picked group into the rotation and still reaches the rest", () => {
    const tracks = fresh(),
      picked = new Set<Group>(["coins"]);
    let now = T;
    const count = new Map<string, number>();
    for (let slot = 0; slot < 1200; slot++, now += spacing) {
      const l = pick(listings, tracks, now, slot, picked)!;
      tracks.get(l.key)!.asked = now;
      count.set(l.key, (count.get(l.key) ?? 0) + 1);
    }
    const coin = listings.find((l) => l.group === "coins" && !l.seed);
    const rest = listings.find((l) => l.group !== "coins" && !l.seed)!;
    if (coin) expect(count.get(coin.key)!).toBeGreaterThan(10);
    expect(count.get(rest.key)).toBe(2);
    expect(count.size).toBe(listings.length);
  });
  it("prices the rotating listings every round and the resting ones in turn", () => {
    const tracks = fresh();
    const a = priceBatch(listings, tracks, T, 0),
      b = priceBatch(listings, tracks, T, 1),
      c = priceBatch(listings, tracks, T, 2);
    for (const batch of [a, b, c]) {
      expect(batch).toHaveLength(priceBatchSize);
      expect(new Set(batch.map((l) => l.sku)).size).toBe(priceBatchSize);
      for (const l of seeds) expect(batch).toContain(l);
    }
    const covered = new Set([...a, ...b, ...c].map((l) => l.sku));
    expect(covered.size).toBe(listings.length);
    // With every group picked all 97 are in the rotation: two requests carry them all.
    const all = new Set<Group>(["oz-bars", "small-bars", "large-bars", "coins"]);
    const two = new Set([...priceBatch(listings, tracks, T, 0, all), ...priceBatch(listings, tracks, T, 1, all)].map((l) => l.sku));
    expect(two.size).toBe(listings.length);
  });
});
