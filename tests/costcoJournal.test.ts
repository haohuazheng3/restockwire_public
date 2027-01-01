import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CostcoJournal, type Check } from "../poller/costcoJournal";

const start = Date.UTC(2026, 11, 17);
const sku = "2007495";
let root: string;
let journal: CostcoJournal;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "costco-journal-"));
  journal = new CostcoJournal(root);
});
afterEach(() => {
  journal.db.close();
  rmSync(root, { recursive: true, force: true });
});

function reboot() {
  journal.db.close();
  journal = new CostcoJournal(root);
}
function rows(sql: string) {
  return journal.db.prepare(sql).all();
}
function check(ms: number, result: Check["result"], extra: Partial<Check> = {}): Check {
  return {
    lane: "online",
    sku,
    warehouse: "847",
    at: start + ms,
    body: JSON.stringify({ itemNumber: sku, result }),
    result,
    detail: result,
    ...extra,
  };
}
function record(x: Check, confirmed = false) {
  return journal.atomic(() => journal.observe(x, confirmed));
}
function queue(hash: string, count: number, body: string, ms: number) {
  journal.atomic(() => journal.queue(hash, count, body, start + ms));
}

describe("Costco stock journal", () => {
  it("upgrades pending online jobs without treating legacy or accelerated observations as public", () => {
    journal.db.exec("ALTER TABLE online_outbox DROP COLUMN public_start");
    journal.db.prepare("INSERT INTO online_outbox(sku,at,available,restocked) VALUES(?,?,0,0)").run(sku, start);
    reboot();
    record(check(15000, "unavailable", { publicStart: null }));
    record(check(30200, "unavailable", { publicStart: start + 30000 }));
    reboot();
    expect(rows("SELECT public_start FROM online_outbox ORDER BY id").map(r => r.public_start))
      .toEqual([null, null, start + 30000]);
  });
  it("keeps invalid and unknown separate and never announces a first known value", () => {
    record(check(0, "unknown"));
    record(check(12000, "invalid", { detail: "No Data Found" }));
    record(check(24000, "invalid", { detail: "No Data Found" }));
    expect(rows("SELECT latest,known,known_at FROM readings")).toEqual([
      { latest: "invalid", known: null, known_at: null },
    ]);
    expect(rows("SELECT new FROM changes ORDER BY detected")).toEqual([{ new: "unknown" }, { new: "invalid" }]);
    expect(rows("SELECT topic FROM operator_mail")).toEqual([{ topic: "invalid-" + sku + "-" + (start + 12000) }]);
    expect(rows("SELECT * FROM online_outbox")).toHaveLength(0);
    expect(record(check(36000, "available"))).toBe("recorded");
    expect(rows("SELECT available,restocked FROM online_outbox")).toEqual([{ available: 1, restocked: 0 }]);
  });

  it("keeps the last known value through a failed confirmation, invalid response and reboot", () => {
    record(check(0, "unavailable"));
    expect(record(check(12000, "available"))).toBe("verify");
    record(check(13500, "unknown"), true);
    record(check(43500, "invalid"));
    reboot();
    expect(record(check(55500, "available"))).toBe("verify");
    expect(rows("SELECT latest,known,known_at FROM readings")).toEqual([
      { latest: "pending", known: "unavailable", known_at: start },
    ]);
    expect(rows("SELECT available,restocked FROM online_outbox")).toEqual([{ available: 0, restocked: 0 }]);
    record(check(57000, "unavailable"), true);
    expect(rows("SELECT * FROM online_outbox WHERE restocked=1")).toHaveLength(0);
    expect(record(check(69000, "available"))).toBe("verify");
  });

  it("publishes one restock per confirmed cycle and ignores replays or older observations", () => {
    record(check(0, "unavailable"));
    expect(record(check(12000, "available"))).toBe("verify");
    const positive = check(13500, "available", { body: '{"isAvailable":true,"itemNumber":"2007495"}' });
    expect(record(positive, true)).toBe("restocked");
    reboot();
    expect(record(positive, true)).toBe("recorded");
    record(check(13000, "unavailable"));
    expect(rows("SELECT * FROM online_outbox")).toHaveLength(2);
    expect(rows("SELECT sku,warehouse,detected,old,new,raw FROM changes WHERE new='available'")).toEqual([
      { sku, warehouse: "847", detected: positive.at, old: "pending", new: "available", raw: positive.body },
    ]);
    record(check(24000, "unknown"));
    record(check(36000, "available"));
    record(check(48000, "unavailable"));
    expect(record(check(60000, "available"))).toBe("verify");
    expect(record(check(61500, "available"), true)).toBe("restocked");
    expect(rows("SELECT at FROM online_outbox WHERE restocked=1 ORDER BY id")).toEqual([
      { at: positive.at },
      { at: start + 61500 },
    ]);
    expect(rows("SELECT * FROM operator_mail")).toHaveLength(0);
  });

  it("isolates warehouses and sends confirmed low stock only to the operator", () => {
    const store = { lane: "warehouse", warehouse: "1", detail: "LOWSTOCK" } as const;
    record(check(0, "unavailable", { ...store, detail: "NOSTOCK" }));
    record(check(0, "available", { ...store, warehouse: "454" }));
    record(check(1200000, "unknown", { ...store, detail: "missing" }));
    expect(record(check(2400000, "available", store))).toBe("verify");
    expect(rows("SELECT * FROM operator_mail")).toHaveLength(0);
    const positive = check(2401500, "available", store);
    expect(record(positive, true)).toBe("restocked");
    reboot();
    record(positive, true);
    record(check(3600000, "available", { ...store, detail: "INSTOCK" }));
    expect(rows("SELECT topic FROM operator_mail")).toEqual([{ topic: "warehouse-" + sku + "-1-" + positive.at }]);
    expect(rows("SELECT * FROM online_outbox")).toHaveLength(0);
  });

  it("saves complete queue configs and deduplicates unchanged hashes across reboot", () => {
    const empty = '{"integrations":[]}';
    const active = '{"integrations":[{"name":"one"}]}';
    queue("a", 0, empty, 0);
    expect(rows("SELECT * FROM operator_mail")).toHaveLength(0);
    queue("b", 0, empty + " ", 30000);
    queue("c", 1, active, 60000);
    reboot();
    queue("c", 1, active, 90000);
    queue("a", 0, empty, 120000);
    expect(rows("SELECT hash,integrations,body FROM configs ORDER BY at")).toEqual([
      { hash: "a", integrations: 0, body: empty },
      { hash: "b", integrations: 0, body: empty + " " },
      { hash: "c", integrations: 1, body: active },
      { hash: "a", integrations: 0, body: empty },
    ]);
    expect(rows("SELECT topic FROM operator_mail")).toHaveLength(3);
    expect(rows("SELECT * FROM online_outbox")).toHaveLength(0);
  });

  it("alerts the operator once if the first config already has integrations", () => {
    queue("a", 1, '{"integrations":[{}]}', 0);
    queue("a", 1, '{"integrations":[{}]}', 30000);
    expect(rows("SELECT topic FROM operator_mail")).toEqual([{ topic: "queue-" + start }]);
  });

  it("logs response metadata and retains only the affected lane's stop marker and one alert", () => {
    journal.atomic(() => {
      journal.log({ lane: "online", key: sku, start, ms: 180, status: 429, retry: "120", kpsdk: "1", error: "limit" });
      journal.stop("online", "HTTP 429");
    });
    reboot();
    expect(journal.halted("online")).toBe(true);
    expect(journal.halted("warehouse")).toBe(false);
    expect(journal.halted("queue")).toBe(false);
    journal.atomic(() => journal.logHalt("online"));
    expect(rows("SELECT topic FROM operator_mail")).toHaveLength(1);
    expect(rows("SELECT * FROM requests")).toEqual([
      { start, lane: "online", target: sku, ms: 180, status: 429, retry_after: "120", x_kpsdk_r: "1", error: "limit" },
    ]);
  });

  it("rolls back readings, changes, outbox and operator notes together on error", () => {
    expect(() =>
      journal.atomic(() => {
        journal.observe(check(0, "unavailable"));
        journal.queue("a", 1, '{"integrations":[{}]}', start);
        throw new Error("interrupted");
      }),
    ).toThrow("interrupted");
    reboot();
    for (const table of ["readings", "changes", "online_outbox", "configs", "operator_mail", "kv"]) {
      expect(rows("SELECT * FROM " + table)).toHaveLength(0);
    }
  });
});
