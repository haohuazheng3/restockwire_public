import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  cadence,
  fastChecks,
  fastChecksTag,
  fastSeconds,
  foundersCadence,
  models,
  sellers,
  shelfLife,
} from "@/lib/gpu/catalog";
import { offers, read } from "@/lib/gpu/listings";
import { defaults } from "@/lib/gpu/rules";
import { reading } from "@/lib/gpu/signals";
import { identityOf } from "@/lib/gpu/store";
import { allJobs, confirmedReadings, interested, jobs, needsConfirmation, updateClock } from "../poller/gpu";
import { blocked, decodeRows, direct, payload } from "../poller/gpuSource";

describe("graphics card request plan", () => {
  it("asks for every listing exactly once, grouped by retailer and card", () => {
    const asked = allJobs.flatMap((g) => g.goods.map((o) => o.key));
    expect(asked.sort()).toEqual(
      offers
        .filter(read)
        .map((o) => o.key)
        .sort(),
    );
    // Amazon: the 17 listings that carried 212 of its 224 restock reports. Every other retailer in full.
    const amazon = asked.filter((k) => k.startsWith("amazon:"));
    expect(amazon).toHaveLength(17);
    expect(new Set(jobs("amazon").flatMap((g) => g.goods.map((o) => o.model)))).toEqual(new Set(models));
    expect(asked.length).toBe(offers.length - (offers.filter((o) => o.shop === "amazon").length - 17));
    expect(offers.filter((o) => o.shop === "amazon")).toHaveLength(96);
    expect(jobs("asus-store")).toHaveLength(1);
    expect(jobs("zotac-store")).toHaveLength(1);
    expect(jobs("newegg").map((g) => g.key)).toEqual(models.map((m) => "newegg-" + m));
    const bb = jobs("best-buy");
    expect(bb.map((g) => g.key)).toEqual([...models.map((m) => "best-buy-" + m), "best-buy-founders"]);
    expect(bb[3].goods.every((o) => o.founders)).toBe(true);
    expect(bb.slice(0, 3).some((g) => g.goods.some((o) => o.founders))).toBe(false);
    for (const g of allJobs) expect(g.goods.length, g.key).toBeLessThanOrEqual(1000);
  });

  it("sends the provider the retailer's own ids and reads the two stores itself", () => {
    expect(sellers.filter(direct)).toEqual(["asus-store", "zotac-store"]);
    const [bb] = jobs("best-buy");
    expect(payload(bb)).toEqual({
      platform: "bestbuy",
      marketplace: "us",
      ids: bb.goods.map((o) => o.sku),
      tier: "full",
      include: ["sellerName"],
    });
    const [ne] = jobs("newegg");
    expect(payload(ne)).toEqual({ platform: "newegg", marketplace: "us", ids: ne.goods.map((o) => o.sku) });
    expect(payload(jobs("amazon")[0]).tier).toBe("lite");
    expect(payload(jobs("walmart")[0]).platform).toBe("walmart");
    // No answer: every listing reads unknown, the queue route included.
    const empty = decodeRows(bb, [], 0, 1);
    expect(empty).toHaveLength(bb.goods.length * 2);
    expect(empty.every((r) => r.state === "unknown")).toBe(true);
  });

  it("stops on a refusal or a challenge page and never on an ordinary page", () => {
    for (const code of [401, 403, 429]) expect(blocked(code, "")).toBe(true);
    expect(blocked(200, "<html><title>Just a moment...</title></html>")).toBe(true);
    expect(blocked(200, "<html><title>Access Denied</title></html>")).toBe(true);
    expect(blocked(200, '<html><title>Graphics Cards</title><div class="g-recaptcha"></div></html>')).toBe(true);
    expect(blocked(200, "<html><title>GeForce RTX 50 Series</title><li class='product-item'></li></html>")).toBe(false);
    expect(blocked(200, '{"data":{"products":{"items":[]}}}')).toBe(false);
    expect(blocked(500, "")).toBe(false);
  });
});

describe("graphics card alert eligibility", () => {
  const o = offers.find((x) => x.shop === "newegg" && x.model === "5080")!;
  const at = (observed: number, state = "available" as const, price = 189999) =>
    reading(o, "shipping", observed, state, price, "Newegg");
  it("needs two readings that agree, a second or more apart, before a restock counts", () => {
    const first = at(100000);
    expect(needsConfirmation(undefined, first)).toBe(true);
    expect(needsConfirmation(at(98000), first)).toBe(false);
    expect(needsConfirmation(at(98000, "available", 199999), first)).toBe(true);
    expect(needsConfirmation(undefined, at(100000, "sold-out" as never))).toBe(false);
    const seen = new Map<string, ReturnType<typeof at>>();
    const twice = confirmedReadings([first], seen, [at(101600)], true);
    expect(twice[0]).toMatchObject({ confirmed: true, publish: true });
    expect(twice[0].reading.observed).toBe(101600);
    for (const second of [[], [at(100400)], [at(130000)], [at(101600, "available", 179999)]]) {
      const out = confirmedReadings([first], seen, second, true)[0];
      expect(out.confirmed).toBe(false);
      expect(out.reading).toMatchObject({ state: "unknown", price: null, seller: null });
    }
    // A listing that was already in stock at this price is not a new restock.
    seen.set(identityOf(first), at(99000));
    expect(confirmedReadings([first], seen, [], false)[0]).toMatchObject({ confirmed: false, reading: first });
  });

  it("speeds up only the listings of a card a member picked", () => {
    const member = [{ rules: defaults(["5080"]), usd: 5 as const }];
    expect(interested(member, o)).toBe(true);
    expect(
      interested(
        member,
        offers.find((x) => x.model === "5090")!,
      ),
    ).toBe(false);
    expect(interested([], o)).toBe(false);
    const c = { normal: 0, fast: 0, next: 0, errors: 0, regular: 120000, paid: 30000 };
    updateClock(c, 1000, true, true, {
      readings: [],
      ok: true,
      blocked: false,
      status: 200,
      delay: 0,
      credits: 0,
      lag: 0,
    });
    expect(c).toMatchObject({ normal: 120000, fast: 30000, next: 2000, errors: 0 });
    updateClock(c, 30000, false, true, {
      readings: [],
      ok: false,
      blocked: false,
      status: 503,
      delay: 0,
      credits: 0,
      lag: 0,
    });
    expect(c.errors).toBe(1);
    expect(c.next).toBe(60000);
    expect(c.normal).toBe(120000);
  });
});

describe("graphics card speed statement", () => {
  it("derives the one public statement from the quickest lane and keeps every reading alive between checks", () => {
    expect(foundersCadence.paid).toBe(5);
    expect(fastSeconds).toBe(5);
    expect(fastChecksTag).toBe("Checks as fast as 5s");
    expect(fastChecks).toBe("as fast as every 5 seconds");
    for (const shop of sellers) {
      expect(cadence[shop].paid).toBeLessThanOrEqual(cadence[shop].regular);
      expect(shelfLife(shop)).toBeGreaterThanOrEqual(cadence[shop].regular * 2500);
    }
  });

  it("runs unless switched off and needs no setting on the host", () => {
    const entry = readFileSync("poller/pokemon.ts", "utf8");
    expect(entry).toContain('const gpuEnabled = process.env.RW_GPU_DISABLED !== "1";');
    expect(entry).toContain('...(gpuEnabled ? [serveGPU(shutdown.signal, api || "")] : []),');
  });
});
