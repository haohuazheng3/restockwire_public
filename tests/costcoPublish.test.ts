import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CostcoJournal } from "../poller/costcoJournal";
import { flushWarehouse, saveWarehouseReadings, warehousePublisher, type WarehouseSink } from "../poller/costcoPublish";
import { warehouseItem, warehouseKey, warehouseReadings } from "../src/lib/pokemon/costcoReadings";

const { execute, hasDatabase } = vi.hoisted(() => ({ execute: vi.fn(), hasDatabase: vi.fn() }));
vi.mock("../src/lib/db", () => ({ db: () => ({ execute }), hasDatabase }));

const now = Date.parse("2026-12-22T17:00:00Z");
const ids = Array.from({ length: 660 }, (_, i) => String(i + 1));
const key = (id: string) => warehouseKey(id)!;
const sku = "2007495";
let j: CostcoJournal;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now });
  execute.mockReset();
  hasDatabase.mockReturnValue(true);
  j = new CostcoJournal(mkdtempSync(join(tmpdir(), "warehouse-publish-")));
  j.set("stores", JSON.stringify(ids.map((id) => ({ id }))));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  j.db.close();
  rmSync(j.root, { recursive: true, force: true });
});

function read(warehouse: string, detail: string, at = now, confirmed = false) {
  return j.observe(
    {
      warehouse,
      sku,
      at,
      detail,
      lane: "warehouse",
      body: "private response",
      result:
        detail === "NOSTOCK" ? "unavailable" : detail === "LOWSTOCK" || detail === "INSTOCK" ? "available" : "unknown",
    },
    confirmed,
  );
}

describe("Costco warehouse publication", () => {
  it("sends only a confirmed 2007495 warehouse reading and never alters alerts", async () => {
    expect(warehouseItem).toBe(sku);
    const sink = vi.fn<WarehouseSink>().mockResolvedValue(undefined);
    const publish = warehousePublisher(j, sink);
    read("1", "LOWSTOCK");
    j.observe({
      lane: "online",
      sku,
      warehouse: "847",
      at: now,
      body: "raw",
      detail: "available",
      result: "available",
    });
    j.observe({
      lane: "warehouse",
      sku: "1511996",
      warehouse: "1",
      at: now,
      body: "raw",
      detail: "INSTOCK",
      result: "available",
    });
    j.queue("hash", 1, "private signal", now);
    await publish();
    await publish();
    expect(sink).toHaveBeenCalledExactlyOnceWith({
      [key("1")]: { warehouse: "1", sku, checkedAt: new Date(now).toISOString(), status: "LOWSTOCK" },
    });
    expect(j.db.prepare("select topic from operator_mail").all()).toEqual([{ topic: "queue-" + now }]);
    expect(j.db.prepare("select sku from online_outbox").all()).toEqual([{ sku }]);
  });

  it("starts with a bounded baseline and only sends stores whose observation changed", async () => {
    const sink = vi.fn<WarehouseSink>().mockResolvedValue(undefined);
    const publish = warehousePublisher(j, sink);
    j.atomic(() => ids.forEach((id) => read(id, "NOSTOCK", now - 1000)));
    await publish();
    expect(sink.mock.calls.map(([batch]) => Object.keys(batch).length)).toEqual([100, 100, 100, 100, 100, 100, 60]);
    sink.mockClear();
    await publish();
    expect(sink).not.toHaveBeenCalled();
    read("3", "NOSTOCK");
    await publish();
    expect(sink).toHaveBeenCalledExactlyOnceWith({
      [key("3")]: { warehouse: "3", sku, status: "NOSTOCK", checkedAt: new Date(now).toISOString() },
    });
  });

  it("withholds pending restocks and discards a superseded write after a database outage", async () => {
    const sink = vi.fn<WarehouseSink>().mockResolvedValue(undefined);
    const publish = warehousePublisher(j, sink);
    read("1", "NOSTOCK", now - 5000);
    expect(read("1", "INSTOCK", now - 3500)).toBe("verify");
    await publish();
    expect(sink.mock.calls[0][0][key("1")].status).toBe("UNKNOWN");
    read("1", "INSTOCK", now - 2000, true);
    sink.mockRejectedValueOnce(new Error("connection failed"));
    await expect(publish()).rejects.toThrow("connection failed");
    expect(sink.mock.calls[1][0][key("1")].status).toBe("INSTOCK");
    read("1", "control missing");
    await publish();
    expect(sink.mock.calls[2][0][key("1")].status).toBe("UNKNOWN");
  });

  it("suppresses inconsistent, aged, removed and halted warehouse readings", async () => {
    const sink = vi.fn<WarehouseSink>().mockResolvedValue(undefined);
    const publish = warehousePublisher(j, sink);
    read("1", "NOSTOCK");
    read("2", "INSTOCK", now - 1_800_001);
    read("3", "INSTOCK");
    read("4", "INSTOCK");
    read("700", "LOWSTOCK");
    j.db.exec(
      "update readings set detail='NOSTOCK' where warehouse='3'; update readings set known_at=0 where warehouse='4'",
    );
    await publish();
    expect(sink.mock.calls[0][0][key("1")].status).toBe("NOSTOCK");
    for (const id of ["2", "3", "4", "700"]) expect(sink.mock.calls[0][0][key(id)].status).toBe("UNKNOWN");
    j.stop("warehouse", "halted");
    await publish();
    expect(sink.mock.calls[1][0][key("1")].status).toBe("UNKNOWN");
  });

  it("writes through the existing state table with a bound JSON payload and monotonic timestamps", async () => {
    read("454", "INSTOCK");
    await warehousePublisher(j, saveWarehouseReadings)();
    const q = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
    expect(q.sql).toContain("insert into public.poller_state");
    expect(q.sql).toContain("current_state.updated_at <= excluded.updated_at");
    expect(q.params).toHaveLength(1);
    expect(JSON.parse(String(q.params[0]))).toEqual({
      [key("454")]: { warehouse: "454", sku, status: "INSTOCK", checkedAt: new Date(now).toISOString() },
    });
  });
});

describe("warehouseReadings", () => {
  it.each([1, 10, 660])("retrieves %i stores with a single array parameter", async (count) => {
    const requested = ids.slice(0, count);
    const checkedAt = new Date(now).toISOString();
    execute.mockResolvedValueOnce({
      rows: requested.map((warehouse) => ({
        key: key(warehouse),
        value: { warehouse, sku, status: "LOWSTOCK", checkedAt },
      })),
    });
    const readings = await warehouseReadings([...requested, "1", "cluster", "1:x"]);
    expect(execute).toHaveBeenCalledTimes(1);
    const q = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
    expect(q.params).toEqual([requested.map(key)]);
    expect(readings.size).toBe(count);
    expect(readings.get("1")).toEqual({ status: "LOWSTOCK", checkedAt });
  });

  it("never maps stale, malformed, mismatched or absent observations to a stock claim", async () => {
    const row = (id: string, patch: Record<string, unknown>) => ({
      key: key(id),
      value: { sku, warehouse: id, status: "INSTOCK", checkedAt: new Date(now).toISOString(), ...patch },
    });
    execute.mockResolvedValueOnce({
      rows: [
        row("1", { sku: "1511996" }),
        row("2", { warehouse: "1" }),
        row("3", { checkedAt: "invalid" }),
        row("4", { checkedAt: new Date(now + 1).toISOString() }),
        row("5", { status: "unavailable" }),
        row("6", { checkedAt: new Date(now - 1_800_001).toISOString() }),
        row("99", {}),
      ],
    });
    const readings = await warehouseReadings(ids.slice(0, 7));
    expect(readings.size).toBe(7);
    for (const reading of readings.values()) expect(reading.status).toBe("UNKNOWN");
  });

  it("falls back to unknown without a working connection", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const unknown = { status: "UNKNOWN", checkedAt: null };
    hasDatabase.mockReturnValueOnce(false);
    expect((await warehouseReadings(["454"])).get("454")).toEqual(unknown);
    expect((await warehouseReadings([])).size).toBe(0);
    expect(execute).not.toHaveBeenCalled();
    execute.mockRejectedValueOnce(new Error("DB down"));
    expect((await warehouseReadings(["454"])).get("454")).toEqual(unknown);
  });
});

describe("Costco warehouse restock outbox", () => {
  const sink = vi.fn<WarehouseSink>();
  const notify = vi.fn<(id: string, at: number) => Promise<void>>();
  beforeEach(() => { sink.mockReset().mockResolvedValue(undefined); notify.mockReset().mockResolvedValue(undefined); });

  function confirm(age = 1200000, gap = 1500) {
    read("1", "NOSTOCK", now - age);
    expect(read("1", "LOWSTOCK", now - gap)).toBe("verify");
    expect(read("1", "INSTOCK", now, true)).toBe("restocked");
  }

  it("publishes and dispatches only a fresh two-read return, once", async () => {
    confirm();
    await flushWarehouse(j, sink, notify);
    await flushWarehouse(j, sink, notify);
    expect(sink).toHaveBeenCalledWith({ [key("1")]: expect.objectContaining({ status: "INSTOCK" }) });
    expect(notify).toHaveBeenCalledExactlyOnceWith("1", now);
  });

  it("retains a failed write for retry without notifying first", async () => {
    confirm();
    sink.mockRejectedValueOnce(new Error("temporary database fault"));
    await expect(flushWarehouse(j, sink, notify)).rejects.toThrow();
    expect(notify).not.toHaveBeenCalled();
    await flushWarehouse(j, sink, notify);
    expect(notify).toHaveBeenCalledOnce();
  });

  it.each(["baseline", "pending", "reverted", "stale", "delayed", "quick", "long gap", "stopped", "interrupted"])(
    "doesn't alert on a %s reading", async (mode) => {
      if (mode === "baseline") read("1", "INSTOCK");
      else if (mode === "pending") { read("1", "NOSTOCK", now - 1200000); read("1", "INSTOCK"); }
      else confirm(mode === "long gap" ? 1801000 : undefined, mode === "delayed" ? 23000 : mode === "quick" ? 600 : undefined);
      if (mode === "reverted") read("1", "NOSTOCK", now + 500);
      if (mode === "stale") vi.setSystemTime(now + 60000);
      if (mode === "stopped") j.stop("warehouse", "paused");
      if (mode === "interrupted") sink.mockImplementationOnce(async () => { j.stop("warehouse", "paused"); });
      await flushWarehouse(j, sink, notify);
      expect(notify).not.toHaveBeenCalled();
      expect(j.db.prepare("select * from warehouse_outbox").all()).toHaveLength(0);
    });
});
