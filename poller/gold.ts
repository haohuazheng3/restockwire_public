import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { db } from "../src/lib/db";
import { type Group, publicDelay } from "../src/lib/gold/catalog";
import { type Listing, listings } from "../src/lib/gold/listings";
import type { Reading, State } from "../src/lib/gold/signals";
import { activeRules, latestChecks, publish, recordObservations } from "../src/lib/gold/store";
import { dispatchGold } from "../src/lib/gold/delivery";
import { onlineGate } from "./costcoTransport";
import { Journal, priceClient, prices, stock } from "./goldSource";

// The Costco gold loop. One stock request every three seconds, through the curl call of the Costco online lane
// and behind it: a gold request never starts within a second of one of that lane's, and gold waits whenever that
// lane is held or halted. Listings Costco is selling or repricing rotate continuously, the rest are asked once
// in thirty minutes. Prices come from one product request every five minutes, and at once when a listing turns
// available. A refusal or a challenge holds the loop for thirty minutes and halves its rate from then on.
export const spacing = 3000;
export const dormantEvery = 30 * 60_000;
export const priceEvery = 5 * 60_000;
export const hotFor = 45 * 86400_000;
export const movedFor = 14 * 86400_000;
export const priceFresh = 30 * 60_000;
export const priceBatchSize = 50;
const quiet = 1000;

export type Track = {
  /** The last reading with a state. */
  last?: Reading;
  asked: number;
  price: number | null;
  priceAt: number;
  moved: number;
  seen: number;
};
export const track = (): Track => ({ asked: 0, price: null, priceAt: 0, moved: 0, seen: 0 });
/**
 * In the continuous rotation: Costco sells it now, sold it in the last 45 days, has been repricing it, or a member
 * picked its group.
 */
export function isHot(l: Listing, t: Track, now: number, picked?: ReadonlySet<Group>) {
  return (
    l.seed ||
    !!picked?.has(l.group) ||
    t.last?.state === "available" ||
    (t.seen > 0 && now - t.seen < hotFor) ||
    (t.moved > 0 && now - t.moved < movedFor)
  );
}
const oldest = (xs: Listing[], tracks: Map<string, Track>) =>
  xs.reduce<Listing | undefined>((a, b) => (!a || tracks.get(b.key)!.asked < tracks.get(a.key)!.asked ? b : a), undefined);
/** The listing to ask about in this slot: the hot one waiting longest, and in every few slots a resting one that is due. */
export function pick(
  all: Listing[],
  tracks: Map<string, Track>,
  now: number,
  slot: number,
  picked?: ReadonlySet<Group>,
) {
  const hot: Listing[] = [],
    rest: Listing[] = [];
  for (const l of all) (isHot(l, tracks.get(l.key)!, now, picked) ? hot : rest).push(l);
  const every = Math.max(2, Math.floor(dormantEvery / spacing / Math.max(1, rest.length)));
  const due = oldest(
    rest.filter((l) => now - tracks.get(l.key)!.asked >= dormantEvery),
    tracks,
  );
  if (due && (!hot.length || slot % every === every - 1)) return due;
  return oldest(hot, tracks) ?? due;
}
/** The item numbers of one price request: the hot listings, filled up with the resting ones in turn. */
export function priceBatch(
  all: Listing[],
  tracks: Map<string, Track>,
  now: number,
  turn: number,
  picked?: ReadonlySet<Group>,
) {
  const hot: Listing[] = [],
    rest: Listing[] = [];
  for (const l of all) (isHot(l, tracks.get(l.key)!, now, picked) ? hot : rest).push(l);
  const take = (xs: Listing[], n: number) =>
    xs.length <= n ? xs : Array.from({ length: n }, (_, i) => xs[(turn * n + i) % xs.length]);
  const first = take(hot, priceBatchSize);
  return [...first, ...take(rest, priceBatchSize - first.length)];
}
const sleep = (ms: number, signal: AbortSignal) => wait(ms, undefined, { signal }).catch(() => {});

export async function runGold(signal: AbortSignal) {
  const base = process.env.POKEMON_METRICS_DIR,
    client = process.env.COSTCO_ONLINE_CLIENT?.trim() || "";
  if (!base) throw new Error("gold archive directory required");
  if (!client) {
    console.log("gold lane idle: no Costco online setting");
    await sleep(3600_000, signal);
    return;
  }
  const dir = join(base, "gold");
  const journal = new Journal(dir);
  const pricing = priceClient(client);
  const started = Date.now();
  const tracks = new Map<string, Track>(listings.map((l) => [l.key, track()]));
  for (const row of await latestChecks()) {
    const t = tracks.get(row.data.key);
    if (!t) continue;
    t.last = row.data;
    t.price = row.data.price;
    t.moved = row.data.moved || 0;
    t.seen = row.data.seen || 0;
  }
  let factor = Math.max(1, Number(journal.get("factor")) || 1),
    hold = Number(journal.get("hold")) || 0,
    priceHold = Number(journal.get("price-hold")) || 0,
    next = started + 4000,
    prio = false,
    active = 0,
    firstPass = false,
    stopChecked = 0,
    stop = false;
  const tally = { stock: 0, errors: 0, blocked: 0, price: 0, priceErrors: 0, since: started };
  const queue: Reading[] = [];
  /** The groups members picked. Their listings stay in the continuous rotation. */
  const picked = new Set<Group>();
  const stopped = () => {
    const now = Date.now();
    if (now - stopChecked > 10_000) {
      stopChecked = now;
      stop = existsSync(join(dir, "stop"));
    }
    return stop;
  };
  const block = (lane: "stock" | "price", status: number, retry: number) => {
    tally.blocked++;
    const until = Date.now() + Math.max(retry, lane === "stock" ? 30 * 60_000 : 60 * 60_000);
    if (lane === "stock") {
      factor = Math.min(16, factor * 2);
      hold = until;
      journal.set("factor", String(factor));
      journal.set("hold", String(hold));
    }
    // A refusal on either request holds the price request too.
    priceHold = Math.max(priceHold, until);
    journal.set("price-hold", String(priceHold));
    console.warn("gold lane held", lane, "status", status, "stock requests now every", (spacing * factor) / 1000, "s");
  };
  /** Waits for this loop's own slot and for a quiet moment on the endpoint it shares. */
  const turn = async () => {
    while (!signal.aborted) {
      const now = Date.now();
      if (stopped() || onlineGate.halted) {
        await sleep(30_000, signal);
        continue;
      }
      const until = Math.max(next, hold, onlineGate.held, onlineGate.last + quiet);
      if (until <= now) return;
      await sleep(Math.min(until - now, 5000), signal);
    }
  };
  const setPrices = (found: Map<string, number>, at: number) => {
    for (const [sku, cents] of found) {
      const t = tracks.get("costco:" + sku);
      if (!t) continue;
      if (t.price !== null && t.price !== cents) {
        t.moved = at;
        journal.change(at, "costco:" + sku, "price " + t.price, "price", cents, "");
      }
      t.price = cents;
      t.priceAt = at;
    }
  };
  const ask = async (l: Listing) => {
    next = Date.now() + spacing * factor;
    tally.stock++;
    const a = await stock(l, client, journal, signal);
    if (a.blocked) block("stock", a.status, a.retry);
    else if (!a.ok) tally.errors++;
    return a;
  };
  async function stockLane() {
    let slot = 0,
      errors = 0;
    while (!signal.aborted) {
      await turn();
      if (signal.aborted) break;
      const l = pick(listings, tracks, Date.now(), slot++, picked);
      if (!l) {
        await sleep(5000, signal);
        continue;
      }
      const t = tracks.get(l.key)!;
      t.asked = Date.now();
      try {
        const first = await ask(l);
        if (signal.aborted) break;
        if (first.blocked) continue;
        if (!first.ok) {
          errors++;
          hold = Math.max(hold, Date.now() + Math.min(600_000, 30_000 * 2 ** Math.min(5, errors - 1)));
          continue;
        }
        errors = 0;
        let state: State = first.state,
          observed = Date.now(),
          confirmed = false;
        const before = t.last;
        // A listing that turns available is asked about a second time before it counts.
        if (state === "available" && before?.state !== "available") {
          await sleep(1500, signal);
          await turn();
          if (signal.aborted) break;
          const second = await ask(l);
          if (second.blocked) continue;
          if (second.ok && second.state === "available") {
            confirmed = !!before;
            observed = Date.now();
            // The alert carries the price of this minute, not the one of the last round.
            if (confirmed && priceHold <= Date.now()) {
              tally.price++;
              const p = await prices([l.sku], pricing.id, journal, signal);
              if (p.blocked) block("price", p.status, 0);
              else if (p.ok) setPrices(p.prices, Date.now());
              else tally.priceErrors++;
            }
          } else state = "unknown";
        }
        const price = t.priceAt && observed - t.priceAt < priceFresh ? t.price : null;
        if (state === "available") t.seen = observed;
        const reading: Reading = {
          key: l.key,
          state,
          price,
          observed,
          hot: isHot(l, t, observed, picked),
          moved: t.moved,
          seen: t.seen,
        };
        const dropped =
          state === "available" &&
          before?.state === "available" &&
          price !== null &&
          before.price !== null &&
          price < before.price;
        await recordObservations([{ reading, confirmed: confirmed || dropped }]);
        if (state !== "unknown") {
          if (before && before.state !== state) journal.change(observed, l.key, before.state, state, price, "");
          t.last = reading;
          queue.push(reading);
        }
        if (confirmed || dropped) prio = true;
        if (!firstPass && [...tracks.values()].every((x) => x.asked > 0)) {
          firstPass = true;
          const count = (s: State) => [...tracks.values()].filter((x) => x.last?.state === s).length;
          console.log(
            "gold lane first pass asked",
            listings.length,
            "in-stock",
            count("available"),
            "sold-out",
            count("sold-out"),
            "not-listed",
            count("unavailable"),
            "no-answer",
            [...tracks.values()].filter((x) => !x.last).length,
            "rotating",
            listings.filter((x) => isHot(x, tracks.get(x.key)!, observed, picked)).length,
          );
        }
      } catch (error) {
        if (signal.aborted) break;
        console.warn("gold reading deferred", error instanceof Error ? error.name : "Error");
        await sleep(5000, signal);
      }
    }
  }
  async function priceLane() {
    let round = 0,
      errors = 0,
      said = false;
    while (!signal.aborted) {
      const now = Date.now();
      if (stopped() || priceHold > now) {
        await sleep(stopped() ? 60_000 : Math.min(60_000, priceHold - now), signal);
        continue;
      }
      tally.price++;
      // After a start, the listings without a price yet are asked first, fifty at a time.
      const missing = round < 4 ? listings.filter((l) => !tracks.get(l.key)!.priceAt) : [];
      const batch = missing.length ? missing.slice(0, priceBatchSize) : priceBatch(listings, tracks, now, round, picked);
      round++;
      const p = await prices(
        batch.map((l) => l.sku),
        pricing.id,
        journal,
        signal,
      );
      if (signal.aborted) break;
      if (!said || !p.ok) console.log("gold price lane status", p.status, "asked", batch.length, "prices", p.prices.size, "setting", pricing.from);
      said = true;
      if (p.blocked) {
        block("price", p.status, 0);
        continue;
      }
      if (!p.ok) {
        tally.priceErrors++;
        errors++;
        await sleep(Math.min(30 * 60_000, 60_000 * 2 ** Math.min(5, errors - 1)), signal);
        continue;
      }
      errors = 0;
      setPrices(p.prices, Date.now());
      await sleep(round < 4 && listings.some((l) => !tracks.get(l.key)!.priceAt) ? spacing : priceEvery, signal);
    }
  }
  const guarded = async (task: () => Promise<number>, key: string) => {
    while (!signal.aborted) {
      let ms = 30_000;
      try {
        ms = await task();
      } catch (error) {
        console.warn("gold task deferred", key, error instanceof Error ? error.name : "Error");
      }
      if (!signal.aborted) await sleep(Math.max(100, ms), signal);
    }
  };
  let pruned = 0;
  console.log("gold lane start listings", listings.length, "every", (spacing * factor) / 1000, "s");
  try {
    await Promise.all([
      stockLane(),
      priceLane(),
      // The public table gets each reading once it is five minutes old, in the order it was read.
      guarded(async () => {
        const now = Date.now();
        const due: Reading[] = [];
        while (queue.length && queue[0].observed + publicDelay <= now) due.push(queue.shift()!);
        while (due.length) {
          const seen = new Set<string>(),
            round: Reading[] = [],
            later: Reading[] = [];
          for (const r of due) (seen.has(r.key) ? later : (seen.add(r.key), round)).push(r);
          await publish(round);
          due.splice(0, due.length, ...later);
        }
        return 5000;
      }, "public"),
      guarded(async () => {
        const rules = await activeRules();
        active = rules.length;
        const now = new Set(rules.flatMap((r) => r.rules.groups));
        for (const g of [...picked]) if (!now.has(g)) picked.delete(g);
        for (const g of now) picked.add(g);
        return 15_000;
      }, "members"),
      guarded(async () => {
        if (!active && !prio) return 2500;
        prio = false;
        return (await dispatchGold()) ? 100 : 1250;
      }, "notifications"),
      guarded(async () => {
        const now = Date.now();
        if (now - pruned >= 3600_000) {
          journal.prune(now);
          pruned = now;
          await db().execute(sql`delete from gold_delivery where until_at<now()-interval '7 days'`);
        }
        if (now - tally.since >= 3600_000) {
          console.log("gold hour stock", tally.stock, "errors", tally.errors, "held", tally.blocked, "price", tally.price, "price-errors", tally.priceErrors);
          Object.assign(tally, { stock: 0, errors: 0, blocked: 0, price: 0, priceErrors: 0, since: now });
        }
        await db()
          .execute(sql`insert into gold_control(key,value) values('worker',${JSON.stringify({ started, listings: listings.length })}::jsonb)
         on conflict(key)do update set value=excluded.value,updated_at=now()`);
        return 30_000;
      }, "heartbeat"),
    ]);
  } finally {
    journal.db.close();
  }
}
export async function serveGold(signal: AbortSignal) {
  while (!signal.aborted) {
    try {
      await runGold(signal);
    } catch {
      console.error("gold feed paused");
    }
    if (!signal.aborted) await sleep(30_000, signal);
  }
}
