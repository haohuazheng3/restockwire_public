import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { receivedAt, RECEIPT_LATE_MS } from "../src/lib/push/receipt";

/**
 * 2026-12-03. A paying member got no banner for a restock we had pushed within a second, and asked for a refund.
 * Two things came out of it:
 *  - receipts under-reported: of 15 alerts whose banner a member tapped within seconds, 7 had no timely receipt. The
 *    post was sent once, with no time limit, while the route could hold the phone for 12 s and WebKit stops a push
 *    handler at about 10. Receipts are now kept on the phone until the server has them;
 *  - sw.js also reads the quiet companion and the declarative format the main site is trying out (not sent here yet).
 */
const SW = readFileSync("public/sw.js", "utf8");
const ORIGIN = "https://restockwire.com";

type Posted = { r?: string; at?: number; late?: boolean; sv?: string };
type FetchFake = (url: string, init?: { body?: string; signal?: AbortSignal }) => Promise<Response>;

function worker(fetchFake: FetchFake) {
  const listeners = new Map<string, (e: unknown) => void>();
  const kept = new Map<string, string>();
  const shown: { title: string; options: Record<string, unknown> }[] = [];
  const keyOf = (k: unknown) => (typeof k === "string" ? k : (k as { url: string }).url);
  const cache = {
    put: async (key: unknown, res: Response) => { kept.set(keyOf(key), await res.text()); },
    delete: async (key: unknown) => kept.delete(keyOf(key)),
    keys: async () => [...kept.keys()].map((url) => ({ url })),
    match: async (key: unknown) => { const v = kept.get(keyOf(key)); return v === undefined ? undefined : new Response(v); },
  };
  const self = {
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    skipWaiting: () => undefined,
    clients: { claim: async () => undefined, matchAll: async () => [], openWindow: async () => null },
    location: { origin: ORIGIN },
    caches: { open: async () => cache, has: async () => false },
    registration: { showNotification: async (title: string, options: Record<string, unknown>) => { shown.push({ title, options }); } },
  };
  new Function("self", "fetch", SW)(self, fetchFake);
  const fire = (type: string, event: Record<string, unknown>) => {
    let done: Promise<unknown> = Promise.resolve();
    listeners.get(type)!({ ...event, waitUntil: (p: Promise<unknown>) => { done = p; } });
    return done;
  };
  const push = (json: unknown) => fire("push", { data: { json: () => json, text: () => JSON.stringify(json) } });
  return { push, fire, kept, shown };
}

const alertJson = (r: string, extra: Record<string, unknown> = {}) => ({
  v: 1, kind: "restock", title: "iPhone Duo 512GB Star White", body: "Apple Pentagon City · Arlington, VA", url: "/stores/virginia/arlington/pentagoncity?from=push",
  tag: "restock-w1-R129-MK1G4LL-A-mx4tr4co", at: "2026-12-01T15:01:05.000Z", r, ...extra,
});

afterEach(() => { vi.useRealTimers(); });

describe("sw.js: delivery receipts", () => {
  it("posts the receipt with the arrival time and the worker's version, and forgets it once the server has it", async () => {
    const posted: Posted[] = [];
    const w = worker(async (_u, init) => { posted.push(JSON.parse(init?.body ?? "{}")); return new Response(null, { status: 204 }); });
    const before = Date.now();
    await w.push(alertJson("tok-1"));
    expect(w.shown).toHaveLength(1);
    expect(posted).toHaveLength(1);
    expect(posted[0].r).toBe("tok-1");
    expect(posted[0].at).toBeGreaterThanOrEqual(before);
    expect(posted[0].late).toBeUndefined();
    expect(posted[0].sv).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    expect(w.kept.size).toBe(0);
  });

  it("keeps a receipt the server never got, and the next push sends it again with the time the first push arrived", async () => {
    const posted: Posted[] = [];
    let online = false;
    const w = worker(async (_u, init) => {
      if (!online) throw new TypeError("Load failed");
      posted.push(JSON.parse(init?.body ?? "{}"));
      return new Response(null, { status: 204 });
    });
    await w.push(alertJson("tok-1"));
    expect(w.shown).toHaveLength(1); // the banner never waits for the receipt
    expect(w.kept.size).toBe(1);
    const arrived = (JSON.parse([...w.kept.values()][0]) as Posted).at;
    online = true;
    await w.push(alertJson("tok-2", { tag: "restock-w1-R129-MK1G4LL-A-next" }));
    expect(posted.map((p) => [p.r, p.late ?? false]).sort()).toEqual([["tok-1", true], ["tok-2", false]]);
    expect(posted.find((p) => p.r === "tok-1")!.at).toBe(arrived);
    expect(w.kept.size).toBe(0);
  });

  it("a server error keeps it too; a refusal (the token is not ours) does not", async () => {
    let status = 503;
    const w = worker(async () => new Response(null, { status }));
    await w.push(alertJson("tok-1"));
    expect(w.kept.size).toBe(1);
    status = 204;
    await w.fire("message", { data: { type: "flush-receipts" } });
    expect(w.kept.size).toBe(0);
  });

  it("gives up after 5 s, well inside the 10 s WebKit gives a push handler, and aborts the request", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const w = worker((_u, init) => { signal = init?.signal; return new Promise<Response>(() => undefined); });
    let ended = false;
    const done = w.push(alertJson("tok-1")).then(() => { ended = true; });
    await vi.advanceTimersByTimeAsync(4900);
    expect(ended).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    await done;
    expect(ended).toBe(true);
    expect(signal?.aborted).toBe(true);
    expect(w.kept.size).toBe(1); // still owed to the server
  });

  it("the app opening, or a tap on a banner, sends what is owed", async () => {
    const posted: Posted[] = [];
    let online = false;
    const w = worker(async (_u, init) => { if (!online) throw new TypeError("Load failed"); posted.push(JSON.parse(init?.body ?? "{}")); return new Response(null, { status: 204 }); });
    await w.push(alertJson("tok-1"));
    await w.push(alertJson("tok-2", { tag: "t2" }));
    expect(w.kept.size).toBe(2);
    online = true;
    await w.fire("message", { data: { type: "flush-receipts" } });
    expect(posted.map((p) => p.r).sort()).toEqual(["tok-1", "tok-2"]);
    expect(posted.every((p) => p.late === true)).toBe(true);
    expect(w.kept.size).toBe(0);
    online = false;
    await w.push(alertJson("tok-3", { tag: "t3" }));
    online = true;
    await w.fire("notificationclick", { notification: { close: () => undefined, data: { url: "/account" } } });
    expect(posted.map((p) => p.r)).toContain("tok-3");
  });

  it("a receipt older than a day is dropped, not sent", async () => {
    const posted: Posted[] = [];
    const w = worker(async (_u, init) => { posted.push(JSON.parse(init?.body ?? "{}")); return new Response(null, { status: 204 }); });
    w.kept.set("/__receipt/old", JSON.stringify({ r: "old", at: Date.now() - 25 * 3600 * 1000 }));
    await w.fire("message", { data: { type: "flush-receipts" } });
    expect(posted).toEqual([]);
    expect(w.kept.size).toBe(0);
  });
});

describe("the receipt route's clock", () => {
  const SENT = 1_796_137_266_000, NOW = SENT + 22 * 60_000;
  it("a receipt posted at once is timed by our clock, whatever the phone's says", () => {
    expect(receivedAt(SENT + 1200, SENT, SENT + 1500)).toEqual({ at: SENT + 1500, late: false });
    expect(receivedAt(undefined, SENT, SENT + 1500)).toEqual({ at: SENT + 1500, late: false });
    expect(receivedAt(SENT + 1500 - RECEIPT_LATE_MS + 1, SENT, SENT + 1500)).toEqual({ at: SENT + 1500, late: false });
  });
  it("one that waited on the phone is recorded at the moment the push arrived", () => {
    expect(receivedAt(SENT + 1200, SENT, NOW)).toEqual({ at: SENT + 1200, late: true });
  });
  it("a time before the send or in the future is not believed", () => {
    expect(receivedAt(SENT - 5 * 60_000, SENT, NOW)).toEqual({ at: NOW, late: false });
    expect(receivedAt(NOW + 5 * 60_000, SENT, NOW)).toEqual({ at: NOW, late: false });
    expect(receivedAt("soon", SENT, NOW)).toEqual({ at: NOW, late: false });
    expect(receivedAt(Number.NaN, SENT, NOW)).toEqual({ at: NOW, late: false });
  });
  it("answers the phone before it waits for the notification row", () => {
    const route = readFileSync("src/app/api/push/receipt/route.ts", "utf8");
    expect(route).toMatch(/later\(async \(\) => \{[\s\S]*setTimeout/);
    expect(route.match(/setTimeout/g)).toHaveLength(1); // the only wait is the deferred one
  });
});

describe("sw.js: what it shows", () => {
  it("sw.js shows the companion without sound, under the same tag, and still posts its receipt", async () => {
    const posted: Posted[] = [];
    const w = worker(async (_u, init) => { posted.push(JSON.parse(init?.body ?? "{}")); return new Response(null, { status: 204 }); });
    await w.push(alertJson("tok-1", { silent: true }));
    expect(w.shown).toHaveLength(1);
    const o = w.shown[0].options;
    expect(o.silent).toBe(true);
    expect(o.renotify).toBe(false);
    expect("vibrate" in o).toBe(false); // `silent` with `vibrate` is a TypeError
    expect(o.tag).toBe("restock-w1-R129-MK1G4LL-A-mx4tr4co");
    expect(o.navigate).toBe("https://restockwire.com/stores/virginia/arlington/pentagoncity?from=push");
    expect(posted.map((p) => p.r)).toEqual(["tok-1"]);
  });
  it("sw.js: an ordinary alert is as loud as before", async () => {
    const w = worker(async () => new Response(null, { status: 204 }));
    await w.push(alertJson("tok-1"));
    const o = w.shown[0].options;
    expect(o.silent).toBeUndefined();
    expect(o.renotify).toBe(true);
    expect(o.vibrate).toEqual([120, 60, 120]);
    expect(o.navigate).toBeUndefined();
  });
  it("sw.js on a browser that does not know the format reads a declarative message as the same banner", async () => {
    const w = worker(async () => new Response(null, { status: 204 }));
    await w.push({ web_push: 8030, notification: { title: "iPhone Duo 512GB Star White", body: "Apple SoHo · New York, NY", navigate: ORIGIN + "/stores/new-york/new-york/soho?from=push", tag: "restock-x", silent: false, data: { url: "/stores/new-york/new-york/soho?from=push", kind: "restock", v: 1 } } });
    expect(w.shown).toHaveLength(1);
    expect(w.shown[0].title).toBe("iPhone Duo 512GB Star White");
    expect(w.shown[0].options.body).toBe("Apple SoHo · New York, NY");
    expect(w.shown[0].options.tag).toBe("restock-x");
    expect((w.shown[0].options.data as { url: string }).url).toBe("/stores/new-york/new-york/soho?from=push");
  });
});
