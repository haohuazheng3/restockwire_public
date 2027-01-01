import { describe, expect, it } from "vitest";
import { item, targetKey, type Model, type Offer, type Route } from "../src/lib/ps5/catalog";
import { corePages, pageFor } from "../src/lib/ps5/pages";
import { placeByKey } from "../src/lib/ps5/places";
import { scopedPath, storePath } from "../src/lib/ps5/directory";
import { report } from "../src/lib/ps5/report";
import { allQuestions, recordFacts, recordQuestions, recordSubject } from "../src/lib/ps5/record";
import { schema } from "../src/lib/ps5/seo";
import { reading, type Reading } from "../src/lib/ps5/signals";
import type { Snapshot } from "../src/lib/ps5/snapshot";

// 4:00 AM Eastern on Dec 28, 2026.
const at = Date.parse("2026-12-28T09:00:00Z");
const hour = 3600_000;
const disc: Model = "disc";
const target = item("target", disc),
  amazon = item("amazon", disc),
  walmart = item("walmart", disc),
  gamestop = item("gamestop", disc),
  costco = item("costco", disc);
const store = placeByKey.get("target-3289")!,
  warehouse = placeByKey.get("costco-1718")!;

// One shipping window per entry: seen in stock, then sold out 45 seconds later.
const windows = (o: Offer, n: number, price: number) =>
  Array.from({ length: n }, (_, i) => {
    const t = at - 40 * hour + i * 600_000;
    return [
      reading(o, "shipping", t, "available", price, "Target"),
      reading(o, "shipping", t + 45_000, "sold-out", price),
    ];
  }).flat();

function sample(extra: Reading[] = []): Snapshot {
  const current = new Map<string, Reading>();
  const now = (o: Offer, route: Route, r: Reading, place = "") => current.set(targetKey(o, route, place), r);
  const open = reading(target, "shipping", at - 60_000, "available", 64999, "Target");
  const ask = reading(walmart, "shipping", at - 30_000, "marketplace", 104499, "Example merchant");
  const listed = reading(amazon, "shipping", at - 20_000, "sold-out", 64900, "Amazon");
  const shelf = reading(gamestop, "shipping", at - 20_000, "sold-out", 64999, "GameStop");
  const pickup = reading(target, "pickup", at - 300_000, "available", 64999, "Target", store.id);
  const pallet = reading(costco, "in-store", at - 900_000, "available", null, "Costco", warehouse.id);
  now(target, "shipping", open);
  now(walmart, "shipping", ask);
  now(amazon, "shipping", listed);
  now(gamestop, "shipping", shelf);
  now(target, "pickup", pickup, store.id);
  now(costco, "in-store", pallet, warehouse.id);
  const past = [
    open,
    ask,
    listed,
    shelf,
    reading(walmart, "shipping", at - 20 * hour, "marketplace", 114999, "Example merchant"),
    // A price change inside one window is not a second window.
    reading(target, "shipping", at - 30 * hour + 40_000, "sold-out", 64999),
    reading(target, "shipping", at - 30 * hour + 20_000, "available", 66999, "Target"),
    reading(target, "shipping", at - 30 * hour, "available", 64999, "Target"),
    reading(target, "shipping", at - 47 * hour, "sold-out", 64999),
    ...extra,
  ].sort((a, b) => b.observed - a.observed);
  return { at, current, past, localFinds: [pickup, pallet] };
}
const facts = (path: string, data = sample()) => recordFacts(report(pageFor(path)!, data));
const asked = (path: string, data = sample()) => recordQuestions(report(pageFor(path)!, data));
const empty: Snapshot = { at: 0, current: new Map(), past: [], localFinds: [] };
const model = "/ps5/us/consoles/ps5-slim-disc";

describe("PS5 record sentences come from the public readings in scope", () => {
  it("states current shipping stock, windows, prices and local reports on a console page", () => {
    const lines = facts(model);
    const text = lines.join("\n");
    expect(lines[0]).toMatch(
      /^At the last check, Dec 28, 2026, 3:59 AM ET, 1 tracked shipping listing for PS5 Slim Disc 1 TB was in stock: Target \(\$649\.99\)\./,
    );
    expect(lines[0]).toContain("Walmart had only a third-party offer.");
    expect(lines[0]).toMatch(/GameStop and Amazon were sold out|Amazon and GameStop were sold out/);
    expect(text).toContain(
      "RestockWire has recorded 2 shipping availability windows for PS5 Slim Disc 1 TB. All were at the US list price.",
    );
    expect(text).toContain(
      "The latest shipping window for PS5 Slim Disc 1 TB opened Dec 28, 2026, 3:59 AM ET at Target, priced at $649.99.",
    );
    expect(text).toContain(
      "The lowest first-party listing on record for PS5 Slim Disc 1 TB is $649.00, $0.99 below the $649.99 US list price, seen at Amazon on Dec 28, 2026 while sold out.",
    );
    expect(text).toContain("Third-party offers on record for PS5 Slim Disc 1 TB at Walmart run $1,044.99–$1,149.99");
    expect(text).toContain("The lowest is $395.00 (61%) above the $649.99 US list price.");
    expect(text).toContain("1 of 1 Target store showed PS5 Slim Disc 1 TB pickup available");
    expect(text).toContain("pickup availability at 1 Target store and bundle stock at 1 Costco warehouse.");
    expect(text).toContain("Target TCIN " + target.sku);
    expect(text).toContain("Costco item number " + costco.sku + " (bundle)");
    expect(text).not.toMatch(/closed within 2 minutes/);
    expect(recordSubject(report(pageFor(model)!, sample()))).toBe("PS5 Slim Disc 1 TB");
  });

  it("keeps a retailer page to that retailer and words a single listing as one status", () => {
    const shop = facts(model + "/walmart");
    expect(shop[0]).toBe(
      "At the last check, Dec 28, 2026, 3:59 AM ET, the PS5 Slim Disc 1 TB was offered only by a third-party seller at Walmart, at $1,044.99.",
    );
    expect(shop.join(" ")).toContain("recorded no shipping availability for PS5 Slim Disc 1 TB at Walmart.");
    expect(shop.join(" ")).not.toMatch(/Target|Amazon|GameStop|Costco/);
    const own = facts("/ps5/us/retailers/target");
    expect(own.join(" ")).not.toMatch(/Walmart|Amazon|GameStop|third-party/);
    expect(asked("/ps5/us/retailers/target").map(([q]) => q)).toEqual([
      "When did Target last have a PS5 in stock for shipping?",
      "How many Target stores have reported a PS5 available for pickup?",
    ]);
    expect(asked("/ps5/us/retailers/costco").map(([q]) => q)).toEqual([
      "How many Costco warehouses have reported a PS5 bundle in stock?",
    ]);
  });

  it("gives a share of short windows only with 30 completed windows in scope", () => {
    const digital = item("target", "digital");
    const path = "/ps5/us/consoles/ps5-slim-digital/target";
    const short = facts(path, sample(windows(digital, 29, 59999))).join(" ");
    expect(short).toContain("recorded 29 shipping availability windows");
    expect(short).not.toMatch(/closed within 2 minutes/);
    const long = facts(path, sample(windows(digital, 30, 59999))).join(" ");
    expect(long).toContain(
      "30 of 30 recorded shipping windows for PS5 Slim Digital 825 GB at Target closed within 2 minutes of first being seen.",
    );
    // Listed above the list price: no claim about the list price.
    expect(facts(path, sample(windows(digital, 3, 61999))).join(" ")).not.toContain("at the US list price.");
  });

  it("leaves store, city, guide and plan pages alone and says nothing without readings", () => {
    const local = scopedPath(storePath(warehouse), disc);
    for (const path of [local, storePath(warehouse), "/ps5/help/stock-checks", "/ps5/pricing", "/ps5/us/compare"]) {
      expect(facts(path), path).toEqual([]);
      expect(asked(path), path).toEqual([]);
    }
    for (const p of corePages) {
      const r = report(p, empty);
      expect(recordFacts(r).length, p.path).toBeLessThan(2);
      expect(recordQuestions(r), p.path).toEqual([]);
    }
  });

  it("answers every added question with sentences from the list, in two sentences or fewer", () => {
    const data = sample(windows(item("target", "digital"), 31, 59999));
    let blocks = 0;
    for (const p of corePages) {
      const r = report(p, data);
      const lines = recordFacts(r);
      if (lines.length >= 2) blocks++;
      for (const line of lines) {
        expect(line, p.path).not.toMatch(/undefined|NaN|null|\[object|fastest|!|  /);
        expect(line.endsWith("."), p.path + ": " + line).toBe(true);
      }
      expect(new Set(lines).size, p.path).toBe(lines.length);
      for (const [q, a] of recordQuestions(r)) {
        expect(q.endsWith("?"), q).toBe(true);
        const used = lines.filter((line) => a.includes(line));
        expect(used.join(" "), p.path + ": " + q).toBe(a);
        expect(used.length, p.path + ": " + q).toBeLessThanOrEqual(2);
      }
      const all = allQuestions(r);
      expect(new Set(all.map(([q]) => q)).size, p.path).toBe(all.length);
      const faq = (
        schema(r)["@graph"] as {
          "@type": string;
          mainEntity?: { name: string }[];
        }[]
      ).find((g) => g["@type"] === "FAQPage");
      expect(
        faq?.mainEntity?.map((q) => q.name),
        p.path,
      ).toEqual(all.map(([q]) => q));
    }
    expect(blocks).toBeGreaterThan(40);
  });
});
