import { beforeEach, describe, expect, it, vi } from "vitest";
import { nearbyStores, verifyArea } from "@/lib/pokemon/nearby";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  areaOnly, isArea, localListing, localProduct, maxStores, pretickStores, sameArea, sortStores, tickedStores, type Area,
} from "@/lib/pokemon/local";
import { nearestZip } from "@/lib/pokemon/zipLocate";
import { POST } from "@/app/api/pokemon/nearby/route";
import { setupState, setupUrl } from "@/lib/pokemon/setup";
import { resumeSelection, selectionUrl } from "@/lib/pokemon/draft";
import { warehouses } from "@/lib/pokemon/costcoDirectory";
import { recentCostcoQueues, type MarketData } from "@/lib/pokemon/offerHistory";

const { statuses, limiter } = vi.hoisted(() => ({ statuses: vi.fn(), limiter: vi.fn() }));
vi.mock("@/lib/pokemon/costcoReadings", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/pokemon/costcoReadings")>(), warehouseReadings: statuses,
}));
vi.mock("@/lib/rate-limit", () => ({ clientIp: () => "test", rateLimit: limiter }));

const area = { zip: "98134", miles: 25 } as const;
function post(body: object, origin = "https://restockwire.com") {
  return POST(new Request("https://restockwire.com/api/pokemon/nearby", {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
  }));
}
beforeEach(() => {
  limiter.mockReset().mockResolvedValue(true);
  statuses.mockReset().mockImplementation(async (ids: string[]) =>
    new Map(ids.map(id => [id, { status: "NOSTOCK", checkedAt: new Date().toISOString() }])));
});

describe("ZIP-based Costco membership", () => {
  it("lists matching locations by distance, honoring genuine ZIPs, including leading zeroes and recent additions", async () => {
    for (const zip of ["98134", "92618", "75033", "97703", "00959"]) {
      const stores = (await nearbyStores({ zip, miles: 25 }))!;
      expect(stores.length, zip).toBeGreaterThan(0);
      expect(stores.every(s => s.verified && s.distance <= 25 && warehouses.some(w => w.id === s.id && w.type === "Warehouse"))).toBe(true);
      expect(stores.map(s => s.distance)).toEqual(stores.map(s => s.distance).sort((a,b) => a-b));
    }
    const short = await verifyArea({ zip: "98134", miles: 10 });
    const wide = await verifyArea(area);
    expect(short?.warehouses).toContain("1");
    expect(short?.warehouses).not.toContain("454");
    expect(wide?.warehouses.length).toBeGreaterThan(short!.warehouses.length);
  });

  it("rejects the former 50-mile range and other unsupported radii before looking up stores", async () => {
    for (const miles of [0, 26, 50, "25"]) {
      const invalid = { ...area, miles };
      expect((await post(invalid)).status).toBe(400);
      expect(await verifyArea(invalid as Area)).toBeNull();
    }
    expect(statuses).not.toHaveBeenCalled();
  });

  it("recomputes stores server-side from the ZIP alone, with no warehouse reading", async () => {
    const fake = { ...area, warehouses: ["454"] };
    const inRange = (await verifyArea(area))!.warehouses;
    expect(inRange).toContain("1");
    expect(inRange).not.toContain("454");
    // What the client claims is ignored, and so is whatever the poller last read.
    expect(await verifyArea(fake)).toEqual({ ...area, warehouses: inRange });
    expect(statuses).not.toHaveBeenCalled();
    expect(await verifyArea({ zip: "00000", miles: 25 })).toBeNull();
    expect(await verifyArea({ zip: "98134", miles: 150 } as unknown as Area)).toBeNull();
  });

  it("keeps only ticked stores in range of the ZIP, up to the cap", async () => {
    const all = (await verifyArea(area))!.warehouses;
    expect(all.length).toBeGreaterThan(2);
    const picked = [all[1], all[0]];
    expect(await verifyArea({ ...area, stores: picked }))
      .toEqual({ ...area, stores: sortStores(picked), warehouses: sortStores(picked) });
    const far = (await verifyArea({ zip: "92618", miles: 25 }))!.warehouses.find(id => !all.includes(id))!;
    expect((await verifyArea({ ...area, stores: [all[0], far] }))?.warehouses).toEqual([all[0]]);
    expect(await verifyArea({ ...area, stores: [far] })).toBeNull();
    // A store with no current report stays ticked.
    expect((await verifyArea({ ...area, stores: [all[0], all[1]] }))?.stores).toEqual(sortStores([all[0], all[1]]));
    const tooMany = Array.from({ length: maxStores + 1 }, (_, i) => String(i + 1));
    for (const stores of [[], ["01"], ["1", "1"], ["abc"], [1], tooMany, "1", null]) {
      expect(isArea({ ...area, stores }), JSON.stringify(stores)).toBe(false);
      expect(areaOnly({ ...area, stores })).toBeNull();
      expect((await post({ ...area, stores })).status).toBe(400);
    }
    expect(areaOnly({ ...area, stores: ["454", "1"], warehouses: ["1"] })).toEqual({ ...area, stores: ["1", "454"] });
    expect(areaOnly({ ...area, warehouses: ["1"] })).toEqual(area);
    expect(sameArea({ ...area, stores: ["454", "1"] }, { ...area, stores: ["1", "454"] })).toBe(true);
    expect(sameArea({ ...area, stores: ["1"] }, area)).toBe(false);
    expect(sameArea(area, { ...area })).toBe(true);
  });

  it("pre-ticks the nearest stores, keeps a person's own ticks and leaves a saved area as saved", () => {
    const matches = ["7", "3", "9", "5", "1", "8"].map((id, i) => ({ id, label: "W" + id, distance: i * 4, verified: true }));
    expect(tickedStores(matches)).toEqual(matches.slice(0, pretickStores).map(s => s.id));
    expect(tickedStores(matches.slice(0, 1))).toEqual(["7"]);
    expect(tickedStores([])).toEqual([]);
    // A tick whose store stopped reporting drops out. An emptied list stays empty.
    expect(tickedStores(matches, ["1", "42", "7"])).toEqual(["1", "7"]);
    expect(tickedStores(matches, [])).toEqual([]);
    expect(tickedStores(matches, ["1"], { ...area, stores: ["9", "3"] })).toEqual(["9", "3"]);
    // Saved before stores could be ticked: every reporting store inside that radius.
    expect(tickedStores(matches, null, { zip: area.zip, miles: 10 })).toEqual(["7", "3", "9"]);
  });

  it("turns a position into a ZIP area from the public reference points alone", async () => {
    const dir = join(process.cwd(), "public/zip");
    const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8"));
    expect(Object.keys(index).sort()).toEqual(readdirSync(dir).filter(f => /^\d{3}\.json$/.test(f)).map(f => f.slice(0, 3)).sort());
    const paths: string[] = [];
    vi.stubGlobal("fetch", async (path: string) => {
      paths.push(path);
      try { return new Response(readFileSync(join(process.cwd(), "public", path), "utf8")); }
      catch { return new Response("", { status: 404 }); }
    });
    try {
      const point = (zip: string): [number, number] => JSON.parse(readFileSync(join(dir, zip.slice(0, 3) + ".json"), "utf8"))[zip];
      for (const zip of ["98134", "92618", "00959", "99501", "96815"]) {
        const [lat, lng] = point(zip);
        expect(await nearestZip(lat + 0.0004, lng - 0.0004), zip).toBe(zip);
      }
      // Midtown has building and PO-box ZIPs on the same spot. Any of them finds the same stores.
      const [lat, lng] = point("10001");
      const midtown = point((await nearestZip(lat, lng))!);
      expect(Math.abs(midtown[0] - lat) + Math.abs(midtown[1] - lng)).toBeLessThan(0.01);
      expect(await nearestZip(51.5072, -0.1276)).toBeNull();
      expect(await nearestZip(Number.NaN, 0)).toBeNull();
      expect(paths[0]).toBe("/zip/index.json");
      expect(paths.every(p => /^\/zip\/(index|\d{3})\.json$/.test(p))).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("returns no postal code, enforces origin and rate limits, and distinguishes invalid from uncovered", async () => {
    expect((await post(area, "https://other.test")).status).toBe(403);
    expect((await post({ zip: "../../", miles: 10 })).status).toBe(400);
    expect((await post({ zip: "00000", miles: 10 })).status).toBe(400);
    const ok = await post(area);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toContain("no-store");
    const data = await ok.json();
    expect(data.stores[0].label).toContain("Seattle");
    expect(data.stores[0]).not.toHaveProperty("zip");
    expect(data.stores[0]).not.toHaveProperty("lat");
    limiter.mockResolvedValueOnce(false);
    expect((await post(area)).status).toBe(429);
  });

  it("keeps the postal code off public links and restores it only for the matching private draft", () => {
    const direct = setupState({ add: localProduct, step: "2", focus: "costco", near: "1" });
    expect(direct.local).toBe(true);
    const draft = { ...direct, step: 3 as const, nearby: area };
    const url = selectionUrl(draft);
    expect(url).not.toContain(area.zip);
    expect(url).toContain("near=1");
    expect(setupUrl(draft)).not.toContain(area.zip);
    const input = Object.fromEntries(new URL(url, "https://restockwire.com").searchParams);
    expect(resumeSelection(input, draft)?.nearby).toEqual(area);
    expect(resumeSelection(input, undefined)?.nearby).toBeUndefined();
    expect(resumeSelection({ ...input, skip: "queue" }, draft)?.nearby).toBeUndefined();
    const withUntrustedFields: Record<string, string> = { ...input, zip: "92618" };
    expect(setupState(withUntrustedFields).nearby).toBeUndefined();
  });

  it("never turns a general signal, withdrawal or expired queue into a current product claim", () => {
    const listing = localListing.key, now = Date.now();
    const seen = { listing, starts: now - 5000, last: now - 5000, validUntil: now + 55000, kind: "queue", withdrawn: false };
    const lookup = (change: object, when = now) => recentCostcoQueues({
      items: new Map([[listing, { events: [{...seen,...change}] }]]),
    } as unknown as MarketData, when);
    expect(lookup({}).get(listing)).toEqual(seen);
    for (const change of [{ starts:null }, { listing:"costco-2007501" }, { withdrawn:true }, { validUntil:now - 1 }, { kind:"drawing" }]) {
      expect(lookup(change).size).toBe(0);
    }
    expect(lookup({}, now + 60000).size).toBe(0);
  });
});
