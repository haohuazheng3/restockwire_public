import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listings } from "@/lib/pokemon/catalog";
import { CostcoJournal, type Observation } from "../poller/costcoJournal";
import { operator, flush } from "../poller/costcoDirect";

const send = vi.hoisted(() => vi.fn());
vi.mock("resend", () => ({
  Resend: class {
    emails = { send };
  },
}));

let j: CostcoJournal;
const sku = "2007495";
const owner = "operator@example.com";
function approveOwner(address = owner) {
  writeFileSync(join(j.root, "pokemon-owner.sha256"), createHash("sha256").update(address.toLowerCase()).digest("hex"));
}
beforeEach(() => {
  j = new CostcoJournal(mkdtempSync(join(tmpdir(), "costco-replay-")));
  vi.stubEnv("CREDENTIALS_DIRECTORY", j.root);
  vi.stubEnv("RESEND_API_KEY", "local");
  vi.stubEnv("COSTCO_OPERATOR", owner);
  vi.stubEnv("ALERTS_FROM", "alerts@example.com");
  send.mockReset().mockResolvedValue({ data: { id: "local" } });
});
afterEach(() => {
  j.db.close();
  rmSync(j.root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

function record(at: number, result: Observation, confirmed = false) {
  j.observe({ lane: "online", sku, warehouse: "847", at, body: result, detail: result, result }, confirmed);
}
function cycle(at: number) {
  record(at, "unavailable");
  record(at + 13000, "available");
  record(at + 14500, "available", true);
}

describe("Costco notification recovery", () => {
  it("keeps invalid items and retests separate from stock alerts for every Costco listing", async () => {
    const items = listings.filter(l => l.store === "costco");
    const sink = vi.fn();
    const observe = (result: Observation, at: number) => {
      for (const l of items)
        j.observe({ lane: "online", sku: l.sku, warehouse: "847", at, result, detail: result, body: result });
    };
    const at = Date.now() - 45000;
    observe("available", at);
    await flush(j, sink);
    expect(sink).toHaveBeenCalledTimes(items.length);
    sink.mockClear();
    observe("invalid", at + 5000);
    j.scheduleRecovery("online", sku, at + 10000, "HTTP 503", 0);
    observe("unknown", at + 15000);
    observe("available", at + 25000);
    await flush(j, sink);
    expect(sink).not.toHaveBeenCalled();
    j.finishRecovery("online");
    observe("available", Date.now() + 1);
    await flush(j, sink);
    expect(sink).toHaveBeenCalledTimes(items.length);
    for (const args of sink.mock.calls) expect(args[3]).toBe(false);
    expect(j.db.prepare("select topic from operator_mail where sent is null").all()).toHaveLength(items.length + 2);
    expect(send).not.toHaveBeenCalled();
  });

  it("retries a database outage without publishing superseded stock", async () => {
    const at = Date.now() - 40000;
    cycle(at);
    const sink = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    await expect(flush(j, sink)).rejects.toThrow("offline");
    cycle(at + 20000);
    await flush(j, sink);
    await flush(j, sink);
    expect(sink.mock.calls.filter((args) => args[2])).toEqual([[sku, at + 34500, true, true, null]]);
    expect(j.db.prepare("SELECT 1 FROM online_outbox").get()).toBeUndefined();
  });
  it.each(["expired", "stopped", "unknown"])("does not notify after a gap: %s", async (reason) => {
    const at = Date.now() - (reason === "expired" ? 110000 : 22000);
    cycle(at);
    if (reason === "stopped") j.stop("online", "HTTP 429");
    if (reason === "unknown") record(at + 16000, "unknown");
    const sink = vi.fn();
    await flush(j, sink);
    expect(sink.mock.calls.some((args) => args[3])).toBe(false);
  });
  it.each(["", "member@example.com", "operator@example.com,member@example.com",
    "operator@example.com;member@example.com", "operator@example.com\r\nBcc: member@example.com",
    "Operator <operator@example.com>"])("keeps a misaddressed incident internal (%j)", async recipient => {
    // Even a matching digest cannot authorize a list or a header.
    approveOwner(recipient === "member@example.com" ? owner : recipient);
    vi.stubEnv("COSTCO_OPERATOR", recipient);
    j.stop("queue", "HTTP 403");
    await expect(operator(j)).rejects.toThrow("operator channel");
    expect(send).not.toHaveBeenCalled();
    expect(j.db.prepare("select count(*) as n from operator_mail where sent is null").get()).toEqual({ n: 1 });
  });
  it("never falls back to a member or a sender address when the owner credential is missing or invalid", async () => {
    j.stop("warehouse", "HTTP 429");
    await expect(operator(j)).rejects.toThrow("operator channel");
    writeFileSync(join(j.root, "pokemon-owner.sha256"), "bad");
    await expect(operator(j)).rejects.toThrow("operator channel");
    expect(send).not.toHaveBeenCalled();
    approveOwner();
    await operator(j);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0].to).toBe(owner);
  });
  it("sends failure and recovery notices only to the independently verified owner", async () => {
    approveOwner();
    for (const lane of ["online", "warehouse"] as const) {
      j.scheduleRecovery(lane, sku, Date.now(), "HTTP 504", 0);
      j.finishRecovery(lane);
    }
    j.stop("queue", "HTTP 403");
    for (let i = 0; i < 6; i++) await operator(j);
    expect(send).toHaveBeenCalledTimes(5);
    for (const [message] of send.mock.calls) {
      expect(message.to).toBe(owner);
      expect(message.cc).toBeUndefined();
      expect(message.bcc).toBeUndefined();
    }
  });
  it("sends the emergency stop before stock notes and preserves unsent mail on errors", async () => {
    approveOwner();
    j.note("warehouse-stock", "internal note");
    j.stop("online", "HTTP 429");
    send.mockResolvedValueOnce({ error: "offline" }).mockResolvedValue({ data: { id: "local" } });
    await expect(operator(j)).rejects.toThrow("operator notification failed");
    await operator(j);
    await operator(j);
    expect(send.mock.calls.map(([message]) => message.subject)).toEqual([
      "RestockWire · Costco online halt",
      "RestockWire · Costco online halt",
      "RestockWire · Costco warehouse stock",
    ]);
    expect(send.mock.calls[0][1].idempotencyKey).toBe(send.mock.calls[1][1].idempotencyKey);
  });
});
