import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { db } from "../src/lib/db";
import {
  amazonBackupSeconds,
  cadence,
  offers,
  sellers,
  type Plan,
  type Seller,
  type Offer,
} from "../src/lib/ps5/catalog";
import { placeByKey, targetZips } from "../src/lib/ps5/places";
import { type Rules, selected } from "../src/lib/ps5/rules";
import { type Reading, positive, sameSignal } from "../src/lib/ps5/signals";
import {
  activeRules,
  latestChecks,
  identityOf,
  standing,
  recordObservations,
  type Observation,
} from "../src/lib/ps5/store";
import { dispatchPs } from "../src/lib/ps5/delivery";
import { Archive, fetchReadings, type RequestGroup, type Result } from "./ps5Source";
import { amazonBackup } from "./amazonBackup";

type Interest = { rules: Rules; usd: Plan };
type Clock = { normal: number; fast: number; next: number; errors: number; regular: number; paid: number };
const seconds = 1000;
const groups = (shop: Seller) => offers.filter((o) => o.shop === shop);
const online = sellers.filter((s) => s !== "costco");
function jobs(shop: Seller): RequestGroup[] {
  const goods = groups(shop);
  if (shop === "gamestop") return goods.map((o) => ({ key: o.key, shop, goods: [o] }));
  if (shop === "best-buy")
    return [
      { key: shop, shop, goods: goods.filter((o) => o.model === "pro") },
      { key: "best-buy-slim", shop, goods: goods.filter((o) => o.model !== "pro") },
    ];
  return [{ key: shop, shop, goods }];
}
export const shippingJobs = online.flatMap(jobs);
const sleep = (ms: number, signal: AbortSignal) => wait(ms, undefined, { signal }).catch(() => {});
export function needsConfirmation(prev: Reading | undefined, next: Reading) {
  return positive(next.state) && (!prev || !sameSignal(prev, next) || !standing(prev, next.observed));
}
export function confirmedReadings(
  rows: Reading[],
  previous: Map<string, Reading>,
  repeat: Reading[],
  publish: boolean,
): Observation[] {
  return rows.map((row) => {
    const id = identityOf(row),
      before = previous.get(id);
    if (!needsConfirmation(before, row)) return { reading: row, confirmed: false, publish };
    const second = repeat.find((x) => identityOf(x) === id);
    if (
      second &&
      sameSignal(second, row) &&
      second.observed - row.observed >= 1000 &&
      second.observed - row.observed <= 23000
    ) {
      return { reading: second, confirmed: true, publish };
    }
    return { reading: { ...row, state: "unknown", seller: null, price: null }, confirmed: false, publish };
  });
}
export function interested(active: Interest[], o: Offer) {
  return active.some(({ rules, usd }) => o.paths.some((route) => selected(rules, o, route, "", usd)));
}
function nextInterval(prev: number, now: number, ms: number) {
  return prev + Math.max(1, 1 + Math.floor((now - prev) / ms)) * ms;
}
export function updateClock(c: Clock, at: number, normal: boolean, accelerated: boolean, result: Result) {
  if (normal) c.normal = nextInterval(c.normal, at, c.regular);
  if (accelerated) c.fast = c.fast > at ? at + c.paid : nextInterval(c.fast, at, c.paid);
  c.errors = result.ok ? 0 : c.errors + 1;
  c.next = at + (result.ok ? 1000 : Math.max(result.delay, Math.min(600000, 30000 * 2 ** Math.min(5, c.errors - 1))));
}
function clock(normal: number, regular: number, paid: number): Clock {
  return { normal, fast: normal, next: normal, errors: 0, regular, paid };
}

export async function runPS5(signal: AbortSignal, api: string) {
  const base = process.env.POKEMON_METRICS_DIR;
  if (!base) throw new Error("PS5 archive directory required");
  const archive = new Archive(join(base, "ps5"));
  const started = Date.now(),
    previous = new Map<string, Reading>();
  for (const r of await latestChecks()) if (r.valid) previous.set(identityOf(r.data), r.data);
  const alias = new Map<string, string>();
  const last = (
    await db().execute<{ key: string; value: string }>(
      sql`select key,value#>>'{}' as value from ps5_control where key like 'pickup:%'`,
    )
  ).rows;
  for (const row of last) if (/^\d{5}$/.test(row.value)) alias.set(row.key.slice(7), row.value);
  let active: Interest[] = [],
    lastActive = 0,
    prio = false;
  const clocks = new Map<string, Clock>();
  const check = async (g: RequestGroup, publish: boolean) => {
    const first = await fetchReadings(g, api, archive, signal);
    let again: Result | undefined;
    if (first.ok && !signal.aborted && first.readings.some((r) => needsConfirmation(previous.get(identityOf(r)), r))) {
      await sleep(1500, signal);
      if (!signal.aborted) again = await fetchReadings(g, api, archive, signal, true);
    }
    if (signal.aborted) return first;
    const updates = confirmedReadings(first.readings, previous, again?.readings ?? [], publish);
    if (updates.length) {
      await recordObservations(updates);
      for (const { reading: r, confirmed } of updates) {
        const id = identityOf(r);
        if (r.state !== "unknown") previous.set(id, r);
        if (confirmed) prio = true;
        if (g.zip && r.route === "pickup" && r.state !== "unknown" && alias.get(r.store) !== g.zip) {
          await db()
            .execute(sql`insert into ps5_control as c(key,value) values(${"pickup:" + r.store},to_jsonb(${g.zip}::text))
      on conflict(key)do update set value=excluded.value,updated_at=now() where c.value<>excluded.value`);
          alias.set(r.store, g.zip);
        }
      }
    }
    return again && !again.ok ? again : first;
  };
  const guarded = async (task: () => Promise<number>, key: string) => {
    while (!signal.aborted) {
      let ms = 30_000;
      try {
        ms = await task();
      } catch (error) {
        console.warn("PS5 task deferred", key, error instanceof Error ? error.name : "Error");
      }
      if (!signal.aborted) await sleep(Math.max(100, ms), signal);
    }
  };
  // Only the relevant product IDs use member cadence. National samples have
  // their own deadlines, independent of bursts and changes in subscriptions.
  async function lane(shop: Seller, index: number) {
    if (!api && shop !== "gamestop" && shop !== "playstation-direct") return;
    const queue = jobs(shop);
    queue.forEach((g, n) => {
      const slow = g.key === "best-buy-slim";
      clocks.set(
        g.key,
        clock(
          started + index * 900 + n * (shop === "gamestop" ? 5000 : 8000),
          (slow ? 600 : cadence[shop].regular) * seconds,
          (slow ? 600 : cadence[shop].paid) * seconds,
        ),
      );
    });
    let hold = 0,
      backed = false;
    if (shop === "amazon") {
      amazonBackup.plan(
        "ps5",
        queue.reduce((n, g) => n + g.goods.length, 0),
        amazonBackupSeconds * seconds,
      );
      // The daily self-test reads a listing other sellers always offer, so its list of offers is never empty.
      const goods = queue.flatMap((g) => g.goods);
      const sample = goods.find((o) => o.sku === "B0CL61F39H") ?? goods[0];
      if (sample) amazonBackup.selfTest(sample.sku, signal);
    }
    await guarded(async () => {
      const now = Date.now();
      if (shop === "amazon") {
        // One pace for every listing while the backup source answers, the usual two once the main vendor is back.
        const turned = amazonBackup.on !== backed;
        backed = amazonBackup.on;
        if (turned) hold = 0;
        const ms = backed ? amazonBackup.every(amazonBackupSeconds * seconds) : 0;
        for (const g of queue) {
          const c = clocks.get(g.key)!;
          if (turned) Object.assign(c, { normal: now, fast: now, next: now, errors: 0 });
          c.regular = ms || cadence[shop].regular * seconds;
          c.paid = ms || cadence[shop].paid * seconds;
        }
      }
      if (hold > now) return hold - now;
      if (archive.stopped(shop)) return 60000;
      const current = now - lastActive < 60000 ? active : [];
      const due = queue
        .map((g) => {
          const c = clocks.get(g.key)!,
            paid = g.goods.filter((o) => interested(current, o));
          const time = Math.max(c.next, Math.min(c.normal, paid.length ? c.fast : Infinity));
          return { g, c, paid, time };
        })
        .sort((a, b) => a.time - b.time)[0];
      if (due.time > now) return Math.min(2000, due.time - now);
      const { g, c, paid } = due,
        normal = c.normal <= now;
      const goods = normal || shop === "playstation-direct" ? g.goods : paid;
      // The backup answers one listing at a time and slowly. Each listing is read, and read again when
      // it looks in stock, on its own clock, so one slow answer cannot spoil another's second look.
      const single = backed && shop === "amazon" && goods.length > 1;
      const parts = single ? await Promise.all(goods.map((o) => check({ ...g, goods: [o] }, normal))) : [];
      const result: Result = single
        ? {
            ...parts[0],
            readings: parts.flatMap((r) => r.readings),
            ok: parts.some((r) => r.ok),
            delay: Math.max(...parts.map((r) => r.delay)),
          }
        : await check({ ...g, goods }, normal);
      if (g.key === "best-buy-slim") {
        // Best Buy has returned a catalog price with no inventory on both
        // Slim SKUs. Only enable fast checks after a usable first-party read.
        const readable =
          result.ok &&
          result.readings.some((r) => r.route === "shipping" && ["sold-out", "available", "low"].includes(r.state));
        if (readable || c.errors >= 2 || result.ok) {
          c.regular = (readable ? cadence[shop].regular : 600) * seconds;
          c.paid = (readable ? cadence[shop].paid : 600) * seconds;
        }
      }
      updateClock(c, now, normal, !!paid.length, result);
      if (!result.ok && [0, 401, 402, 403, 429, 500, 502, 503].includes(result.status))
        hold = Math.max(c.next, Date.now() + 30000);
      return 500;
    }, shop);
  }
  const localDue = new Map<string, number>();
  let sweepAt = started + 15000,
    cursor = archive.cursor(),
    fails = 0;
  const scan = async () => {
    const now = Date.now();
    if (!api || !targetZips.length || archive.stopped("target")) return 60000;
    const main = clocks.get("target");
    // No ZIP fan-out during upstream trouble. The national lane is the probe.
    if (
      !main ||
      main.errors > 0 ||
      !previous.has("target:93620188:shipping:") ||
      now - previous.get("target:93620188:shipping:")!.observed > 120000
    )
      return 30000;
    const local = active.filter((x) => x.usd === 8 && now - lastActive < 60000);
    const ids = [...new Set(local.flatMap((m) => m.rules.stores))].filter((k) => k.startsWith("target-"));
    const places = ids.map((k) => placeByKey.get(k)).filter((p) => !!p && p.pickup);
    const chosen = places
      .filter((p) => p !== undefined && now >= (localDue.get(p.id) ?? 0))
      .sort((a, b) => (localDue.get(a!.id) ?? 0) - (localDue.get(b!.id) ?? 0))[0];
    if (!chosen && sweepAt > now) return Math.min(2000, sweepAt - now);
    const zip = chosen ? (alias.get(chosen.id) ?? chosen.zip) : targetZips[cursor % targetZips.length];
    const goods = groups("target").filter(
      (o) => !chosen || local.some((m) => selected(m.rules, o, "pickup", chosen.id, 8)),
    );
    if (chosen) localDue.set(chosen.id, now + 60000);
    if (!goods.length) return 750;
    const r = await check(
      { key: chosen ? "pickup-watch" : "pickup-sweep", shop: "target", goods, zip, store: chosen?.id, localOnly: true },
      !chosen,
    );
    if (!chosen) {
      cursor = (cursor + 1) % targetZips.length;
      archive.move(cursor);
      sweepAt = now + Math.max(7000, Math.ceil(14400000 / targetZips.length));
    }
    fails = r.ok ? 0 : fails + 1;
    return fails ? Math.max(r.delay, Math.min(600000, 30000 * 2 ** Math.min(5, fails - 1))) : 500;
  };
  let pruned = 0;
  try {
    await Promise.all([
      ...online.map(lane),
      guarded(async () => {
        active = await activeRules();
        lastActive = Date.now();
        return 15000;
      }, "members"),
      guarded(async () => {
        if (!active.length && !prio) return 2500;
        prio = false;
        return (await dispatchPs()) ? 100 : 1250;
      }, "notifications"),
      guarded(scan, "pickup"),
      guarded(async () => {
        const now = Date.now();
        if (now - pruned >= 3600000) {
          archive.prune(now);
          pruned = now;
          await db().execute(sql`delete from ps5_delivery where until_at<now()-interval '7 days'`);
        }
        await db()
          .execute(sql`insert into ps5_control(key,value) values('worker',${JSON.stringify({ started, cursor, places: targetZips.length })}::jsonb)
         on conflict(key)do update set value=excluded.value,updated_at=now()`);
        return 30000;
      }, "heartbeat"),
    ]);
  } finally {
    archive.db.close();
  }
}
export async function servePS5(signal: AbortSignal, api: string) {
  while (!signal.aborted) {
    try {
      await runPS5(signal, api);
    } catch {
      console.error("PS5 feed paused");
    }
    if (!signal.aborted) await sleep(30000, signal);
  }
}
