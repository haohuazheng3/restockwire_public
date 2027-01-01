import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CostcoJournal } from "../poller/costcoJournal";
import { parseQueue } from "../poller/costcoProtocol";
import { confirmQueue, publishQueues, type QueueSink } from "../poller/costcoQueue";

const sku = "2007495", at = Date.parse("2026-12-20T20:00:00Z");
let j: CostcoJournal;
const sink = vi.fn<QueueSink>();

function sample(end: number, config = '{"integrations":[{}]}', error: string | null = null) {
  const { hash, count } = parseQueue(config);
  j.log({ lane: "queue", key: "config", start: end - 220, ms: 220, status: 200, retry: null, kpsdk: null, error });
  if (!error) j.queue(hash, count, config, end);
  return hash;
}
function pair(body?: string) {
  sample(at - 31000, body);
  return sample(at - 1000, body);
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: at });
  j = new CostcoJournal(mkdtempSync(join(tmpdir(), "queue-")));
  sink.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
  j.db.close();
  rmSync(j.root, { recursive: true, force: true });
});

describe("Costco witnessed waiting room", () => {
  it("never dispatches on config alone, only after a SKU-specific operator confirmation", async () => {
    const hash = pair();
    await publishQueues(j, sink);
    expect(sink).not.toHaveBeenCalled();
    expect(() => confirmQueue(j, "2022357", hash)).toThrow();
    expect(() => confirmQueue(j, sku, "a".repeat(64))).toThrow();
    confirmQueue(j, sku, hash);
    await publishQueues(j, sink);
    await publishQueues(j, sink);
    expect(sink).toHaveBeenCalledExactlyOnceWith(sku, at, true);
    expect(() => confirmQueue(j, sku, hash)).toThrow();
    sample(at + 29000, '{"integrations":[]}');
    vi.setSystemTime(at + 30000);
    await publishQueues(j, sink);
    expect(sink).toHaveBeenLastCalledWith(sku, at, false);
    expect(() => confirmQueue(j, sku, hash)).toThrow();
  });

  it.each(["empty","stale","one read","failed","paused","recovery","corrupt"])("rejects %s configurations", (mode) => {
    const hash = mode === "one read" ? sample(at - 1000) : pair(mode === "empty" ? '{"integrations":[]}' : undefined);
    if (mode === "stale") vi.setSystemTime(at + 55000);
    if (mode === "failed") sample(at, undefined, "bad");
    if (mode === "paused") j.stop("queue", "manual");
    if (mode === "recovery") j.scheduleRecovery("queue", "config", at, "temporary", at + 60000);
    if (mode === "corrupt") j.db.exec("update configs set body='{}'");
    expect(() => confirmQueue(j, sku, hash)).toThrow();
  });

  it("does not replay expired approvals after downtime", async () => {
    confirmQueue(j, sku, pair());
    sink.mockRejectedValueOnce(new Error("offline"));
    await expect(publishQueues(j, sink)).rejects.toThrow();
    vi.setSystemTime(at + 70000);
    await publishQueues(j, sink);
    expect(sink).toHaveBeenCalledOnce();
  });
});
