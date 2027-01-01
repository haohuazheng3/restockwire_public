import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { db } from "../src/lib/db";
import { cadence, foundersCadence, isPlan, models, sellers, type Plan, type Seller } from "../src/lib/gpu/catalog";
import { offers, read, type Offer } from "../src/lib/gpu/listings";
import type { Rules } from "../src/lib/gpu/rules";
import { selected } from "../src/lib/gpu/match";
import { type Reading, positive, sameSignal } from "../src/lib/gpu/signals";
import {
  activeRules,
  latestChecks,
  identityOf,
  recent,
  recordObservations,
  type Observation,
} from "../src/lib/gpu/store";
import { dispatchGpu } from "../src/lib/gpu/delivery";
import { Archive, direct, fetchReadings, type RequestGroup, type Result } from "./gpuSource";

type Interest = { rules: Rules; usd: Plan };
type Clock = { normal: number; fast: number; next: number; errors: number; regular: number; paid: number };
const seconds = 1000;
/** One request per retailer and card. The stores read directly answer for every card in one request. */
export function jobs(shop: Seller): RequestGroup[] {
  const goods = offers.filter((o) => o.shop === shop && read(o));
  if (direct(shop)) return [{ key: shop, shop, goods }];
  const own = shop === "best-buy";
  const out: RequestGroup[] = models
    .map((m) => ({ key: shop + "-" + m, shop, goods: goods.filter((o) => o.model === m && !(own && o.founders)) }))
    .filter((g) => g.goods.length);
  const first = goods.filter((o) => own && o.founders);
  if (first.length) out.push({ key: shop + "-founders", shop, goods: first, founders: true });
  return out;
}
export const allJobs = sellers.flatMap(jobs);
const sleep = (ms: number, signal: AbortSignal) => wait(ms, undefined, { signal }).catch(() => {});
export function needsConfirmation(prev: Reading | undefined, next: Reading) {
  return positive(next.state) && (!prev || !sameSignal(prev, next) || !recent(prev, next.observed));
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
  return active.some(({ rules, usd }) => isPlan(usd) && o.paths.some((route) => selected(rules, o, route, "")));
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

export async function runGPU(signal: AbortSignal, api: string) {
  const base = process.env.POKEMON_METRICS_DIR;
  if (!base) throw new Error("graphics card archive directory required");
  const archive = new Archive(join(base, "gpu"));
  const started = Date.now(),
    previous = new Map<string, Reading>();
  for (const r of await latestChecks()) if (r.valid) previous.set(identityOf(r.data), r.data);
  let active: Interest[] = [],
    lastActive = 0,
    prio = false;
  const clocks = new Map<string, Clock>(),
    seen = new Set<string>();
  const check = async (g: RequestGroup, publish: boolean) => {
    const first = await fetchReadings(g, api, archive, signal);
    if (!seen.has(g.key)) {
      // One line per lane after a start: enough to see that a retailer answers in the expected shape.
      seen.add(g.key);
      const count = (s: string) => first.readings.filter((r) => r.route === "shipping" && r.state === s).length;
      console.log(
        "gpu lane",
        g.key,
        "status",
        first.status,
        "asked",
        g.goods.length,
        "in-stock",
        count("available") + count("low"),
        "sold-out",
        count("sold-out"),
        "marketplace",
        count("marketplace"),
        "unknown",
        count("unknown"),
        "lag-ms",
        first.lag,
      );
    }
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
        if (r.state !== "unknown") previous.set(identityOf(r), r);
        if (confirmed) prio = true;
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
        console.warn("gpu task deferred", key, error instanceof Error ? error.name : "Error");
      }
      if (!signal.aborted) await sleep(Math.max(100, ms), signal);
    }
  };
  // Only the listings of a card a member picked run at member cadence. The public samples keep their own
  // deadlines, independent of bursts and changes in subscriptions.
  async function lane(shop: Seller, index: number) {
    if (!api && !direct(shop)) return;
    const queue = jobs(shop);
    queue.forEach((g, n) => {
      const pace = g.founders ? foundersCadence : cadence[shop];
      clocks.set(g.key, clock(started + 4000 + index * 2500 + n * 9000, pace.regular * seconds, pace.paid * seconds));
    });
    let hold = 0;
    await guarded(async () => {
      const now = Date.now();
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
      const goods = normal || direct(shop) ? g.goods : paid;
      const result = await check({ ...g, goods }, normal);
      updateClock(c, now, normal, !!paid.length, result);
      if (!result.ok && [0, 401, 402, 403, 429, 500, 502, 503].includes(result.status))
        hold = Math.max(c.next, Date.now() + 30000);
      return 500;
    }, shop);
  }
  let pruned = 0;
  try {
    await Promise.all([
      ...sellers.map(lane),
      guarded(async () => {
        active = await activeRules();
        lastActive = Date.now();
        return 15000;
      }, "members"),
      guarded(async () => {
        if (!active.length && !prio) return 2500;
        prio = false;
        return (await dispatchGpu()) ? 100 : 1250;
      }, "notifications"),
      guarded(async () => {
        const now = Date.now();
        if (now - pruned >= 3600000) {
          archive.prune(now);
          pruned = now;
          await db().execute(sql`delete from gpu_delivery where until_at<now()-interval '7 days'`);
        }
        await db()
          .execute(sql`insert into gpu_control(key,value) values('worker',${JSON.stringify({ started, listings: offers.length })}::jsonb)
         on conflict(key)do update set value=excluded.value,updated_at=now()`);
        return 30000;
      }, "heartbeat"),
    ]);
  } finally {
    archive.db.close();
  }
}
export async function serveGPU(signal: AbortSignal, api: string) {
  while (!signal.aborted) {
    try {
      await runGPU(signal, api);
    } catch {
      console.error("graphics card feed paused");
    }
    if (!signal.aborted) await sleep(30000, signal);
  }
}
