import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
const access = vi.hoisted(() => ({ userId: "member" as string | null, plan: "plus" }));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: access.userId }) }));
vi.mock("@/lib/billing", () => ({ userPlan: async () => ({ plan: { key: access.plan } }) }));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
import {
  LOCAL_EVENT_ID_FROM, MAX_PARTS, MAX_STORES, MIN_SAMPLE, SAME_LISTING_GAP_MS, anchorFor, configCandidates, configKey, nearestStores, pairKey, parseSelection,
  pickupWindows, sameListing, unionOf,
  type Candidate, type Config, type Interval, type WindowsResponse,
} from "@/lib/stock/windows";
import { GEAR_PART_NUMBERS, STORES, partNumbersFor } from "@/lib/apple/catalog";
import { CDICTS } from "@/lib/i18n/cdict/all";

const S = 1000;
const MIN = 60 * S;
const A: Config = { model: "duo", storage: "512GB", color: "Night Sky" };
const B: Config = { model: "duo", storage: "512GB", color: "Star White" };
const C: Config = { model: "duo", storage: "1TB", color: "Night Sky" };

describe("pickup windows — merging", () => {
  it("merges overlapping and touching intervals, counts the rest apart", () => {
    expect(unionOf([])).toEqual({ windows: 0, listedMs: 0 });
    expect(unionOf([[0, 60 * S], [30 * S, 120 * S], [1000 * S, 1060 * S]])).toEqual({ windows: 2, listedMs: 180 * S });
    expect(unionOf([[0, 10], [10, 20]])).toEqual({ windows: 1, listedMs: 20 });
    expect(unionOf([[50, 60], [0, 100], [20, 30]])).toEqual({ windows: 1, listedMs: 100 });
  });
});

/**
 * This site logs most restocks at alert stores twice: the fast lane's own event (ids from 5e9) and the relay's mirror
 * of the cluster's event for the same listing, seconds apart. One listing must be one window.
 */
describe("pickup windows — a listing logged by both recorders", () => {
  const t0 = Date.UTC(2026, 11, 10, 15, 0, 0);

  it("is one window when the two copies overlap", () => {
    // Fast lane: listed at t0, sold out at t0 + 3 min. Mirror: listed 6 s later, sold out 9 s later.
    const fast: Interval = [t0, t0 + 3 * MIN];
    const mirror: Interval = [t0 + 6 * S, t0 + 3 * MIN + 9 * S];
    expect(sameListing([mirror, fast])).toEqual([[t0, t0 + 3 * MIN + 9 * S]]);
  });

  it("is one window when the mirror's copy starts just after the fast lane's ended (a short listing)", () => {
    // The fast lane saw a 40-second listing come and go; the 15-second cluster confirmed it 10 s after it had gone.
    const fast: Interval = [t0, t0 + 40 * S];
    const mirror: Interval = [t0 + 50 * S, t0 + 70 * S];
    expect(sameListing([fast, mirror])).toEqual([[t0, t0 + 70 * S]]);
    expect(50 * S - 40 * S).toBeLessThanOrEqual(SAME_LISTING_GAP_MS);
  });

  it("keeps two real restocks apart", () => {
    const morning: Interval = [t0, t0 + 2 * MIN];
    const later: Interval = [t0 + 2 * MIN + 30 * S, t0 + 4 * MIN];
    expect(sameListing([later, morning])).toEqual([morning, later]);
    expect(sameListing([[t0, t0 + MIN], [t0 + 3600 * S, t0 + 3660 * S]])).toHaveLength(2);
  });

  it("counts once in the selection, beside a second store that listed at another time", () => {
    const byPair = new Map<string, Interval[]>([
      [pairKey("R041", configKey(A)), sameListing([[t0, t0 + 3 * MIN], [t0 + 6 * S, t0 + 3 * MIN + 9 * S], [t0 + 2 * 3600 * S, t0 + 2 * 3600 * S + 40 * S], [t0 + 2 * 3600 * S + 50 * S, t0 + 2 * 3600 * S + 70 * S]])],
      [pairKey("R055", configKey(A)), [[t0 + 5 * 3600 * S, t0 + 5 * 3600 * S + MIN]]],
    ]);
    const r = pickupWindows({ byPair, configs: [A], stores: ["R041", "R055"], candidates: [], from: t0 - 3600 * S, to: t0 + 6 * 3600 * S });
    expect(r.selection.windows).toBe(3);
    // Without the join the same log reads 4: the short listing's two copies count apart.
    const raw = new Map<string, Interval[]>([
      [pairKey("R041", configKey(A)), [[t0, t0 + 3 * MIN], [t0 + 6 * S, t0 + 3 * MIN + 9 * S], [t0 + 2 * 3600 * S, t0 + 2 * 3600 * S + 40 * S], [t0 + 2 * 3600 * S + 50 * S, t0 + 2 * 3600 * S + 70 * S]]],
      [pairKey("R055", configKey(A)), [[t0 + 5 * 3600 * S, t0 + 5 * 3600 * S + MIN]]],
    ]);
    expect(pickupWindows({ byPair: raw, configs: [A], stores: ["R041", "R055"], candidates: [], from: t0 - 3600 * S, to: t0 + 6 * 3600 * S }).selection.windows).toBe(4);
  });

  it("reads each recorder's events apart in the query, so a mirrored sell-out never ends the fast lane's restock", () => {
    const route = readFileSync("src/app/api/windows/route.ts", "utf8");
    expect(LOCAL_EVENT_ID_FROM).toBe(5_000_000_000);
    expect(route).toContain("partition by store_number, part_number, (id >= ${LOCAL_EVENT_ID_FROM}) order by at, id");
    expect(route).toContain("sameListing(list)");
    // The migration that started the fast lane's ids there.
    expect(readFileSync("drizzle/0015_local_event_ids.sql", "utf8")).toContain("5000000000");
  });
});

describe("pickup windows — candidates", () => {
  const offered: Config[] = [A, B, { ...A, color: "Sage" }, C, { ...B, storage: "1TB" }, { model: "duo", storage: "256GB", color: "Night Sky" }, { model: "18-pro", storage: "512GB", color: "Silver" }];
  it("offers other colours first, then other storages, each once, never one already chosen or another model's", () => {
    const c = configCandidates([A], offered);
    expect(c.map((x) => `${x.kind}:${configKey(x.config)}`)).toEqual([
      "color:duo|512GB|Star White", "color:duo|512GB|Sage", "storage:duo|1TB|Night Sky", "storage:duo|256GB|Night Sky",
    ]);
    const d = configCandidates([A, B], offered);
    expect(d.some((x) => configKey(x.config) === configKey(B))).toBe(false);
    expect(d.filter((x) => x.kind === "storage").map((x) => configKey(x.config))).toContain("duo|1TB|Star White");
    expect(new Set(d.map((x) => configKey(x.config))).size).toBe(d.length);
  });
  const stores = [
    { storeNumber: "R1", lat: 40.0, lng: -74.0 },
    { storeNumber: "R2", lat: 40.1, lng: -74.0 },
    { storeNumber: "R3", lat: 40.3, lng: -74.0 },
    { storeNumber: "R4", lat: 41.0, lng: -74.0 },
  ];
  it("measures from the device when it is near a chosen store, else from the first chosen store", () => {
    expect(anchorFor([stores[0]], { lat: 40.05, lng: -74 })).toMatchObject({ from: "you", lat: 40.05 });
    expect(anchorFor([stores[0]], { lat: 51.5, lng: -0.1 })).toMatchObject({ from: "store", lat: 40.0 });
    expect(anchorFor([stores[1]], null)).toMatchObject({ from: "store", lat: 40.1 });
    expect(anchorFor([], null)).toBeNull();
  });
  it("lists the nearest unchosen stores, nearest first, with straight-line miles", () => {
    const n = nearestStores({ lat: 40, lng: -74 }, stores, new Set(["R1"]), 2);
    expect(n.map((x) => x.store)).toEqual(["R2", "R3"]);
    expect(n[0].distanceMi).toBeCloseTo(6.9, 0);
  });
});

describe("pickup windows — gains", () => {
  const byPair = new Map<string, Interval[]>([
    [pairKey("R1", configKey(A)), [[0, 60 * S], [1000 * S, 1060 * S]]],
    [pairKey("R2", configKey(A)), [[30 * S, 120 * S]]],
    [pairKey("R1", configKey(B)), [[5000 * S, 5060 * S]]],
    [pairKey("R2", configKey(B)), [[1030 * S, 1100 * S]]],
    [pairKey("R1", configKey(C)), [[7000 * S, 7060 * S], [8000 * S, 8060 * S], [9000 * S, 9060 * S]]],
    [pairKey("R3", configKey(A)), [[0, 10 * S]]],
  ]);
  const candidates: Candidate[] = [
    { kind: "store", store: "R3", distanceMi: 3.2 },
    { kind: "color", config: B },
    { kind: "storage", config: C },
  ];
  const r = pickupWindows({ byPair, configs: [A], stores: ["R1", "R2"], candidates, from: 0, to: 10_000 * S });

  it("counts the selection's windows once across stores, with their listed time", () => {
    expect(r.selection).toEqual({ configs: 1, stores: 2, alerts: 2, windows: 2, listedMin: 3 });
  });
  it("ranks every candidate by windows gained, then listed time", () => {
    expect(r.gains.map((g) => [g.candidate.kind, g.windows, g.listedMin, g.alerts])).toEqual([
      ["storage", 3, 3, 2],
      ["color", 1, 2, 2],
      ["store", 0, 0, 1],
    ]);
  });
  it("flags a comparison under the sample threshold", () => {
    expect(r.sample).toBe(6);
    expect(r.tooFew).toBe(6 < MIN_SAMPLE);
    expect(pickupWindows({ byPair, configs: [A], stores: ["R1", "R2"], candidates, from: 0, to: 10_000 * S, minSample: 10 }).tooFew).toBe(true);
  });
  it("only counts what falls in the window", () => {
    const late = pickupWindows({ byPair, configs: [A], stores: ["R1", "R2"], candidates: [], from: 500 * S, to: 10_000 * S });
    expect(late.selection.windows).toBe(1);
    expect(late.days).toBeCloseTo(0.1, 1);
  });
});

describe("pickup windows — request checks", () => {
  const part = (p: string) => p.startsWith("M");
  const store = (s: string) => /^R\d+$/.test(s);
  it("rejects malformed, empty, oversized and unknown selections", () => {
    expect(parseSelection(null, part, store)).toEqual({ error: "bad_body" });
    expect(parseSelection({ parts: "M1", stores: ["R1"] }, part, store)).toEqual({ error: "bad_body" });
    expect(parseSelection({ parts: [], stores: ["R1"] }, part, store)).toEqual({ error: "empty" });
    expect(parseSelection({ parts: Array.from({ length: MAX_PARTS + 1 }, (_, i) => `M${i}`), stores: ["R1"] }, part, store)).toMatchObject({ error: "too_many" });
    expect(parseSelection({ parts: ["M1"], stores: Array.from({ length: MAX_STORES + 1 }, (_, i) => `R${i}`) }, part, store)).toMatchObject({ error: "too_many" });
    expect(parseSelection({ parts: ["X1"], stores: ["R1"] }, part, store)).toEqual({ error: "unknown_part", detail: "X1" });
    expect(parseSelection({ parts: ["M1"], stores: ["Q1"] }, part, store)).toEqual({ error: "unknown_store", detail: "Q1" });
    expect(parseSelection({ parts: ["M1"], stores: ["R1"], lat: 91, lng: 0 }, part, store)).toEqual({ error: "bad_location" });
  });
  it("de-duplicates and rounds the location to about a kilometre", () => {
    expect(parseSelection({ parts: ["M1", "M1"], stores: ["R1"], lat: 40.712776, lng: -74.005974 }, part, store)).toEqual({ parts: ["M1"], stores: ["R1"], here: { lat: 40.71, lng: -74.01 } });
  });
});

describe("POST /api/windows (no database)", () => {
  beforeAll(() => { delete process.env.DATABASE_URL; });
  const post = async (body: unknown) => {
    const { POST } = await import("@/app/api/windows/route");
    return POST(new Request("https://restockwire.com/api/windows", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
  };
  it("serves the private store picker only to existing pickup members", async () => {
    const { GET } = await import("@/app/api/stores/[cc]/route");
    const picker = () => GET(new Request("https://restockwire.com/api/stores/us"), { params: Promise.resolve({ cc: "us" }) });
    try {
      access.userId = null;
      expect((await picker()).status).toBe(401);
      access.userId = "member";
      access.plan = "free";
      expect((await picker()).status).toBe(403);
      access.plan = "plus";
      const response = await picker();
      expect(response.headers.get("Cache-Control")).toContain("private, no-store");
      expect((await response.json()).stores).toHaveLength(STORES.length);
    } finally {
      access.userId = "member";
      access.plan = "plus";
    }
  });
  it("withholds store history from anonymous and non-member requests", async () => {
    try {
      access.userId = null;
      expect((await post({})).status).toBe(401);
      access.userId = "member";
      access.plan = "free";
      expect((await post({})).status).toBe(403);
    } finally {
      access.userId = "member";
      access.plan = "plus";
    }
  });
  it("answers a valid selection with candidates, a plain method and no location echoed", async () => {
    const parts = partNumbersFor("duo", ["512GB"], [], "us").slice(0, 1);
    const res = await post({ parts, stores: [STORES[0].storeNumber], lat: STORES[0].lat, lng: STORES[0].lng });
    expect(res.status).toBe(200);
    const j = (await res.json()) as WindowsResponse;
    expect(j.selection).toMatchObject({ configs: 1, stores: 1, alerts: 1, windows: 0 });
    expect(j.tooFew).toBe(true);
    expect(j.gains.filter((g) => g.kind === "store")).toHaveLength(5);
    expect(j.gains.some((g) => g.kind === "color")).toBe(true);
    expect(j.method).toMatch(/not a forecast or a chance of buying/);
    expect(j.method).toContain("RestockWire");
    // The only brand it names is this site's (a CamelCase word is a brand here).
    expect(j.method.match(/\b[A-Z][a-z]+[A-Z]\w*/g)).toEqual(["RestockWire"]);
    expect(JSON.stringify(j)).not.toContain(String(STORES[0].lat));
    expect(res.headers.get("cache-control")).toContain("no-store");
  });
  it("refuses bad input, and parts of products this site does not offer", async () => {
    expect((await post("{")).status).toBe(400);
    expect((await post({ parts: ["NOPE"], stores: ["R001"] })).status).toBe(400);
    expect((await post("x".repeat(5000))).status).toBe(413);
    for (const model of ["18-pro", "18-pro-max"] as const) {
      const old = await post({ parts: partNumbersFor(model).slice(0, 1), stores: [STORES[0].storeNumber] });
      expect(old.status).toBe(400);
      expect(await old.json()).toMatchObject({ error: "unknown_part" });
    }
    const gear = await post({ parts: [GEAR_PART_NUMBERS[0]], stores: [STORES[0].storeNumber] });
    expect(gear.status).toBe(400);
    expect(await gear.json()).toMatchObject({ error: "unknown_part" });
  });
});

describe("pickup windows copy", () => {
  const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  it("every language has the tool's strings with the English placeholders, in its own words", () => {
    const en = CDICTS.en.alerts.windows;
    for (const [lang, c] of Object.entries(CDICTS)) {
      const w = c.alerts.windows;
      for (const k of Object.keys(en) as (keyof typeof en)[]) {
        const a = en[k], b = w[k];
        if (typeof a === "string") expect(placeholders(b as string), `${lang}.${k}`).toEqual(placeholders(a));
        else expect(typeof b, `${lang}.${k}`).toBe("object");
      }
      if (lang !== "en") for (const k of ["title", "note", "listed", "tooFew"] as const) expect(w[k], `${lang}.${k}`).not.toBe(en[k]);
    }
  });
  it("never words past listings as odds or a forecast of its own", () => {
    for (const c of Object.values(CDICTS)) expect(JSON.stringify(c.alerts.windows)).not.toMatch(/\b(odds|likely|easiest|doubles?|guarantee)\b/i);
  });
  it("is not said the other site's way", () => {
    const en = Object.values(CDICTS.en.alerts.windows).map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join(" ");
    for (const theirs of ["What adds the most pickup windows?", "Your picks:", "Counting past pickup windows", "windows at the same moment counted once", "nothing nearby would have added one"]) expect(en).not.toContain(theirs);
  });
});
