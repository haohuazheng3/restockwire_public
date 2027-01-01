/**
 * RestockWire relay — runs on the data host next to this site's database (systemd restockwire-relay.service).
 *
 * The shared cluster supplies only the pairs selected by paid, unpaused
 * watches. The member timeline also needs historical events at those stores.
 * No nationwide status/sweep mirror or public pickup feed runs here.
 * Confirmed events use the same membership, age, cooldown and delivery gates
 * as the fast lane. Never alert from a dashboard history backfill.
 *  • stock_reminders    every REMINDER_TICK_MS: the "Still listed" pushes that follow an alert while its configuration
 *                       stays listed (src/lib/stock/reminders.ts; every 30 min until 9 PM at the store, from 8 AM).
 *                       Sent here only: this is the one process that runs all the time for every country.
 *
 * Source access: SOURCE_DATABASE_URL (the cluster's primary) and optionally SOURCE_DATABASE_URL_2 (its streaming
 * replica, read first while it answers), TLS pinned to SOURCE_DATABASE_CA_FILE, a read-only role. A source that
 * fails is set aside for SOURCE_RETRY_MS and the other one is used.
 *
 * FAST_TARGETS_EXPORT=1 additionally writes the (store, part) pairs this site's paid alerts point at into the
 * source's fast_targets_external table every 60 s, so the cluster's fast lane asks those stores every 5 s too
 * (needs a role with INSERT/DELETE on that table; off until the cluster carries the table).
 */
import "dotenv/config";
import { PICKUP_PARTS } from "../src/lib/apple/pickupParts";
import { memberPairs, eventsQuery, statusQuery, backfillQuery, relayLag } from "./memberRelay";
import { areaSql, windowsSql, requestPrefix, reportPrefix, reportKey, validReport, encodeReport,
  type AreaRow, type WindowRow, type HistoryRequest } from "../src/lib/stock/memberReports";
import { readFileSync } from "node:fs";
import { Pool, type PoolConfig } from "pg";
import { sql } from "drizzle-orm";
import { db, poolConfig, retryDeadlock } from "../src/lib/db";

/** The local pool itself: these statements bind whole arrays (unnest), which the sql template would expand. */
function local() {
  return (db() as unknown as { $client: { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> } }).$client;
}
import { readState, writeState } from "../src/lib/stock/sweep";
import { drainNotifications, notifyRestocks } from "../src/lib/stock/notify";
import { sendStockReminders } from "../src/lib/stock/reminders";
import { flushQuietPhoneMail } from "../src/lib/stock/quietPhoneMail";
import type { Transition } from "../src/lib/stock/ingest";
import { loadFastTargets } from "../src/lib/stock/fastlane";
import { errorMessage, recordError } from "../src/lib/errors";
import { logOps } from "../src/lib/ops";

const HOST = process.env.HOST_LABEL || "rw-1";
const STATUS_EVERY_MS = Number(process.env.STATUS_EVERY_MS) || 4_000;
const EVENTS_EVERY_MS = Number(process.env.EVENTS_EVERY_MS) || 1_000;
const STATE_EVERY_MS = Number(process.env.STATE_EVERY_MS) || 5_000;
const FAST_EXPORT_EVERY_MS = 60_000;
/** A restock older than this when it reaches us is mirrored but never alerted. */
const NOTIFY_MAX_AGE_MS = Number(process.env.NOTIFY_MAX_AGE_MS) || 120_000;
const SOURCE_RETRY_MS = 60_000;
/** No tick finished for this long → exit; systemd starts a clean process. */
const STUCK_MS = 120_000;
const SITE_KEY = "restockwire";

/* ---------------------------------------------------------------- source databases */

interface Source { name: string; pool: Pool; badUntil: number }

function sourcePool(url: string, name: string): Source {
  const caFile = process.env.SOURCE_DATABASE_CA_FILE;
  const ca = caFile ? readFileSync(caFile, "utf8") : process.env.SOURCE_DATABASE_CA;
  const cfg: PoolConfig = { ...poolConfig(url, { DATABASE_CA: ca, DATABASE_POOL_MAX: "3" }), application_name: `restockwire-relay-${HOST}` };
  const pool = new Pool(cfg);
  pool.on("error", (e) => console.error(`[source ${name}] idle connection closed: ${e.message}`));
  return { name, pool, badUntil: 0 };
}

const sources: Source[] = [];
if (process.env.SOURCE_DATABASE_URL_2) sources.push(sourcePool(process.env.SOURCE_DATABASE_URL_2, "replica"));
if (process.env.SOURCE_DATABASE_URL) sources.push(sourcePool(process.env.SOURCE_DATABASE_URL, "primary"));
if (sources.length === 0) throw new Error("SOURCE_DATABASE_URL missing");

let sourceInUse = sources[0].name;
/** Runs a read on the first source not set aside; a connection-level failure sets it aside and tries the next. */
async function sourceQuery<T>(text: string, params: unknown[] = []): Promise<T[]> {
  const now = Date.now();
  const order = [...sources].sort((a, b) => (a.badUntil > now ? 1 : 0) - (b.badUntil > now ? 1 : 0));
  let lastError: unknown;
  for (const s of order) {
    try {
      const r = await s.pool.query(text, params);
      sourceInUse = s.name;
      return r.rows as T[];
    } catch (e) {
      lastError = e;
      s.badUntil = Date.now() + SOURCE_RETRY_MS;
      console.warn(`[source ${s.name}] ${errorMessage(e)} — set aside for ${SOURCE_RETRY_MS / 1000} s`);
    }
  }
  throw lastError;
}

/* ---------------------------------------------------------------- mirrors */

interface StatusRow { store_number: string; part_number: string; status: string; quote: string | null; since: Date | null; last_checked_at: Date | null; last_changed_at: Date | null; last_available_at: Date | null; pending_status: string | null; pending_since: Date | null; pending_seen: number }

let lastStatusTick = Date.now();
let lastEventTick = lastStatusTick;
let newestCheck: number | null = null;
// Coalesce overlapping lookups. Never reuse the previous watch list on a failed read.
let lookup: Promise<Map<string, string[]>> | undefined;
function currentWatches() {
  return lookup ??= loadFastTargets().finally(() => { lookup = undefined; });
}
const stats = { statusRows: 0, statusTicks: 0, events: 0, eventTicks: 0, notified: { matched: 0, sent: 0, failed: 0, skipped: 0 }, scope: "members", pairs: 0, stores: 0, recentPairs: 0, lastEventAt: null as string | null, lastStatusAt: null as string | null, errors: 0 };

async function mirrorStatus(): Promise<void> {
  const targets = await currentWatches();
  const { stores, parts } = memberPairs(targets);
  const rows = stores.length ? await sourceQuery<StatusRow>(statusQuery, [stores, parts]) : [];
  const checked = rows.map((r) => r.last_checked_at?.getTime() ?? 0);
  for (let i = 0; i < rows.length; i += 2000) {
    const c = rows.slice(i, i + 2000);
    await retryDeadlock(() => local().query(`
      insert into store_sku_status (store_number, part_number, status, quote, since, last_checked_at, last_changed_at, last_available_at, pending_status, pending_since, pending_seen)
      select * from unnest($1::text[], $2::text[], $3::text[], $4::text[],
                           $5::timestamptz[], $6::timestamptz[], $7::timestamptz[], $8::timestamptz[],
                           $9::text[], $10::timestamptz[], $11::int[])
      on conflict (store_number, part_number) do update set
        status = excluded.status, quote = excluded.quote, since = excluded.since, last_checked_at = excluded.last_checked_at, last_changed_at = excluded.last_changed_at,
        last_available_at = excluded.last_available_at, pending_status = excluded.pending_status, pending_since = excluded.pending_since, pending_seen = excluded.pending_seen
      -- Only a newer check replaces a row: this site's own fast lane (poller/fast.ts) may hold a fresher one.
      where (store_sku_status.last_checked_at is null
         or excluded.last_checked_at > store_sku_status.last_checked_at
         or (excluded.last_checked_at = store_sku_status.last_checked_at and excluded.status is distinct from store_sku_status.status))
        -- …unless the cluster is only behind: it still holds the old status with ours as its pending one (it saw
        -- the change once and waits for a second look). Copying that row put a restock this site's fast lane had
        -- already confirmed back to "unavailable", and the next fast round recorded the same restock a second time
        -- (3 a day, 11-20…11-27; ops review 2026-11-27). The cluster's row replaces ours once it confirms.
        and not coalesce(excluded.status <> store_sku_status.status and excluded.pending_status = store_sku_status.status, false)`, [c.map((r) => r.store_number), c.map((r) => r.part_number), c.map((r) => r.status), c.map((r) => r.quote), c.map((r) => r.since), c.map((r) => r.last_checked_at), c.map((r) => r.last_changed_at), c.map((r) => r.last_available_at), c.map((r) => r.pending_status), c.map((r) => r.pending_since), c.map((r) => r.pending_seen)]));
  }
  lastStatusTick = Date.now();
  if (!stores.length) newestCheck = null;
  else if (checked.some(Boolean)) newestCheck = Math.max(...checked);
  else newestCheck ??= started;
  stats.pairs = stores.length;
  stats.stores = targets.size;
  stats.recentPairs = checked.filter((t) => t >= lastStatusTick - 120_000).length;
  stats.statusRows += rows.length;
  stats.statusTicks++;
  stats.lastStatusAt = newestCheck ? new Date(newestCheck).toISOString() : null;
}

interface EventRow { id: number; store_number: string; part_number: string; kind: string; quote: string | null; at: Date; sweep_id: string | null; first_seen: boolean; seen_until: Date | null }

let eventCursor = 0;

async function saveEvents(rows: EventRow[], historical = false) {
  if (rows.length === 0) return;
  await local().query(`
    insert into availability_events (id, store_number, part_number, kind, quote, at, sweep_id, first_seen, seen_until)
    select * from unnest($1::bigint[], $2::text[], $3::text[], $4::text[],
                         $5::text[], $6::timestamptz[], $7::text[], $8::boolean[], $9::timestamptz[])
    on conflict (id) do update set quote = excluded.quote, first_seen = excluded.first_seen, seen_until = excluded.seen_until
    where not $10::boolean and (availability_events.seen_until is distinct from excluded.seen_until
      or availability_events.first_seen is distinct from excluded.first_seen
      or availability_events.quote is distinct from excluded.quote)`, [rows.map((r) => Number(r.id)), rows.map((r) => r.store_number), rows.map((r) => r.part_number), rows.map((r) => r.kind), rows.map((r) => r.quote), rows.map((r) => r.at), rows.map((r) => r.sweep_id), rows.map((r) => r.first_seen), rows.map((r) => r.seen_until), historical]);
}

// Backfill only newly added stores, once per activation. On restart the same
// store IDs already have their timeline, upserts preserve the historical rows.
const backfilled = new Set<string>();
async function backfillTimeline() {
  const targets = await currentWatches();
  for (const store of backfilled) if (!targets.has(store)) backfilled.delete(store);
  const added = [...targets.keys()].filter((s) => !backfilled.has(s)).slice(0, 10);
  if (!added.length) return;
  const rows = await sourceQuery<EventRow>(backfillQuery, [added, eventCursor, PICKUP_PARTS]);
  // A concurrent live check can close a window while the backfill is running.
  // Insert missing rows only, never reopen a newer window.
  for (let i = 0; i < rows.length; i += 500) await saveEvents(rows.slice(i, i + 500), true);
  for (const store of added) backfilled.add(store);
}

// Optional comparisons on a paid dashboard. Never published, mirrored to
// availability_events or passed to notifyRestocks. Source work is bounded
// to one read at a time and never holds up the scheduled stock checks.
async function memberComparison() {
  const [job] = (await local().query(`
    select key,value from poller_state where key like $1
      and updated_at > now()-interval '10 seconds' order by updated_at limit 1`,
    [requestPrefix + "%"])).rows;
  if (!job) return;
  const req = job.value as HistoryRequest;
  if (validReport(req) && job.key === requestPrefix + reportKey(req)) {
    const pool = sources.find(s => s.name === sourceInUse)?.pool ?? sources[0].pool;
    let body: string;
    if (req.kind === "area") {
      const { rows } = await pool.query<{store:string;dow:number;minute:number;drops:number}>(
        areaSql, [req.stores, req.parts, req.zone]);
      body = encodeReport(rows.map((x): AreaRow => [x.store,x.dow,x.minute,x.drops]));
    } else {
      const { rows } = await pool.query<{store:string;part:string;start_ms:number;end_ms:number}>(
        windowsSql, [req.stores, req.parts]);
      body = encodeReport(rows.map((x): WindowRow => [x.store,x.part,x.start_ms,x.end_ms]));
    }
    await writeState(reportPrefix + reportKey(req), { body });
  }
  await local().query("delete from poller_state where key=$1", [job.key]);
}

async function clearReports() {
  await local().query(`
    delete from poller_state where (key like $1 or key like $2)
       and updated_at < now() - interval '5 minutes'`, [reportPrefix + "%", requestPrefix + "%"]);
}

async function mirrorEvents(): Promise<void> {
  const targets = await currentWatches();
  const result = await sourceQuery<EventRow & { newest: string }>(eventsQuery, [eventCursor, [...targets.keys()], PICKUP_PARTS]);
  const rows = result.filter((r) => r.id != null);
  await saveEvents(rows);
  const fresh = rows.filter((r) => Number(r.id) > eventCursor);
  eventCursor = Math.max(eventCursor, Number(result[0].newest));
  lastEventTick = Date.now();
  stats.events += fresh.length;
  stats.eventTicks++;
  if (fresh.length) stats.lastEventAt = fresh[fresh.length - 1].at.toISOString();
  // Local events (this site's fast lane) take ids from 5,000,000,000 up (migration 0015): no collision with mirrored ids.

  const now = new Date();
  const alertable = fresh.filter((r) => r.kind === "restock" && !r.first_seen && now.getTime() - r.at.getTime() <= NOTIFY_MAX_AGE_MS && targets.get(r.store_number)?.includes(r.part_number));
  const stale = fresh.filter((r) => r.kind === "restock" && !r.first_seen && now.getTime() - r.at.getTime() > NOTIFY_MAX_AGE_MS).length;
  if (stale > 0) await logOps("poller", "warn", `relay: ${stale} restock(s) arrived older than ${NOTIFY_MAX_AGE_MS / 1000} s and were not alerted`, { host: HOST, oldestId: fresh[0]?.id });
  if (alertable.length === 0) return;
  const transitions: Transition[] = alertable.map((r) => ({ storeNumber: r.store_number, partNumber: r.part_number, kind: "restock", quote: r.quote, firstSeen: false, at: r.at, seenUntil: r.seen_until }));
  const s = await notifyRestocks(transitions, alertable.map((r) => Number(r.id)), now);
  stats.notified.matched += s.matched; stats.notified.sent += s.sent; stats.notified.failed += s.failed; stats.notified.skipped += s.skipped;
  if (s.sent || s.failed) console.log(`[relay] ${alertable.length} restock(s) → matched ${s.matched} sent ${s.sent} failed ${s.failed} skipped ${s.skipped}`);
}

// The health probe and failover router need only these records. In
// particular, never import another site's application or notification state.
async function mirrorState(): Promise<void> {
  const keep = await sourceQuery<{ key: string; value: Record<string, unknown>; updated_at: Date }>(
    `select key, value, updated_at from poller_state where key in ('heartbeat', 'cluster') or key like 'alive:%'`);
  if (keep.length === 0) return;
  await local().query(`
    insert into poller_state (key, value, updated_at)
    select * from unnest($1::text[], $2::jsonb[], $3::timestamptz[])
    on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at
    where poller_state.updated_at is distinct from excluded.updated_at`, [keep.map((r) => r.key), keep.map((r) => JSON.stringify(r.value)), keep.map((r) => r.updated_at)]);
}

/** The stores × parts this site's paid alerts point at, for the cluster's fast lane (FAST_TARGETS_EXPORT=1). */
async function exportFastTargets(): Promise<void> {
  const targets = await loadFastTargets();
  const pairs = [...targets].flatMap(([store, parts]) => parts.map((p) => ({ store, p })));
  const primary = sources.find((s) => s.name === "primary") ?? sources[0];
  const client = await primary.pool.connect();
  try {
    await client.query("begin");
    await client.query("delete from fast_targets_external where site = $1", [SITE_KEY]);
    if (pairs.length) {
      await client.query(
        `insert into fast_targets_external (site, store_number, part_number, updated_at) select $1, * , now() from unnest($2::text[], $3::text[])`,
        [SITE_KEY, pairs.map((x) => x.store), pairs.map((x) => x.p)],
      );
    }
    await client.query("commit");
  } catch (e) {
    await client.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

/* ---------------------------------------------------------------- loops */

let lastProgress = Date.now();
const started = Date.now();

function loop(name: string, everyMs: number, fn: () => Promise<void>): void {
  void (async () => {
    for (;;) {
      const t0 = Date.now();
      try {
        await fn();
        lastProgress = Date.now();
      } catch (e) {
        stats.errors++;
        console.error(`[relay:${name}] ${errorMessage(e)}`);
        await recordError("poller", `relay ${name}: ${errorMessage(e)}`, { host: HOST, source: sourceInUse }).catch(() => undefined);
        await new Promise((r) => setTimeout(r, Math.min(everyMs * 5, 30_000)));
      }
      await new Promise((r) => setTimeout(r, Math.max(100, everyMs - (Date.now() - t0))));
    }
  })();
}

/* ---------------------------------------------------------------- "still listed" reminders */

const REMINDER_TICK_MS = 15_000;
/** Set on SIGTERM / SIGINT: no new reminders while the alerts in flight drain. */
let stopping = false;

/** Every country's stores (stock/reminders.ts claims every reminder before sending, so a restart never repeats one). */
async function reminderLoop(): Promise<void> {
  let lastErrorLog = 0;
  let lastMailErrorLog = 0;
  for (;;) {
    await new Promise((r) => setTimeout(r, REMINDER_TICK_MS));
    if (stopping) continue;
    try {
      await sendStockReminders({ us: true, intl: true });
    } catch (e) {
      if (Date.now() - lastErrorLog >= 10 * 60_000) {
        lastErrorLog = Date.now();
        await recordError("poller", `still-listed reminder round failed: ${errorMessage(e)}`, { host: HOST }).catch(() => undefined);
      }
    }
    // The merged alert emails of members whose phones confirm no pushes (stock/quietPhoneMail.ts).
    try {
      await flushQuietPhoneMail();
    } catch (e) {
      if (Date.now() - lastMailErrorLog >= 10 * 60_000) {
        lastMailErrorLog = Date.now();
        await recordError("poller", `quiet-phone email round failed: ${errorMessage(e)}`, { host: HOST }).catch(() => undefined);
      }
    }
  }
}

async function heartbeat(): Promise<void> {
  const lagSec = relayLag(Date.now(), lastStatusTick, lastEventTick, newestCheck);
  await writeState("relay:alive", {
    host: HOST, at: new Date().toISOString(), startedAt: new Date(started).toISOString(), source: sourceInUse,
    cursors: { status: stats.lastStatusAt, eventId: eventCursor },
    lagSec, ...stats, node: process.version,
  });
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL missing");
  const d = db();
  // Start after what is already here: nothing before this moment is alerted, whatever the notifications table says.
  const maxId = (await d.execute(sql`select coalesce(max(id), 0)::bigint as id from availability_events where id < 5000000000`)).rows[0] as { id: string | number };
  eventCursor = Number(maxId.id);
  const prev = await readState<{ cursors?: { eventId?: number } }>("relay:alive").catch(() => null);
  // A restart keeps alerting from where the previous process stopped, if that is more recent than the table's max.
  if (prev?.value.cursors?.eventId && prev.value.cursors.eventId > eventCursor) eventCursor = prev.value.cursors.eventId;
  console.log(`[relay] start host=${HOST} sources=${sources.map((s) => s.name).join(",")} eventCursor=${eventCursor} status=${STATUS_EVERY_MS}ms events=${EVENTS_EVERY_MS}ms`);
  await logOps("poller", "info", "relay started", { host: HOST, eventCursor, sources: sources.map((s) => s.name), commit: process.env.COMMIT ?? null, node: process.version });

  loop("status", STATUS_EVERY_MS, mirrorStatus);
  loop("events", EVENTS_EVERY_MS, mirrorEvents);
  loop("state", STATE_EVERY_MS, mirrorState);
  loop("member-timeline", 15_000, backfillTimeline);
  loop("member-comparison", 750, memberComparison);
  loop("expire-comparisons", 60_000, clearReports);
  loop("heartbeat", STATE_EVERY_MS, heartbeat);
  if (process.env.FAST_TARGETS_EXPORT === "1") loop("fast-targets", FAST_EXPORT_EVERY_MS, exportFastTargets);
  void reminderLoop();

  // Stop only after the alerts being sent have gone out (PickupChecker 11-10: a restart mid-send lost three alerts).
  for (const sig of ["SIGTERM", "SIGINT"] as const) {
    process.on(sig, () => {
      if (stopping) return;
      stopping = true;
      setTimeout(() => process.exit(0), 20_000).unref();
      void (async () => {
        await logOps("poller", "info", `relay stopping (${sig})`, { host: HOST }).catch(() => undefined);
        const left = await drainNotifications(15_000);
        if (left) await logOps("poller", "warn", `relay stopped with ${left} alert send(s) still running`, { host: HOST }).catch(() => undefined);
        process.exit(0);
      })();
    });
  }
  setInterval(() => {
    if (Date.now() - lastProgress < STUCK_MS) return;
    console.error(`[relay] no tick finished for ${Math.round((Date.now() - lastProgress) / 1000)} s — exiting for a restart`);
    void logOps("poller", "error", "relay stuck — restarting the process", { host: HOST }).catch(() => undefined);
    setTimeout(() => process.exit(1), 2000);
  }, 10_000);
}

main().catch((e) => { console.error(e); process.exit(1); });
