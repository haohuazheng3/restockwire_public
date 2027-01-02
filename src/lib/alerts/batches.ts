/**
 * One batch, one alert, for the PS5, graphics card and Costco gold sections. Owner, 2027-01-02: alerts by email and on the phone must not pile up into a nuisance; follow the rules
 * of the Apple store section (lib/stock/notify.ts and reminders.ts: one alert per batch, two more while it lasts).
 *
 *  batch: an item that leaves the shelf for less than SAME_BATCH_GAP_MS and comes back is still the same batch. The
 *         Apple gap is 2 minutes; retailers flicker for much longer. In six days Target put the three PS5 consoles
 *         back on sale 384 times: 90% of those returns came within 30 minutes of the item going off sale, 14 between
 *         30 and 60 minutes, and after an hour the returns stop until a real restock (9 between 1 and 3 hours, none
 *         between 3 and 6, 15 later). With the 2-minute gap a member watching all three would still get 256 alerts
 *         in those six days (268 before this rule); with one hour, 62.
 *  alerts: a member gets at most ALERTS_PER_BATCH about one item in one batch: the restock, then up to two more when
 *         it is on the shelf again, each at least FOLLOW_EVERY_MS after the one before. After that, nothing until a
 *         new batch. Alerts older than BATCH_LOOKBACK_MS no longer count, as on the Apple side.
 *  new batch: an hour or more off the shelf, then back: the alert goes out at once.
 *
 * Pokémon keeps its own, older budget (pokemon/delivery.ts: three accepted alerts per listing in 24 hours, 30 minutes
 * apart), so it is not routed through here.
 *
 * `alert_batches` holds, per section and job (what a member is alerted about), when the item was last seen on the
 * shelf and when its batch began. The section's writer keeps it current inside its own transaction.
 */
import { sql, type SQL } from "drizzle-orm";

export const SAME_BATCH_GAP_MS = 60 * 60_000;
export const BATCH_LOOKBACK_MS = 6 * 60 * 60_000;
export const FOLLOW_EVERY_MS = 30 * 60_000;
export const ALERTS_PER_BATCH = 3;
/** While an item stays on the shelf its row is rewritten at most this often. */
const TOUCH_MS = 30_000;

export type Section = "ps5" | "gpu" | "gold";
export type Seen = { job: string; seen: number };
type Runner = { execute: (query: SQL) => PromiseLike<{ rows: unknown[] }> };

/** Pure: when the batch of an item seen on the shelf at `at` began, given its row before that sighting. */
export function batchStart(prev: { listed: number; batch: number } | undefined, at: number): number {
  return !prev || at - prev.listed >= SAME_BATCH_GAP_MS ? at : prev.batch;
}
/** Pure: the time from which a member's earlier alerts count against an alert at `at`. */
export const sinceOf = (batch: number | undefined, at: number) => Math.max(batch ?? at, at - BATCH_LOOKBACK_MS);
/** Pure: may one more alert go to a member who was sent alerts about this item at `sent` (ms)? */
export function mayAlert(sent: number[], batch: number | undefined, at: number): boolean {
  const from = sinceOf(batch, at);
  const mine = sent.filter((t) => t >= from && t <= at);
  return mine.length < ALERTS_PER_BATCH && mine.every((t) => at - t >= FOLLOW_EVERY_MS);
}

const n = (value: number) => sql.raw(String(value));

/**
 * Records that these jobs were on the shelf and returns when each one's batch began. An older sighting than the
 * one on record changes nothing.
 */
export async function markListed(tx: Runner, section: Section, rows: Seen[]): Promise<Map<string, number>> {
  if (!rows.length) return new Map();
  const res = await tx.execute(sql`
   with v as (select job, max(seen) as seen from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
     as x(job text, seen bigint) group by job),
   w as (insert into alert_batches as b (section, job, listed, batch)
     select ${section}::text, job, seen, seen from v
    on conflict (section, job) do update set
     batch = case when excluded.listed - b.listed >= ${n(SAME_BATCH_GAP_MS)} then excluded.listed else b.batch end,
     listed = excluded.listed
    where excluded.listed - b.listed >= ${n(TOUCH_MS)}
    returning job, batch)
   select v.job, coalesce(w.batch, b.batch) as batch
   from v left join w using (job) left join alert_batches b on b.section = ${section}::text and b.job = v.job`);
  return new Map((res.rows as { job: string; batch: string | number }[]).map((r) => [r.job, Number(r.batch)]));
}

/**
 * SQL for the ps5 / gpu / gold job tables: the row `v` (user_id, id, channel, appeared, since) still has room in
 * its batch. `since` comes from sinceOf.
 */
export function roomInBatch(table: "ps5_delivery" | "gpu_delivery" | "gold_delivery"): SQL {
  const mine = sql.raw(
    `from ${table} j where j.user_id=v.user_id and j.id=v.id and j.channel=v.channel and j.appeared>=v.since`,
  );
  return sql`(select count(*) ${mine})<${n(ALERTS_PER_BATCH)}
   and not exists(select ${mine} and j.appeared>v.appeared-${n(FOLLOW_EVERY_MS)})`;
}
