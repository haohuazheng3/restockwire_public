import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { sendOperatorNote } from "./pokemonOperator";
import { listings } from "../src/lib/pokemon/catalog";
import { costcoOnlineMs, costcoQueueMs, costcoWarehouseSweepMs, normalMs as publicSampleMs } from "../src/lib/pokemon/cadence";
import { type Check, CostcoJournal, type Lane } from "./costcoJournal";
import {
  parseOnline,
  parseWarehouse,
  parseQueue,
  parseDirectory,
  onlineRequest,
  warehouseRequest,
  queueRequest,
  directoryRequest,
  type Warehouse,
} from "./costcoProtocol";
import { BadReading, CostcoTransport, RetryLane, onlineGate } from "./costcoTransport";
import { flushWarehouse, warehousePublisher, type WarehouseSink, type WarehouseNotice } from "./costcoPublish";

import { publishQueues, type QueueSink } from "./costcoQueue";

export const costcoListings = listings.filter((l) => l.store === "costco");
const known = new Map(costcoListings.map((l) => [l.sku, l]));
const yes = (s: string) => s === "INSTOCK" || s === "LOWSTOCK";
const controlOnline = "2022357",
  controlLocal = "1511996";
const routeNames: Lane[] = ["online", "warehouse", "queue"];
function ids(config: string | undefined, fallback: string[], control: string) {
  const list = config == null ? fallback : config.split(",").map((x) => x.trim());
  if (
    !list.length ||
    list.includes(control) ||
    list.length !== new Set(list).size ||
    list.some((s) => !/^[1-9]\d{0,11}$/.test(s))
  )
    throw new Error("inventory configuration");
  return list;
}

export function online(t: CostcoTransport, items: string[], client: string) {
  let i = 0;
  // Always rotate through the control and every SKU, independent of membership.
  const slots = [controlOnline, ...items];
  const spacing = Math.ceil(costcoOnlineMs / slots.length);
  if (!client || spacing < 1800 || items.length > 6) throw new Error("online configuration");
  // The previous worker exposed its last verified online check for each item.
  // Retain that boundary on upgrade, before the new journal keys exist.
  for (const sku of items) {
    const stamp = "online-public-start-" + sku;
    if (t.journal.get(stamp) != null) continue;
    const row = t.journal.db.prepare(
      "SELECT known_at FROM readings WHERE lane='online' AND sku=? AND warehouse='847'",
    ).get(sku);
    if (row?.known_at) t.journal.set(stamp, String(row.known_at));
  }
  const step = async () => {
    const sku = slots[i];
    let publicStart: number | null = null;
    const get = (confirm: boolean) => {
      const observation = { sku, state: "unknown", control: sku === controlOnline, confirm, publicSample: false };
      return t.read(
        sku,
        onlineRequest(sku, client),
        spacing,
        (body, at, start) => {
          const value = parseOnline(body, sku);
          observation.state = value;
          if (sku === controlOnline) {
            if (value !== "available") throw new BadReading("online control not available");
            return "recorded";
          }
          if (value === "unknown") throw new BadReading("missing availability");
          if (value === "invalid" && t.journal.recovery("online"))
            throw new BadReading("invalid online probe");
          const stamp = "online-public-start-" + sku;
          if (!confirm && start - Number(t.journal.get(stamp) ?? 0) >= publicSampleMs)
            publicStart = start;
          // A confirmation belongs to the original request, even when the
          // second response crosses the next regular deadline.
          const result = t.journal.observe(
            { lane: "online", sku, warehouse: "847", at, body, result: value, detail: value, publicStart },
            confirm,
          );
          if (result !== "verify" && !t.journal.observingOnline() && (value === "available" || value === "unavailable")) {
            if (publicStart !== null) t.journal.set(stamp, String(publicStart));
            // Even intermediate accepted readings can enter the delayed history.
            observation.publicSample = true;
          }
          return result;
        },
        (body, at) => {
          if (sku === controlOnline) return;
          const invalid = observation.state === "invalid";
          t.journal.observe({
            lane: "online", sku, warehouse: "847", at, body,
            result: invalid ? "invalid" : "unknown", detail: invalid ? "invalid" : "error",
          });
        },
        [observation],
      );
    };
    if ((await get(false)) === "verify") {
      t.confirmIn();
      await get(true);
    }
    i = (i + 1) % slots.length;
  };
  return async () => {
    if (!t.journal.recovery("online")) return step();
    // Use the normal serial rotation, including confirmation and validation.
    // Never resume partway through a test after a failure or process restart.
    return t.retest(async () => {
      i = 0;
      for (let n = 0; n < 2 * slots.length; n++) await step();
    });
  };
}

export function warehouses(t: CostcoTransport, items: string[], client: string) {
  if (!client || items.length > 49) throw new Error("warehouse configuration");
  const skus = [...items, controlLocal],
    j = t.journal;
  let stores: Warehouse[] = JSON.parse(j.get("stores") || "[]");
  let guard = j.get("check-reference") === "1";
  const step = async (probeId?: string) => {
    if (!stores.length || Date.now() - Number(j.get("stores-at") || 0) > 86400000) {
      stores = await t.read("directory", directoryRequest(), 1900, (body, at) => {
        const updated = parseDirectory(body);
        if (
          updated.length < 600 ||
          updated.length > 800 ||
          updated.length < stores.length * 0.95 ||
          !updated.some((x) => x.id === "1")
        )
          throw new BadReading("incomplete store directory");
        j.set("stores", JSON.stringify(updated));
        j.set("stores-at", String(at));
        return updated;
      });
      if (!probeId) return;
    }
    const cursor = Number(j.get("cursor") || 0) % stores.length;
    const id = probeId ?? (guard ? "1" : stores[cursor].id);
    const every = Math.ceil(costcoWarehouseSweepMs / stores.length);
    const get = (verify?: Set<string>) => {
      const observations = skus.map((sku) => ({
        sku, control: sku === controlLocal, confirm: !!verify?.has(sku), state: "unknown", detail: "unknown",
      }));
      return t.read(
        id,
        warehouseRequest(id, skus, client),
        every,
        (body, at) => {
          const stock = parseWarehouse(body, id, skus);
          const control = stock.get(controlLocal);
          // A specific warehouse can lack even a popular product. Verify an empty
          // response against the designated control location before trusting it.
          if (id === "1" && (!control || control === "unknown"))
            throw new BadReading("missing reference warehouse control");
          const absent = !control || control === "unknown";
          for (const item of observations) {
            const detail = stock.get(item.sku) ?? "unknown";
            item.detail = absent ? "control missing" : detail;
            item.state = absent || detail === "unknown" ? "unknown" : yes(detail) ? "available" : "unavailable";
          }
          // Archive the test but never publish a test reading, move the
          // warehouse cursor, or notify on a change that occurred offline.
          if (probeId) return { toVerify: new Set<string>(), needsReference: absent };
          // Some locations repeatedly omit both items. Do not spend an extra
          // #1 request every sweep for these if another control just worked.
          // A new disappearance, interrupted check or stale control still gets
          // an independent reference check before we proceed.
          const recurringGap =
            absent &&
            !verify &&
            at - Number(j.get("warehouse-control-at") || 0) < 30000 &&
            !!j.db
              .prepare(
                "SELECT 1 FROM readings WHERE lane='warehouse' AND warehouse=? AND sku=? AND detail='control missing'",
              )
              .get(id, items[0]);
          if (!absent) j.set("warehouse-control-at", String(at));
          const toVerify = new Set<string>();
          for (const sku of items) {
            if (verify && !verify.has(sku)) continue;
            const detail = stock.get(sku) || "unknown";
            const result = absent || detail === "unknown" ? "unknown" : yes(detail) ? "available" : "unavailable";
            const request: Check = {
              lane: "warehouse",
              sku,
              warehouse: id,
              at,
              body,
              result,
              detail: absent ? "control missing" : detail,
            };
            if (j.observe(request, !!verify) === "verify") toVerify.add(sku);
          }
          return { toVerify, needsReference: absent && !recurringGap };
        },
        (body, at) => {
          if (probeId) return;
          for (const sku of items)
            j.observe({ lane: "warehouse", sku, warehouse: id, at, body, result: "unknown", detail: "error" });
        },
        observations,
      );
    };
    const { toVerify, needsReference } = await get();
    if (probeId) return needsReference;
    let missing = needsReference;
    if (toVerify.size) {
      t.confirmIn();
      missing = (await get(toVerify)).needsReference;
    }
    if (!guard) j.set("cursor", String((cursor + 1) % stores.length));
    if (guard !== missing) j.set("check-reference", missing ? "1" : "0");
    guard = missing;
  };
  return async () => {
    if (!j.recovery("warehouse")) {
      await step();
      return;
    }
    return t.retest(async (target) => {
      await step("1");
      const cursor = Number(j.get("cursor") || 0) % stores.length;
      const id = stores.some((store) => store.id === target) ? target : stores[cursor].id;
      // Some stores have no record even for the control SKU. Confirm against
      // #1 again in this case; leave that store unknown on the normal sweep.
      if (await step(id)) await step("1");
    });
  };
}
export function queue(t: CostcoTransport) {
  return async () =>
    t.read(
      "config",
      queueRequest(),
      costcoQueueMs,
      (body, at) => {
        const { hash, count } = parseQueue(body);
        t.journal.queue(hash, count, body, at);
      },
      (body, at, unexpectedBody) => {
        // A schema change still deserves review, but it counts as a failed read.
        if (unexpectedBody) t.journal.queue(createHash("sha256").update(body).digest("hex"), null, body, at);
      },
    );
}

// No catch-up bursts. Only the lane that failed waits for its own next slot.
// An administrative stop persists across process restarts. No automatic unlock.
async function lane(l: Lane, j: CostcoJournal, signal: AbortSignal, extra: string[] = []) {
  try {
    if (j.halted(l)) {
      if (l === "online") onlineGate.halted = true;
      j.logHalt(l);
      return;
    }
    const t = new CostcoTransport(l, j, signal);
    const run =
      l === "online"
        ? online(
            t,
            ids(process.env.COSTCO_ONLINE_SKUS, [...known.keys()], controlOnline),
            process.env.COSTCO_ONLINE_CLIENT || "",
          )
        : l === "warehouse"
          ? warehouses(
              t,
              [...new Set([...ids(process.env.COSTCO_WAREHOUSE_SKUS, ["2007495"], controlLocal), ...extra])],
              process.env.COSTCO_WAREHOUSE_CLIENT || "",
            )
          : queue(t);
    while (!signal.aborted && !j.halted(l)) {
      try {
        await run();
      } catch (e) {
        if (!(e instanceof RetryLane)) throw e;
      }
    }
  } catch {
    if (!signal.aborted) {
      console.error("pokemon costco", l, "internal error; halted");
      j.stop(l, "worker configuration or journal error");
    }
  }
}

export async function operator(j: CostcoJournal) {
  const job = j.db
    .prepare(
      `SELECT id,topic,message FROM operator_mail WHERE sent IS NULL
      ORDER BY CASE WHEN topic LIKE '%-halt-%' THEN 0 WHEN topic LIKE 'queue-%' THEN 1 ELSE 2 END, id LIMIT 1`,
    )
    .get();
  if (!job) return;
  await sendOperatorNote(String(job.topic), String(job.message));
  j.db.prepare("UPDATE operator_mail SET sent=? WHERE id=?").run(Date.now(), job.id);
}

type Sink = (sku: string, at: number, available: boolean, restocked: boolean, publicStart: number | null) => Promise<void>;
export async function flush(j: CostcoJournal, sink: Sink) {
  for (let i = 0; i < 20; i++) {
    if (j.observingOnline()) return;
    const job = j.db.prepare("SELECT * FROM online_outbox ORDER BY id LIMIT 1").get();
    if (!job) return;
    // After a database outage never replay a sold-out batch as buyable, even
    // briefly. A later confirmed cycle has its own out-of-stock observation.
    const superseded =
      job.available &&
      j.db.prepare("SELECT 1 FROM online_outbox WHERE sku=? AND available=0 AND id>? LIMIT 1").get(job.sku, job.id);
    if (known.has(String(job.sku)) && !superseded && Number(job.at) > Number(j.get("online-restored-at") ?? 0)) {
      const current =
        !!job.restocked &&
        !j.halted("online") &&
        Date.now() - Number(job.at) < 90000 &&
        !!j.db
          .prepare("SELECT 1 FROM readings WHERE lane='online' AND sku=? AND known='available' AND latest='available'")
          .get(job.sku);
      await sink(String(job.sku), Number(job.at), !!job.available, current,
        job.public_start == null ? null : Number(job.public_start));
    }
    j.db.prepare("DELETE FROM online_outbox WHERE id=?").run(job.id);
  }
}

export type WarehouseExtension = { skus: string[]; project: (journal: CostcoJournal) => () => Promise<void> };
export async function runCostco(signal: AbortSignal, sink: Sink, warehouseSink: WarehouseSink, notice?: WarehouseNotice, queueSink?: QueueSink, extra?: WarehouseExtension) {
  const path = process.env.POKEMON_METRICS_DIR;
  if (!path) throw new Error("No persistent monitor directory");
  const j = new CostcoJournal(join(path, "costco"));
  const first = join(j.root, "queue-first.js.txt");
  if (!j.halted("queue") && !j.get("queue-hash") && existsSync(first)) {
    try {
      const body = readFileSync(first, "utf8"),
        parsed = parseQueue(body);
      j.atomic(() => j.queue(parsed.hash, parsed.count, body, Date.now()));
    } catch {
      j.stop("queue", "invalid local queue baseline");
    }
  }
  const run = async (fn: () => Promise<void>, ms: number, kind: string) => {
    while (!signal.aborted) {
      let delay = ms;
      try {
        await fn();
      } catch {
        console.error("pokemon costco", kind, "unavailable");
        delay = 30000;
      }
      await sleep(delay, undefined, { signal }).catch(() => {});
    }
  };
  try {
    await Promise.allSettled([
      ...routeNames.map((l) => lane(l, j, signal, extra?.skus)),
      run(() => operator(j), 2000, "operator"),
      run(() => flush(j, sink), 300, "stock sync"),
      run(warehousePublisher(j, warehouseSink), 20000, "warehouse sync"),
      ...(extra ? [run(extra.project(j), 5000, "warehouse extension")] : []),
      ...(notice ? [run(() => flushWarehouse(j, warehouseSink, notice), 750, "warehouse alert")] : []),
      ...(queueSink ? [run(() => publishQueues(j, queueSink), 2000, "queue alert")] : []),
    ]);
  } finally {
    j.db.close();
  }
}
