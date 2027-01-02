import { publishPublicSnapshot } from "./pokemonPublic";
import { servePS5 } from "./ps5";
import { serveGPU } from "./gpu";
import { serveGold } from "./gold";
import { projectWarehouses, psWarehouseIds } from "./ps5Warehouse";
import { checkCatalogEvents, walmartCalendar, checkInvitations } from "./pokemonEvents";
import { costcoListings, runCostco } from "./costcoDirect";
import { enqueueWarehouse } from "../src/lib/pokemon/warehouseAlerts";
import { saveWarehouseReadings } from "./costcoPublish";
import { uniqueOffers } from "./pokemonEvidence";
import { AmazonSellers, discoveryMs } from "./amazonSellers";
import { AmazonFollowups, type AmazonJob, type AmazonQuote } from "./amazonFollowups";
import { amazonBackup } from "./amazonBackup";
import { targetBackup } from "./targetBackup";
import { deliveryWake } from "./pokemonWake";
import { upcoming } from "../src/lib/pokemon/upcoming";
import type { RetailEvent } from "../src/lib/pokemon/events";
import { enqueueEvents, publishCostcoQueue } from "../src/lib/pokemon/eventStore";
import { listings, type Listing, type Retailer } from "../src/lib/pokemon/catalog";
import { vendor, vendorProblem, type VendorRow, type Reading } from "../src/lib/pokemon/signals";
import { amazonBackupMs, dueListings, normalMs, selectionRefreshMs, setAmazonPace, vendorStores } from "../src/lib/pokemon/cadence";
import { healthJournal, poolRefused, retryAt } from "./pokemonHealth";
import { accountBalance, metric } from "./pokemonMetrics";
import { archivePoll, flushArchive } from "./pokemonArchive";
import { historyReader } from "./pokemonHistory";
import { flushCalendarArchive } from "./walmartArchive";
import { recordBatch, paidListingCoverage, recordCostcoOnline, interruptBatch } from "../src/lib/pokemon/store";
import { db, poolConfig } from "../src/lib/db";
import { dispatchPokemon } from "../src/lib/pokemon/delivery";
import { pushConfigured } from "../src/lib/push/server";
import { sql } from "drizzle-orm";
import { Client } from "pg";
import { setTimeout as pause } from "node:timers/promises";

const api = (process.env.Scrapelyserp_api || process.env.scrapelyserp_api || process.env.SCRAPELYSERP_API)?.trim();
const once = process.argv.includes("--once");
const ps5Enabled = process.env.RW_PS5_ENABLED === "1";
// The graphics card board needs no host setting: it runs unless switched off.
const gpuEnabled = process.env.RW_GPU_DISABLED !== "1";
// The Costco gold board runs the same way: on unless switched off.
const goldEnabled = process.env.RW_GOLD_DISABLED !== "1";
const dry = process.argv.includes("--dry-run");
let stopped = false;
const shutdown = new AbortController();
const sellers = api ? new AmazonSellers(api, shutdown.signal, !once && !dry) : undefined;
const followups = new AmazonFollowups();
let amazonCaps = new Map<string, number>();
const delivery = deliveryWake();
const hold = new Map<Retailer, number>();
const failures = new Map<Retailer, number>();
const logHealth = healthJournal((message) => console.warn(message));

async function withConnectionRetry<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (err) {
    if (!poolRefused(err)) throw err;
    console.warn("pokemon database connection limit");
    await pause(350);
    return work();
  }
}

// Costco must never be included in vendor jobs, including dry runs or fallback.
// The list of vendor retailers lives in cadence.ts (Walmart listings are not on it).
const scheduled = api ? listings.filter((l) => vendorStores.has(l.store)) : [];
async function check(s: Retailer, group: Listing[], scheduledAt: number, watched: ReadonlySet<string>, focused: boolean, job: AmazonJob, viaBackup = false) {
  if (!api || !vendorStores.has(s) || group.some(l => l.store !== s)) throw new Error("Invalid retailer batch");
  const start = Date.now();
  const fast = job !== "regular";
  const leads: AmazonQuote[] = [];
  let published = new Set<string>();
  const offers: RetailEvent[] = [];
  let status = 0;
  let answered = false;
  let issue: string | undefined;
  let vendorRows: Map<string, VendorRow | undefined> | undefined;
  let featured: Map<string, VendorRow> | undefined;
  const reasons = new Map<string, string>();
  let readings: Reading[] = [],
    credits = 0,
    elapsed = 0,
    saved = false;
  try {
    let data: { results: VendorRow[]; credits: number };
    if (viaBackup) {
      // The main vendor answers nothing: the backup source reads the listing and returns a row of
      // the same shape, so every rule below applies unchanged.
      const rows = await amazonBackup.rows(group.map((l) => l.sku), shutdown.signal, 28_000, job === "confirm");
      data = { results: rows as VendorRow[], credits: 0 };
      status = 200;
    } else {
      const r = await fetch("https://api.scrapelyserp.com/v1/products", {
        method: "POST",
        redirect: "error",
        headers: { Authorization: "Bearer " + api, "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: s,
          marketplace: "us",
          ids: group.map((l) => l.sku),
          ...(s === "amazon" ? { tier: "lite" } : {}),
        }),
        signal: AbortSignal.timeout(20000),
      });
      status = r.status;
      accountBalance(r.headers.get("x-scrapely-balance"));
      if (!r.ok) {
        const n = (failures.get(s) || 0) + 1;
        failures.set(s, n);
        hold.set(s, retryAt(r.status, r.headers.get("Retry-After"), n, Date.now()));
        await r.body?.cancel();
        throw new Error("vendor " + r.status);
      }
      data = (await r.json()) as { results: VendorRow[]; credits: number };
    }
    credits = Number(data.credits) || 0;
    if (!Array.isArray(data.results)) throw new Error("Unexpected result");
    if (!viaBackup) failures.delete(s);
    const rows = uniqueOffers(data.results);
    vendorRows = rows;
    answered = [...rows.values()].some((row) => row?.status === "ok");
    const now = Date.now();
    readings = group.map((l) => {
      const row = rows.get(l.sku);
      const early = upcoming(l, row, start, now);
      if (early) offers.push(early);
      // A dated Amazon offer goes out as an event only: its stock reading stays what vendor() makes of it
      // (unverified, with the negative baseline kept), so the switch to immediate stock still alerts.
      if (early?.kind === "preorder" && !early.window) return { state: "preorder", price: early.price };
      return vendor(l, row, start, now);
    });
    if (s === "amazon" && sellers && !viaBackup) featured = await sellers.supplement(group, rows, readings, start, focused, leads);
    const problems = new Map<string, string[]>();
    readings.forEach((r, i) => {
      if (r.state !== "unknown") return;
      const l = group[i];
      const reason = vendorProblem(l, rows.get(l.sku), start, now) ?? "offer_fields";
      reasons.set(l.sku, reason);
      problems.set(reason, [...(problems.get(reason) ?? []), l.sku]);
    });
    for (const [reason, ids] of problems) logHealth(s, reason, ids, now);
    if (once || dry) console.log(s, "credits", credits);
    elapsed = Date.now() - start;
    if (dry || once) group.forEach((l, i) => console.log(l.key, readings[i].state, readings[i].price));
    if (!dry) {
      const observed = new Date();
      const result = await withConnectionRetry(() => recordBatch(
        group.map((listing, i) => ({ listing, reading: readings[i] })),
        observed,
        scheduledAt,
        watched,
        fast,
      )).catch((err) => {
        issue = "database_write";
        logHealth(s, "database_write", group.map((l) => l.sku), Date.now());
        throw err;
      });
      saved = true;
      published = result.published;
      if (result.notify) delivery.notify();
      if (s === "amazon" && !once)
        followups.schedule(job, leads, result.amazonPending, amazonCaps, observed.getTime());
      // Catalog events use only regular samples. The delayed publication
      // pipeline separately handles eligible observations across tiers.
      if (!once && published.size) await checkCatalogEvents(
        group.filter(l => published.has(l.key)), offers.filter(e => published.has(e.listing)), scheduledAt,
      ).catch(() => {
        issue = "event_write";
        logHealth(s, "event_write", group.map(l=>l.sku),Date.now());
      });
    }
  } catch (error) {
    issue ??= error instanceof Error ? error.name : "unknown";
    // A failed HTTP request has no row. Explicitly break the confirmation
    // streak without stamping a new stock check or fabricating an outage.
    if (!saved && !dry && !once) await interruptBatch(group, start).catch(() => {
      logHealth(s, "database_write", group.map(l => l.sku), Date.now());
    });
    throw error;
  } finally {
    // Regular Amazon batches tell the switch whether the main vendor still answers.
    if (s === "amazon" && !viaBackup && job === "regular" && !dry && !once) amazonBackup.main(answered);
    if (!dry && !once) {
      const ms = elapsed || Date.now() - start;
      metric(group, start, ms, credits, readings, saved, job);
      archivePoll({ store: s, source: viaBackup ? "serpent" : "scrapely", start, ms,
        saved, status, error: issue, credits, retest: fast || undefined,
        items: group.map(({ sku, key }, i) => ({
          sku, publicSample: published.has(key), state: readings[i]?.state ?? "unknown", price: readings[i]?.price, vendor: vendorRows?.get(sku),
          featured: featured?.get(sku), detail: featured?.has(sku) ? "amazon_other_sellers" : undefined,
          confirm: fast ? job === "confirm" : undefined,
          error: reasons.get(sku), event: offers.find((o) => o.listing === key),
        })),
      });
    }
  }
}

async function main() {
  if (!api) {
    if (once || dry) throw new Error("Missing Scrapelyserp_api");
    console.error("Pokémon vendor credentials missing; direct lanes only");
  }
  if (!once && !dry && !pushConfigured()) throw new Error("Missing VAPID configuration");
  if (!once && !dry && !process.env.RESEND_API_KEY) console.error("Pokémon email key unavailable");
  const lock = dry ? null : new Client(poolConfig(process.env.DATABASE_URL!));
  if (lock) {
    await lock.connect();
    if (!(await lock.query("select pg_try_advisory_lock(hashtext('rw-pokemon-worker')) as ok")).rows[0].ok)
      throw new Error("Already running");
    lock.on("error", () => {
      console.error("Worker lost the database session lock");
      process.exit(1);
    });
    // The production poller role closes idle sessions after 30s. Check the lock connection separately from the pool.
    const ping = setInterval(() => {
      lock.query("select 1").catch(() => process.exit(1));
    }, 10000);
    ping.unref();
    shutdown.signal.addEventListener("abort", () => clearInterval(ping), { once: true });
  }
  process.once("SIGTERM", () => {
    stopped = true;
    shutdown.abort();
  });
  process.once("SIGINT", () => {
    stopped = true;
    shutdown.abort();
  });
  async function loop(fn: () => Promise<void>, ms: number, label: string, wakeOnAlert = false) {
    do {
      const wake = wakeOnAlert ? delivery.signal() : undefined;
      const start = Date.now();
      try {
        await fn();
      } catch (e) {
        console.error(label, e instanceof Error ? e.name : "error");
        if (once) process.exitCode = 1;
      }
      if (once || dry || stopped) return;
      const signal = wake ? AbortSignal.any([wake,shutdown.signal]) : shutdown.signal;
      await pause(Math.max(50, ms - (Date.now() - start)), undefined, { signal }).catch((err) => {
        if (!signal.aborted) throw err;
      });
    } while (!stopped);
  }
  const running = new Set<Promise<void>>();
  let backupRunning = 0;
  let backupNext = 0;
  let wasBackup = false;
  const vendorLimit = 5;
  const busy = new Set<string>();
  const last = new Map<string, number>();
  let paid = new Set<string>();
  let refreshed = -Infinity;
  const tasks = [
    loop(
      async () => {
        if (!scheduled.length) return;
        if (Date.now() - refreshed >= selectionRefreshMs) {
          if (!once && !dry) ({ paid, amazonCaps } = await withConnectionRetry(paidListingCoverage));
          refreshed = Date.now();
        }
        const now = Date.now();
        const extras = followups.due(now, amazonCaps, busy, last);
        const backupOn = amazonBackup.on;
        // The backup's first round starts at once, not one pace after the main vendor's last read.
        if (backupOn && !wasBackup) for (const l of scheduled) if (l.store === "amazon") last.delete(l.key);
        wasBackup = backupOn;
        // The confirmation rules follow whichever pace Amazon is read at right now.
        setAmazonPace(backupOn ? amazonBackup.every(amazonBackupMs) : undefined);
        for (const [key, q] of extras) if (!backupOn && !sellers?.canVerify(q.listing.sku, now)) extras.delete(key);
        const due = [...Array.from(extras.values(), q => q.listing), ...dueListings(scheduled, paid, last, busy, now)];
        // Process overdue retailers first. A deferred group keeps its original deadline.
        for (const s of new Set(due.map((l) => l.store))) {
          const viaBackup = s === "amazon" && backupOn;
          if (viaBackup ? !amazonBackup.ready(now) : (hold.get(s) ?? 0) > now) continue;
          // While the backup source answers, every Amazon listing shares one pace, watched or not.
          const pace = viaBackup ? amazonBackup.every(amazonBackupMs) : 0;
          const group = due.filter((l) => l.store === s &&
            (!viaBackup || extras.has(l.key) || now - (last.get(l.key) ?? -Infinity) >= pace));
          if (!group.length) continue;
          // A slow ordinary batch need not block a different, paid SKU.
          // dueListings excludes every in-flight SKU, even across membership changes.
          const chunks: [boolean, Listing[], AmazonJob][] = [];
          if (viaBackup) {
            // One listing a request, so each answer is judged against its own start however long the
            // backup takes. A second look goes at once. Regular reads start one at a time, at most
            // three in flight, which stays well inside the backup's per-minute allowance.
            const next = now >= backupNext && backupRunning < 3 ? group.find(l => !extras.has(l.key)) : undefined;
            if (next) backupNext = now + 1500;
            for (const l of [...group.filter(l => extras.has(l.key)), ...(next ? [next] : [])])
              chunks.push([false, [l], extras.get(l.key)?.job ?? "regular"]);
          } else if (s === "amazon" && sellers) {
            for (const job of ["confirm", "lead"] as const) {
              const fast = group.filter(l => extras.get(l.key)?.job === job);
              if (fast.length) chunks.push([true, fast, job]);
            }
            for (const [focus, items] of sellers.split(group.filter(l => !extras.has(l.key))))
              chunks.push([focus, items, "regular"]);
          } else chunks.push([false, group, "regular"]);
          for (const [focused, chunk, job] of chunks) {
            if (running.size >= vendorLimit) {
              if (!once && !dry) break;
              await Promise.race(running);
            }
            const scheduledAt = Date.now();
            for (const l of chunk) {
              busy.add(l.key);
              if (s === "amazon") followups.started(l.key);
              if (job === "regular") last.set(l.key, scheduledAt);
            }
            if (viaBackup) backupRunning++;
            const task = check(s, chunk, scheduledAt, paid, focused, job, viaBackup)
              .catch((err) => {
                console.error(
                  s,
                  err instanceof Error ? (/^vendor [0-9]+$/.test(err.message) ? err.message : err.name) : "error",
                );
                if (once || dry) process.exitCode = 1;
              })
              .finally(() => {
                for (const l of chunk) busy.delete(l.key);
                running.delete(task);
                if (viaBackup) backupRunning--;
              });
            running.add(task);
          }
        }
      },
      250,
      "schedule",
    ),
  ];
  if (api && !once && !dry) {
    const amazon = scheduled.filter(l => l.store === "amazon");
    amazonBackup.plan("pokemon", amazon.length, amazonBackupMs);
    // The Target backup only tests itself for now: every listing once at each start, two of them once a day.
    targetBackup.selfTest(scheduled.filter(l => l.store === "target").map(l => l.sku), shutdown.signal);
    // While the backup answers, three listings a minute ask the main vendor whether it is back.
    // The three change every minute, so one retired listing cannot keep the backup on.
    let turn = 0;
    tasks.push(loop(() => {
      const sample = [0, 1, 2].map(i => amazon[(turn + i) % amazon.length]?.sku).filter(Boolean);
      turn += 3;
      return amazonBackup.probe(api, [...new Set(sample)], shutdown.signal);
    }, 60_000, "amazon-probe"));
  }
  // The all-sellers scan is off since 2027-01-02 (the owner's decision). The featured-offer read and its
  // purchase check carry Amazon on their own. RW_AMAZON_OFFERS=1 turns the scan back on.
  if (sellers && !once && !dry && process.env.RW_AMAZON_OFFERS === "1") {
    const amazon = scheduled.filter(l => l.store === "amazon");
    tasks.push(loop(async () => {
      const found = await sellers.scan(amazon);
      followups.schedule("regular", found, [], amazonCaps, Date.now());
    }, discoveryMs, "amazon-offers"));
  }
  if (!dry && !once)
    tasks.push(
      loop(() => dispatchPokemon("push"), 1500, "dispatch", true),
      loop(() => dispatchPokemon("email"), 1500, "pokemon-mail", true),
      loop(walmartCalendar("drawing"), 1000, "walmart-drawings"),
      loop(walmartCalendar("queue"), 1000, "walmart-queue"),
      loop(checkInvitations, 20000, "amazon-invitation"),
      loop(historyReader(), normalMs, "pokemon-history"),
      // Read-only projections run independently of checkout, notifications and retailer cadence.
      loop(publishPublicSnapshot, normalMs, "pokemon-public"),
      ...(ps5Enabled ? [servePS5(shutdown.signal, api || "")] : []),
      ...(gpuEnabled ? [serveGPU(shutdown.signal, api || "")] : []),
      ...(goldEnabled ? [serveGold(shutdown.signal)] : []),
      runCostco(shutdown.signal, async (sku, at, available, restocked, publicStart) => {
        const listing = costcoListings.find(l => l.sku === sku);
        if (!listing) return;
        const notify = await withConnectionRetry(() => recordCostcoOnline(listing, available, restocked, new Date(at), publicStart));
        metric([listing], at, 0, 0, [{state: available ? "available" : "unavailable",price: null}], true);
        if (notify) delivery.notify();
      }, saveWarehouseReadings, async (warehouse, at) => {
        if (await withConnectionRetry(() => enqueueWarehouse(warehouse, at))) delivery.notify();
      }, async (sku, witnessed, active) => {
        await withConnectionRetry(() => publishCostcoQueue(sku, witnessed, active));
        if (active && await enqueueEvents()) delivery.notify();
      }, ps5Enabled ? { skus: psWarehouseIds, project: projectWarehouses } : undefined)
        .catch(() => { console.error("pokemon costco local journal unavailable; direct routes offline"); }),
      loop(async () => {
        if (await enqueueEvents()) delivery.notify();
      }, 5000, "pokemon-events"),
      loop(
        async () => {
          await db().execute(sql`delete from pokemon_deliveries where event_id is null and appeared<now()-interval '25 hours'`);
          await db().execute(sql`delete from pokemon_retail_events where valid_until<now()-interval '24 hours'
            and (ends_at is null or ends_at < now())`);
        },
        3600000,
        "cleanup",
      ),
    );
  await Promise.all(tasks);
  await Promise.all(running);
  flushArchive();
  await flushCalendarArchive();
  await lock?.end();
}
main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((e) => {
    console.error("Pokémon worker stopped", e instanceof Error ? e.name : "error");
    process.exit(1);
  });
