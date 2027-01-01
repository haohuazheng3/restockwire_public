import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listings } from "@/lib/pokemon/catalog";
import { pack, unpack, publicSnapshot, snapshotKey, type PublicData } from "@/lib/pokemon/publicSnapshot";
import { firstTimeline, history, offerHistory, offerTimeline, warehouseReadings, liveEvents } from "@/lib/pokemon/publicRead";
import { publicDelayMs, publicHeaders, publicTtl, versionOf } from "@/lib/pokemon/publicCycle";
import { warehouseItem } from "@/lib/pokemon/costcoReadings";
import { observations } from "@/lib/pokemon/history";
import { GET as changes } from "@/app/api/pokemon/changes/route";
import { GET as board } from "@/app/api/pokemon/live/route";
import type { TimelinePoint } from "@/lib/pokemon/offerHistory";
import { revisions } from "../poller/pokemonPublic";

const storage = vi.hoisted(() => ({ execute: vi.fn(), online: false }));
vi.mock("@/lib/db", () => ({ db: () => storage, hasDatabase: () => storage.online }));

const at = 1798156800000;
const item = listings.find(l => l.store === "target")!;
const costco = listings.find(l => l.key === "costco-" + warehouseItem)!;
const key = item.key;
function sample(): PublicData {
  const checked_at = new Date(at - 1000);
  return {
    stock: new Map([[key, {
      listing: key, checked_at, last_restock: new Date(at - 12000),
      streak: 2, candidate: "available", state: "available", price: 4999,
    }]]),
    local: new Map([["123", { status: "INSTOCK", checkedAt: checked_at.toISOString() }]]),
    history: { events: observations([{ listing: key, confirmed_at: checked_at.toISOString(), price_cents: 4999,
      last_positive: null, first_negative: null, outcome: "watching" }],at), local: [], since: at-1000, asOf: at },
    market: { checks: new Map([[key, {first: at-5000, last: at-1000}]]), items: new Map() },
    past: [], notices: [], timeline: new Map(),
  };
}

describe("30-second public stock publication", () => {
  beforeEach(() => { storage.online = false; storage.execute.mockReset(); });
  afterEach(() => { vi.useRealTimers(); storage.online = false; });

  it("roundtrips maps, public dates and canonical listing references, never unpacks future or stale data", () => {
    const data = sample();
    const payload = pack({ ...data, revisions: revisions(data, at) });
    const restored = unpack(payload, at + 10)!;
    expect(restored.stock).toEqual(data.stock);
    expect(restored.local).toEqual(data.local);
    expect(restored.market).toEqual(data.market);
    expect(restored.history.events[0].l).toBe(item);
    expect(unpack(payload, at-1)).toBeNull();
    // A missed slot may be bridged for at most one more cycle. It never
    // extends CDN caching or admits a too-new replacement.
    expect(unpack(payload, at+60000)).toBeNull();
    expect(unpack(pack({ ...data, revisions: {...revisions(data,at),until: at+30001} }),at)).toBeNull();
    data.stock.get(key)!.listing = "old-product";
    expect(unpack(pack({ ...data, revisions: revisions(data, at) }),at)).toBeNull();
  });

  it("expires at stock, warehouse and event safety boundaries instead of renewing cache time", () => {
    const data = sample();
    data.stock.get(key)!.checked_at = new Date(at-82000);
    expect(revisions(data, at).until).toBe(at+8001);
    data.local.get("123")!.checkedAt = new Date(at-1800000+6000).toISOString();
    expect(revisions(data, at).until).toBe(at+6001);
    data.notices.push({ listing: key, kind: "drawing", startsAt: at+3999, endsAt: at+20000, price: null, checkedAt: at, url: item.url });
    expect(revisions(data, at).until).toBe(at+3999);
    expect(publicTtl(at+30000, at)).toBe(29);
    expect(publicHeaders(at+3999,at)["Vercel-CDN-Cache-Control"]).toBe("public, s-maxage=2");
    expect(publicHeaders(at+1800,at)["Cache-Control"]).toBe("no-store");
    expect(publicTtl(at-1,at)).toBe(0);
  });

  it("ignores a check time only, but refreshes the affected SKU or store on a price, stock or history change", () => {
    const data = sample();
    const watched = {items:[key]};
    const local = {items:[],stores:["123"]};
    const before = revisions(data, at);
    data.stock.get(key)!.checked_at = new Date(at);
    expect(versionOf(revisions(data,at),watched)).toBe(versionOf(before,watched));
    data.stock.get(key)!.price = 5350;
    expect(versionOf(revisions(data,at),watched)).not.toBe(versionOf(before,watched));
    expect(versionOf(revisions(data,at),local)).toBe(versionOf(before,local));
    data.stock.get(key)!.price = 4999;
    data.local.get("123")!.status = "NOSTOCK";
    expect(versionOf(revisions(data,at),local)).not.toBe(versionOf(before,local));
    expect(versionOf(revisions(data,at),watched)).toBe(versionOf(before,watched));
    data.history.events = [];
    expect(versionOf(revisions(data,at),watched)).not.toBe(versionOf(before,watched));
  });

  it("separates each store's own history from the national and online timelines", () => {
    const data = sample();
    const online: TimelinePoint = { listing: costco.key, track: "listing", first: at, last: at, route: "shipping",
      state:"unavailable", merchant:"direct", seller:null, cents:null, starts:null, ends:null };
    const one: TimelinePoint = { ...online, route:"store", track:"warehouse", first:at-1, warehouse:"123", level:"INSTOCK" };
    const two = { ...one, first:at-2, warehouse:"222" };
    data.timeline.set(costco.key,[online,one,two]);
    data.timeline.set("warehouse:123",[one]);
    data.timeline.set("warehouse:222",[two]);
    expect(firstTimeline(data,[costco],"123").rows).toEqual([online,one]);
    expect(firstTimeline(data,[costco],"222").rows).toEqual([online,two]);
    expect(firstTimeline(data,[costco]).rows).toEqual([online,one,two]);
    expect(data.timeline.get(costco.key)).toEqual([online,one,two]);
  });

  it("releases a snapshot only at five full minutes and retains enough independent slots", () => {
    vi.useFakeTimers();
    const data = sample();
    const payload = pack({ ...data, revisions: revisions(data, at) });
    vi.setSystemTime(at + 299999);
    expect(unpack(payload)).toBeNull();
    vi.setSystemTime(at + 300000);
    expect(unpack(payload)?.stock.get(key)?.price).toBe(4999);
    expect(new Set(Array.from({length: 12}, (_, i) => snapshotKey(at + i * 30000))).size).toBe(12);
  });

  it("shares one embargoed read across public APIs and fails closed even for manipulated history cursors", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(at + publicDelayMs);
    const data = sample();
    const rev = revisions(data, at);
    const payload = pack({ ...data, revisions: rev });
    storage.online = true;
    storage.execute.mockResolvedValueOnce({rows:[{payload}]}).mockResolvedValue({rows:[]});
    const request = new Request("https://restockwire.com/api/pokemon/changes", { headers: { cookie: "member=private" } });
    const [a,b,c] = await Promise.all([changes(request), changes(new Request(request.url+"?stores=1")), board()]);
    expect(storage.execute).toHaveBeenCalledTimes(1);
    expect(await a.json()).toEqual({ ...rev, stores:{} });
    expect(await b.json()).toEqual(rev);
    expect(c.headers.get("Vercel-CDN-Cache-Control")).toBe("public, s-maxage=29");
    expect(c.headers.has("Set-Cookie")).toBe(false);
    expect((await c.json()).rows.find((r:{key:string}) => r.key === key)).toEqual({key,state:"available",price:4999,at:at-1000});
    expect((await warehouseReadings(["123"])).get("123").status).toBe("INSTOCK");
    expect(await history()).toEqual(data.history);
    expect(await offerTimeline([item], at + publicDelayMs)).toMatchObject({ rows: [] });
    expect(storage.execute).toHaveBeenCalledTimes(1);
    vi.setSystemTime(at + publicDelayMs + 25000);
    expect((await changes(request)).headers.get("Vercel-CDN-Cache-Control")).toBe("public, s-maxage=4");
    vi.setSystemTime(at + publicDelayMs + 30000);
    expect(await publicSnapshot()).toBeNull();
    expect((await changes(request)).status).toBe(204);
    expect(await offerTimeline([item], at-1000)).toBeNull();
    expect(await offerHistory()).toBeNull();
    expect(await history()).toBeNull();
    expect(await liveEvents()).toEqual([]);
    expect((await warehouseReadings(["123"])).size).toBe(0);
    expect(storage.execute).toHaveBeenCalledTimes(2);
    vi.setSystemTime(at+publicDelayMs+31500);
    storage.execute.mockResolvedValueOnce({rows:[{payload:"invalid"}]});
    expect(await publicSnapshot()).toBeNull();
  });
});
