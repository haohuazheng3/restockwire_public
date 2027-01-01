import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { curlOnline } from "../poller/costcoCurl";
import { flush, online, queue, warehouses } from "../poller/costcoDirect";
import { CostcoJournal, type Lane } from "../poller/costcoJournal";
import { CostcoTransport, RetryLane } from "../poller/costcoTransport";
import { archivePoll } from "../poller/pokemonArchive";
import { warehousePublisher } from "../poller/costcoPublish";

vi.mock("../poller/costcoCurl", () => ({ curlOnline: vi.fn() }));
vi.mock("../poller/pokemonArchive", () => ({ archivePoll: vi.fn() }));

const start = Date.parse("2026-12-24T07:50:00Z");
const control = "2022357";
const skus = ["2007497", "2007501", "2007493", "2007495", "2007498"];
const slots = [control, ...skus];
const local = "2007495";
const http = vi.fn<typeof fetch>();
const curl = vi.mocked(curlOnline);
let j: CostcoJournal;
let inStock: Set<string>;

function sku(url: string) {
  return new URL(url).searchParams.get("itemNumber")!;
}
function response(status: number, body = "", retry?: string) {
  return { status, body, headers: new Headers(retry ? { "retry-after": retry } : {}) };
}
function stock(url: string) {
  const itemNumber = sku(url);
  const isAvailable = inStock.has(itemNumber);
  return response(200, JSON.stringify({ itemNumber, isAvailable, inventoryFlag: isAvailable ? "1" : "0", errorParam: {} }));
}
function warehouse(id: string, withControl = true) {
  const row = (itemNumber: string, availability: string) => ({
    itemNumber, programTypes: { inWarehouse: { fulfillmentCenter: id + "-wh", availability } },
  });
  return Response.json(withControl ? [row(local, "NOSTOCK"), row("1511996", "INSTOCK")] : [row(local, "INSTOCK")]);
}
function transport(lane: Lane, signal = new AbortController().signal) {
  const t = new CostcoTransport(lane, j, signal);
  vi.spyOn(t, "wait").mockImplementation(async (ms) => {
    signal.throwIfAborted();
    if (ms > 0) vi.setSystemTime(Date.now() + ms);
  });
  return t;
}
function onlinePoll() {
  return online(transport("online"), skus, "local-test");
}
function storePoll() {
  return warehouses(transport("warehouse"), [local], "local-test");
}
function restart() {
  j.db.close();
  j = new CostcoJournal(j.root);
}
function attempts(lane: Lane) {
  return j.db.prepare("SELECT target,start,status,error FROM requests WHERE lane=? ORDER BY rowid").all(lane);
}
async function fail(poll: () => Promise<void>) {
  await expect(poll()).rejects.toBeInstanceOf(RetryLane);
}
async function outage(poll: () => Promise<void>) {
  curl.mockResolvedValueOnce(response(404)).mockResolvedValueOnce(response(404));
  await fail(poll);
  await fail(poll);
  expect(j.recovery("online")).toMatchObject({ step: 0 });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: start });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.stubGlobal("fetch", http.mockReset());
  vi.mocked(archivePoll).mockClear();
  inStock = new Set([control]);
  curl.mockReset().mockImplementation(async (url) => stock(url));
  j = new CostcoJournal(mkdtempSync(join(tmpdir(), "costco-recovery-")));
  j.set("stores", JSON.stringify(Array.from({ length: 660 }, (_, i) => ({ id: i === 487 ? "1222" : String(i + 1) }))));
  j.set("stores-at", String(start));
  j.set("cursor", "487");
});
afterEach(() => {
  j.db.close();
  rmSync(j.root, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Costco inventory self-recovery", () => {
  it("retests the control and all products twice after the two 2007501 errors, then resumes at 15s with private probes", async () => {
    const poll = onlinePoll();
    await poll();
    await poll();
    await outage(poll);
    expect(j.recovery("online")).toEqual({ target: "2007501", since: start + 35000, step: 0 });
    expect(j.observingOnline()).toBe(true);
    expect(j.halted("online")).toBe(false);
    const sink = vi.fn();
    await flush(j, sink);
    expect(sink).not.toHaveBeenCalled();
    restart();
    const resumed = onlinePoll();
    await resumed();
    const probes = attempts("online").slice(4);
    expect(probes.map(r => r.target)).toEqual([...slots, ...slots]);
    expect(probes.map(r => r.start)).toEqual(probes.map((_, i) => start + 95000 + i * 2500));
    const recorded = vi.mocked(archivePoll).mock.calls.filter(([p]) => p.retest);
    expect(recorded).toHaveLength(12);
    expect(recorded.every(([p]) => p.items.every(item => item.publicSample === false))).toBe(true);
    expect(j.recovery("online")).toBeUndefined();
    expect(j.observingOnline()).toBe(false);
    expect(j.get("online-errors")).toBe("0");
    await flush(j, sink);
    expect(sink).not.toHaveBeenCalled();
    for (let i = 0; i < slots.length * 3; i++) await resumed();
    await flush(j, sink);
    for (const id of skus) {
      const jobs = sink.mock.calls.filter(([k]) => k === id);
      const first = jobs[0][1];
      expect(jobs.map(([, at, , restock, pub]) => [at - first, restock, pub === null ? null : pub - first]))
        .toEqual([[0, false, 0], [15000, false, null], [30000, false, 30000]]);
    }
    expect(j.db.prepare("SELECT topic FROM operator_mail ORDER BY id").all().map(r => r.topic)).toEqual([
      "online-retry-" + (start + 35000), "online-restored-" + (start + 35000),
    ]);
    expect(http).not.toHaveBeenCalled();
  });

  it("backs off indefinitely, including a restart and partial successful rounds, then requires two whole valid rounds", async () => {
    let poll = onlinePoll();
    await outage(poll);
    for (const minutes of [1, 2, 5, 10, 15, 15, 15, 15]) {
      const before = Date.now();
      restart();
      poll = onlinePoll();
      curl.mockImplementationOnce(async url => stock(url)).mockResolvedValueOnce(response(504));
      await fail(poll);
      expect(attempts("online").at(-2)).toMatchObject({ start: before + minutes * 60000, target: control });
      expect(j.recovery("online")).toBeDefined();
      expect(j.db.prepare("SELECT count(*) n FROM operator_mail").get()?.n).toBe(1);
    }
    const before = Date.now();
    await poll();
    expect(attempts("online").at(-12)?.start).toBe(before + 900000);
    expect(j.recovery("online")).toBeUndefined();
    expect(j.db.prepare("SELECT count(*) n FROM online_outbox").get()?.n).toBe(0);
  });

  it("observes Retry-After even if longer than the cap and honors an existing manual observation flag", async () => {
    const poll = onlinePoll();
    writeFileSync(join(j.root, "online.observe"), "");
    await outage(poll);
    curl.mockResolvedValueOnce(response(503, "maintenance", "2100"));
    await fail(poll);
    const deadline = Date.now() + 2_100_000;
    restart();
    const restarted = onlinePoll();
    await restarted();
    expect(attempts("online").at(-12)?.start).toBe(deadline);
    expect(j.observingOnline()).toBe(true);
    expect(j.recovery("online")).toBeUndefined();
    await restarted();
    await restarted();
    expect(j.db.prepare("SELECT * FROM online_outbox").all()).toEqual([]);
  });

  it("does not replay a restock from the test but still confirms and delivers the next batch exactly once", async () => {
    const poll = onlinePoll();
    const sink = vi.fn();
    for (let i = 0; i < slots.length; i++) await poll();
    await flush(j, sink);
    await outage(poll);
    inStock.add(skus[0]);
    await poll();
    for (let i = 0; i < slots.length; i++) await poll();
    await flush(j, sink);
    expect(sink.mock.calls.filter(c => c[3])).toHaveLength(0);
    inStock.delete(skus[0]);
    for (let i = 0; i < slots.length; i++) await poll();
    inStock.add(skus[0]);
    for (let i = 0; i < slots.length * 2; i++) await poll();
    await flush(j, sink);
    expect(sink.mock.calls.filter(c => c[3]).map(c => c[0])).toEqual([skus[0]]);
  });

  it.each([401, 403, 429, 200, 503])("never auto-clears a block during a probe (%s)", async status => {
    const poll = onlinePoll();
    await outage(poll);
    curl.mockResolvedValueOnce(response(status, status === 200 || status === 503 ? "Verify you are human" : ""));
    await fail(poll);
    expect(j.halted("online")).toBe(true);
    vi.setSystemTime(Date.now() + 3 * 86400000);
    restart();
    await fail(onlinePoll());
    expect(curl).toHaveBeenCalledTimes(3);
    expect(j.halted("warehouse")).toBe(false);
    expect(j.db.prepare("SELECT topic FROM operator_mail WHERE topic LIKE '%-halt-%'").all()).toHaveLength(1);
  });

  it("keeps false controls and invalid products out of the public feed and retries with the same client", async () => {
    const poll = onlinePoll();
    await outage(poll);
    inStock.clear();
    await fail(poll);
    inStock.add(control);
    curl.mockImplementationOnce(async url => stock(url)).mockResolvedValueOnce(
      response(200, JSON.stringify({ errorParam: { Reason: "No Data Found" } })),
    );
    await fail(poll);
    expect(j.db.prepare("SELECT latest,known FROM readings WHERE sku=?").get(skus[0]))
      .toEqual({ latest: "invalid", known: null });
    expect(j.recovery("online")?.step).toBe(2);
    expect(j.db.prepare("SELECT * FROM online_outbox").all()).toEqual([]);
    await poll();
    expect(j.recovery("online")).toBeUndefined();
    expect(curl.mock.calls.every(([url]) => new URL(url).searchParams.get("clientId") === "local-test")).toBe(true);
  });
});

async function storeOutage() {
  const poll = storePoll();
  http.mockImplementationOnce(async () => {
    vi.setSystemTime(Date.now() + 18000);
    throw new DOMException("timed out", "TimeoutError");
  }).mockResolvedValueOnce(new Response("unavailable", { status: 504 }));
  await fail(poll);
  await fail(poll);
  expect(attempts("warehouse").map(r => [r.target, r.start, r.error])).toEqual([
    ["1222", start, "timeout"], ["1222", start + 48000, "HTTP 504"],
  ]);
  expect(j.recovery("warehouse")).toEqual({ since: start + 48000, target: "1222", step: 0 });
}

describe("Costco warehouse self-recovery", () => {
  it("checks #1 and the failed warehouse before resuming the unchanged cursor; neither test is published", async () => {
    await storeOutage();
    restart();
    const poll = storePoll();
    http.mockResolvedValueOnce(warehouse("1")).mockResolvedValueOnce(warehouse("1222"));
    await poll();
    expect(attempts("warehouse").slice(2).map(r => [r.target, r.start])).toEqual([
      ["1", start + 108000], ["1222", start + 108000 + 1819],
    ]);
    expect(j.recovery("warehouse")).toBeUndefined();
    expect(j.get("cursor")).toBe("487");
    expect(j.db.prepare("SELECT warehouse,latest,known FROM readings").all())
      .toEqual([{ warehouse: "1222", latest: "unknown", known: null }]);
    http.mockResolvedValueOnce(warehouse("1222")).mockResolvedValueOnce(warehouse("489"));
    await poll();
    await poll();
    expect(j.get("cursor")).toBe("489");
    expect(attempts("warehouse").slice(-2).map(r => r.target)).toEqual(["1222", "489"]);
    expect(j.db.prepare("SELECT latest,known FROM readings WHERE warehouse='1222'").get())
      .toEqual({ latest: "unavailable", known: "unavailable" });
    expect(curl).not.toHaveBeenCalled();
  });

  it("keeps both the original target and backoff through bad controls and a second outage at the failed store", async () => {
    await storeOutage();
    const poll = storePoll();
    http.mockResolvedValueOnce(warehouse("1", false));
    await fail(poll);
    expect(j.recovery("warehouse")).toMatchObject({ step: 1, target: "1222" });
    const controlFailure = Date.now();
    http.mockResolvedValueOnce(warehouse("1")).mockResolvedValueOnce(new Response("", { status: 502 }));
    await fail(poll);
    expect(attempts("warehouse").at(-2)?.start).toBe(controlFailure + 120000);
    expect(j.recovery("warehouse")).toMatchObject({ step: 2, target: "1222" });
    const storeFailure = Date.now();
    http.mockResolvedValueOnce(warehouse("1")).mockResolvedValueOnce(warehouse("1222"));
    await poll();
    expect(attempts("warehouse").at(-2)?.start).toBe(storeFailure + 300000);
    expect(j.recovery("warehouse")).toBeUndefined();
    expect(j.db.prepare("SELECT topic FROM operator_mail").all()).toHaveLength(2);
  });

  it("leaves a missing store record unknown after a good reference without blocking the rest of the sweep", async () => {
    await storeOutage();
    const poll = storePoll();
    http.mockResolvedValueOnce(warehouse("1"))
      .mockResolvedValueOnce(warehouse("1222", false)).mockResolvedValueOnce(warehouse("1"));
    await poll();
    expect(attempts("warehouse").slice(2).map(r => r.target)).toEqual(["1", "1222", "1"]);
    expect(j.recovery("warehouse")).toBeUndefined();
    http.mockResolvedValueOnce(warehouse("1222", false)).mockResolvedValueOnce(warehouse("1"))
      .mockResolvedValueOnce(warehouse("489"));
    await poll();
    await poll();
    await poll();
    expect(j.get("cursor")).toBe("489");
    expect(j.db.prepare("SELECT latest,known FROM readings WHERE warehouse='1222'").get())
      .toEqual({ latest: "unknown", known: null });
  });

  it("temporarily withholds warehouse claims and respects manual stops even during a pending test", async () => {
    j.observe({ lane: "warehouse", sku: local, warehouse: "1", at: start - 1000, body: "prior",
      result: "available", detail: "INSTOCK" });
    await storeOutage();
    const publish = vi.fn();
    await warehousePublisher(j, publish)();
    expect(JSON.stringify(publish.mock.calls)).not.toContain("INSTOCK");
    expect(JSON.stringify(publish.mock.calls)).toContain("UNKNOWN");
    j.stop("warehouse", "manual stop");
    vi.setSystemTime(start + 86400000);
    restart();
    await fail(storePoll());
    expect(http).toHaveBeenCalledTimes(2);
    expect(j.halted("warehouse")).toBe(true);
    await onlinePoll()();
    expect(curl).toHaveBeenCalledTimes(1);
  });

  it("stops on a challenge during warehouse recovery and leaves the queue cadence unchanged", async () => {
    await storeOutage();
    const poll = storePoll();
    http.mockResolvedValueOnce(warehouse("1")).mockResolvedValueOnce(new Response("captcha", { status: 503 }));
    await fail(poll);
    expect(j.halted("warehouse")).toBe(true);
    expect(j.halted("queue")).toBe(false);
    const signal = queue(transport("queue"));
    http.mockImplementation(async () => new Response('window.config = {"integrations":[]}'));
    await signal();
    await signal();
    const config = attempts("queue");
    expect(Number(config[1].start) - Number(config[0].start)).toBe(30000);
    expect(j.db.prepare("SELECT * FROM online_outbox").all()).toEqual([]);
  });
});
