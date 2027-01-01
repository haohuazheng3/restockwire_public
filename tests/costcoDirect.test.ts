import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { curlOnline } from "../poller/costcoCurl";
import { online, queue, warehouses } from "../poller/costcoDirect";
import { CostcoJournal, type Lane } from "../poller/costcoJournal";
import { CostcoTransport, RetryLane } from "../poller/costcoTransport";

const start = Date.parse("2026-12-22T00:00:00Z");
const skus = ["2007493", "2007495", "2007497", "2007498", "2007501"];
const control = "2022357";
const request = vi.fn<typeof fetch>();
vi.mock("../poller/costcoCurl", () => ({
  curlOnline: vi.fn(async (url: string, signal: AbortSignal) => {
    const r = await request(url, { signal });
    return { status: r.status, headers: r.headers, body: await r.text() };
  }),
}));
let journal: CostcoJournal;

beforeEach(() => {
  vi.mocked(curlOnline).mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: start });
  vi.stubGlobal("fetch", request.mockReset());
  vi.spyOn(console, "warn").mockImplementation(() => {});
  journal = new CostcoJournal(mkdtempSync(join(tmpdir(), "costco-direct-")));
});
afterEach(() => {
  journal.db.close();
  rmSync(journal.root, { recursive: true, force: true });
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function transport(lane: Lane) {
  const t = new CostcoTransport(lane, journal, new AbortController().signal);
  vi.spyOn(t, "wait").mockImplementation(async (ms) => {
    if (ms > 0) vi.setSystemTime(Date.now() + ms);
  });
  return t;
}
function rows(sql: string) {
  return journal.db.prepare(sql).all();
}

describe("Costco direct polling", () => {
  it("checks all five SKUs every 15s without subscriber data and publishes only 30s snapshots", async () => {
    const poll = online(transport("online"), skus, "test-client");
    request.mockImplementation(async (url) => {
      const sku = new URL(String(url)).searchParams.get("itemNumber")!;
      const isAvailable = sku === control;
      return Response.json({ itemNumber: sku, isAvailable, inventoryFlag: isAvailable ? "1" : "0", errorParam: {} });
    });
    for (let round = 0; round < 5; round++) {
      for (let i = 0; i < skus.length + 1; i++) await poll();
    }
    for (const [i, sku] of skus.entries()) {
      const times = rows("SELECT * FROM online_outbox ORDER BY id").filter(x => x.sku === sku);
      const offset = start + (i + 1) * 2500;
      expect(times.map(r => Number(r.at) - offset)).toEqual([0, 15000, 30000, 45000, 60000]);
      expect(times.filter(r => r.public_start !== null).map(r => Number(r.public_start) - offset))
        .toEqual([0, 30000, 60000]);
    }
    const calls = rows("SELECT start FROM requests ORDER BY rowid").map(r => Number(r.start));
    expect(calls).toEqual(Array.from({ length: 30 }, (_, i) => start + i * 2500));
  });

  it("respects the rotation and public sample boundaries across a mid-round restart", async () => {
    const first = online(transport("online"), skus, "test-client");
    request.mockImplementation(async (url) => {
      const sku = new URL(String(url)).searchParams.get("itemNumber")!;
      return Response.json({ itemNumber: sku, isAvailable: true, inventoryFlag: "1", errorParam: {} });
    });
    await first();
    await first();
    const restarted = online(transport("online"), skus, "test-client");
    for (let n = 0; n < skus.length + 3; n++) await restarted();
    expect(rows("SELECT start FROM requests WHERE target='2022357' ORDER BY start"))
      .toEqual([{ start }, { start: start + 17500 }, { start: start + 32500 }]);
    expect(rows("SELECT at, public_start FROM online_outbox WHERE sku='2007493' ORDER BY id"))
      .toEqual([
        { at: start + 2500, public_start: start + 2500 },
        { at: start + 20000, public_start: null },
        { at: start + 35000, public_start: start + 35000 },
      ]);
  });

  it("rotates the online control and five products every 15s, with just one 1.5s confirmation per restock", async () => {
    const poll = online(transport("online"), skus, "test-client");
    const calls: { sku: string; at: number }[] = [];
    let stocked = false;
    request.mockImplementation(async (url) => {
      const sku = new URL(String(url)).searchParams.get("itemNumber")!;
      calls.push({ sku, at: Date.now() - start });
      vi.setSystemTime(Date.now() + 140);
      const isAvailable = sku === control || (sku === skus[0] && stocked);
      return Response.json({ itemNumber: sku, isAvailable, inventoryFlag: isAvailable ? "1" : "0", errorParam: {} });
    });
    const slots = [control, ...skus];
    for (let i = 0; i < slots.length * 2; i++) await poll();
    expect(calls).toEqual([...slots, ...slots].map((sku, i) => ({ sku, at: i * 2500 })));
    expect(rows("SELECT sku FROM readings ORDER BY sku").map((r) => r.sku)).toEqual(skus);
    expect(rows("SELECT * FROM online_outbox WHERE restocked=1")).toHaveLength(0);

    stocked = true;
    for (let i = 0; i < slots.length * 2; i++) await poll();
    const detection = 2 * 15_000 + 2500;
    // Confirmation waits from receipt of the first response, even if the request takes time.
    const confirmation = detection + 140 + 1500;
    expect(calls.slice(12, 16)).toEqual([
      { sku: control, at: 2 * 15_000 },
      { sku: skus[0], at: detection },
      { sku: skus[0], at: confirmation },
      { sku: skus[1], at: confirmation + 2500 },
    ]);
    expect(calls).toHaveLength(25);
    expect(curlOnline).toHaveBeenCalledTimes(25);
    expect(rows("SELECT sku,at FROM online_outbox WHERE restocked=1")).toEqual([
      { sku: skus[0], at: start + confirmation + 140 },
    ]);
  });

  it("does not advance to monitored items when the first online control is unavailable", async () => {
    const poll = online(transport("online"), skus, "test-client");
    request.mockImplementation(async () =>
      Response.json({ itemNumber: control, isAvailable: false, inventoryFlag: "0", errorParam: {} }),
    );
    await expect(poll()).rejects.toBeInstanceOf(RetryLane);
    await expect(poll()).rejects.toBeInstanceOf(RetryLane);
    expect(rows("SELECT target,start,error FROM requests ORDER BY rowid")).toEqual([
      { target: control, start, error: "online control not available" },
      { target: control, start: start + 30_000, error: "online control not available" },
    ]);
    expect(journal.recovery("online")).toMatchObject({ target: control, step: 0 });
    await expect(poll()).rejects.toBeInstanceOf(RetryLane);
    expect(rows("SELECT target,start FROM requests ORDER BY rowid").at(-1))
      .toEqual({ target: control, start: start + 90_000 });
    expect(journal.recovery("online")).toMatchObject({ target: control, step: 1 });
    expect(rows("SELECT * FROM readings")).toHaveLength(0);
    expect(rows("SELECT * FROM online_outbox")).toHaveLength(0);
  });

  it("checks warehouse #1 after losing the control during confirmation, preserving the last trusted state and cursor", async () => {
    const sku = "2007495";
    journal.set("stores", JSON.stringify(Array.from({ length: 660 }, (_, i) => ({ id: String(i + 1) }))));
    journal.set("stores-at", String(start));
    journal.set("cursor", "453");
    journal.observe({
      lane: "warehouse",
      sku,
      warehouse: "454",
      at: start - 1_200_000,
      result: "unavailable",
      detail: "NOSTOCK",
      body: "baseline",
    });
    const poll = warehouses(transport("warehouse"), [sku], "test-client");
    const targets: string[] = [];
    request.mockImplementation(async (_, init) => {
      const { selectedWarehouse } = JSON.parse(String(init?.body));
      targets.push(selectedWarehouse);
      const entry = (itemNumber: string) => ({
        itemNumber,
        programTypes: { inWarehouse: { fulfillmentCenter: selectedWarehouse, availability: "INSTOCK" } },
      });
      return Response.json(targets.length === 2 ? [entry(sku)] : [entry(sku), entry("1511996")]);
    });
    await poll();
    expect(rows("SELECT latest, known FROM readings WHERE warehouse='454'")).toEqual([
      { latest: "unknown", known: "unavailable" },
    ]);
    await poll();
    await poll();
    expect(targets).toEqual(["454-wh", "454-wh", "1-wh", "455-wh"]);
    expect(curlOnline).not.toHaveBeenCalled();
    const gap = Math.ceil(1_200_000 / 660);
    expect(rows("SELECT start FROM requests ORDER BY rowid").map((r) => Number(r.start) - start)).toEqual([
      0,
      1500,
      1500 + gap,
      1500 + 2 * gap,
    ]);
    expect(rows("SELECT * FROM operator_mail")).toHaveLength(0);
    expect(rows("SELECT * FROM online_outbox")).toHaveLength(0);
  });
});

describe("Costco Queue-it inspection", () => {
  const baseline = 'window.config = {"integrations":[]};';
  it("archives changed unreadable configuration once with a null count, alerts the operator and halts on repetition", async () => {
    const poll = queue(transport("queue"));
    const changed = 'window.config = {"integrations":{"newFormat":true}};';
    request.mockResolvedValueOnce(new Response(baseline)).mockImplementation(async () => new Response(changed));
    await poll();
    expect(rows("SELECT * FROM operator_mail")).toHaveLength(0);
    await expect(poll()).rejects.toBeInstanceOf(RetryLane);
    expect(journal.halted("queue")).toBe(false);
    expect(rows("SELECT hash,integrations,body FROM configs WHERE integrations IS NULL")).toEqual([
      { hash: createHash("sha256").update(changed).digest("hex"), integrations: null, body: changed },
    ]);
    expect(rows("SELECT * FROM operator_mail WHERE sent IS NULL")).toHaveLength(1);
    await expect(poll()).rejects.toBeInstanceOf(RetryLane);
    expect(journal.halted("queue")).toBe(true);
    expect(rows("SELECT start FROM requests ORDER BY rowid").map((r) => Number(r.start) - start)).toEqual([
      0, 30_000, 60_000,
    ]);
    expect(rows("SELECT body FROM configs ORDER BY at")).toEqual([{ body: baseline }, { body: changed }]);
    expect(rows("SELECT * FROM operator_mail WHERE sent IS NULL")).toHaveLength(2);
    expect(rows("SELECT * FROM online_outbox")).toHaveLength(0);
  });

  it.each([
    [403, 'window.config = {"integrations":[{}]};'],
    [429, "Please wait"],
    [200, "<html><title>Verify you are human</title></html>"],
  ] as const)("never archives a blocked or challenge response (HTTP %i)", async (status, body) => {
    const poll = queue(transport("queue"));
    request.mockResolvedValueOnce(new Response(baseline)).mockResolvedValueOnce(new Response(body, { status }));
    await poll();
    await expect(poll()).rejects.toBeInstanceOf(RetryLane);
    expect(journal.halted("queue")).toBe(true);
    expect(rows("SELECT body FROM configs")).toEqual([{ body: baseline }]);
    expect(rows("SELECT * FROM operator_mail WHERE sent IS NULL")).toHaveLength(1);
    expect(rows("SELECT * FROM online_outbox")).toHaveLength(0);
  });
});

describe("Costco rate control", () => {
  it("does not accelerate a remaining online product when other SKUs are removed", async () => {
    const poll = online(transport("online"), [skus[0]], "test-client");
    request.mockImplementation(async (url) => {
      const sku = new URL(String(url)).searchParams.get("itemNumber")!;
      return Response.json({ isAvailable: true, itemNumber: sku, inventoryFlag: "1", errorParam: {} });
    });
    for (let n = 0; n < 6; n++) await poll();
    expect(rows("SELECT start FROM requests WHERE target='2007493' ORDER BY start")).toEqual([
      { start: start + 7500 },
      { start: start + 22500 },
      { start: start + 37500 },
    ]);
  });

  it("keeps recurring warehouse gaps unknown without repeating a reference request when a control just worked", async () => {
    journal.set("stores-at", String(start));
    const sku = "2007495";
    const ring = Array.from({ length: 660 }, (_, i) => ({ id: String(i + 1) }));
    journal.set("stores", JSON.stringify(ring));
    const poll = warehouses(transport("warehouse"), [sku], "test-client");
    const targets: string[] = [];
    request.mockImplementation(async (_, init) => {
      const { selectedWarehouse: id } = JSON.parse(String(init?.body));
      targets.push(id);
      return Response.json(
        [sku, "1511996"].map((itemNumber) => ({
          itemNumber,
          programTypes: id === "115-wh" ? {} : { inWarehouse: { fulfillmentCenter: id, availability: "INSTOCK" } },
        })),
      );
    });
    journal.set("cursor", "113");
    await poll();
    await poll();
    await poll();
    expect(targets).toEqual(["114-wh", "115-wh", "1-wh"]);
    vi.setSystemTime(Date.now() + 1_200_000);
    journal.set("cursor", "113");
    await poll();
    await poll();
    await poll();
    expect(targets.slice(-3)).toEqual(["114-wh", "115-wh", "116-wh"]);
    expect(rows("SELECT latest,known FROM readings WHERE warehouse='115'")).toEqual([
      { latest: "unknown", known: null },
    ]);
    // A known gap can no longer be excused by a fresh control after a long pause.
    vi.setSystemTime(Date.now() + 60_000);
    journal.set("cursor", "114");
    await poll();
    await poll();
    expect(targets.slice(-2)).toEqual(["115-wh", "1-wh"]);
    expect(rows("SELECT * FROM operator_mail")).toEqual([]);
  });
});
