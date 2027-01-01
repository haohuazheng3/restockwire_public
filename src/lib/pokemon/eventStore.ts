import { sql } from "drizzle-orm";
import { db, hasDatabase } from "../db";
import { covered } from "./store";
import { eventAllowed, eventId, type EventSource, type RetailEvent } from "./events";
import { retailerListing } from "./destination";
import { monitoredShops } from "./catalog";

type EventRow = {
  listing: string;
  kind: RetailEvent["kind"];
  price: number | null;
  url: string;
  release_date: string | null;
  starts_at: string | null;
  ends_at: string | null;
  source: EventSource;
  checked_at: string;
  scheduled_only?: boolean;
  valid_until?: string;
};
export function readEvent(row: EventRow, now = Date.now()) {
  const e: RetailEvent = {
    listing: row.listing,
    kind: row.kind,
    price: row.price,
    url: row.url,
    ...(row.scheduled_only ? { scheduledOnly: true } : {}),
    ...(row.release_date ? { releaseDate: String(row.release_date).slice(0, 10) } : {}),
    startsAt: row.starts_at ? new Date(row.starts_at).getTime() : null,
    endsAt: row.ends_at ? new Date(row.ends_at).getTime() : null,
  };
  if (!eventAllowed(e, row.source, now)) return;
  return { ...e, checkedAt: new Date(row.checked_at).getTime() };
}
// Walmart 'open' means a pre-drop reminder. A Costco waiting room requires
// a separate, witnessed observation. Never infer access from a schedule.
const phase = sql`case when e.starts_at>now() + (case when e.kind='queue' then interval '5 minutes' else interval '0' end)
  then 'scheduled' else 'open' end`;
const eligible = sql`e.confirmed and e.valid_until>now() and (e.ends_at is null or e.ends_at>now())
  and split_part(e.listing,'-',1)=any(string_to_array(${monitoredShops.join(",")},','))
  and (e.kind<>'queue' or (e.source='costco' and e.starts_at between now()-interval '1 minute' and now()
    and e.checked_at=e.starts_at) or (e.source='calendar' and e.starts_at>now() and
    (e.starts_at>now()+interval '5 minutes' or e.checked_at>=e.starts_at-interval '5 minutes')))
  and (e.kind<>'drawing' or e.starts_at is null or e.starts_at>now() or e.checked_at>=e.starts_at)
  and (e.kind in ('drawing','queue') or not exists (
  select 1 from pokemon_retail_events g where g.listing=e.listing and g.kind in ('drawing','queue')
    and g.confirmed and g.valid_until>now() and g.ends_at>now()))`;
// An announced window can outlive a missing badge. It is labelled separately
// and is deliberately absent from the delivery eligibility expression above.
const scheduledOnly = sql`(e.kind='drawing' and e.confirmed and e.valid_until>now()
  and e.starts_at<=now() and e.ends_at>now() and e.checked_at<e.starts_at)`;
export async function liveEvents() {
  if (!hasDatabase()) return [];
  const result = await db().execute<EventRow>(sql`select e.*,e.release_date::text as release_date,
      ${scheduledOnly} as scheduled_only from pokemon_retail_events e
    where ${eligible} or ${scheduledOnly}
    order by starts_at asc nulls last,listing`);
  return result.rows.flatMap((row) => {
    const event = readEvent(row);
    if (!event) return [];
    return [{ ...event, ...(row.valid_until ? { validUntil: new Date(row.valid_until).getTime() } : {}) }];
  });
}

export async function previousCalendar(lane: "queue" | "drawing") {
  if (!hasDatabase()) return [];
  const result = await db().execute<EventRow>(sql`select * from pokemon_retail_events where
    source='calendar' and kind=${lane} and confirmed and starts_at is not null and ends_at>now()
    and checked_at>=now()-interval '40 minutes'`);
  return result.rows.flatMap((row) => readEvent(row) ?? []);
}

export async function recentRetailEvents() {
  if (!hasDatabase()) return [];
  const result = await db().execute<EventRow>(sql`select h.*,h.release_date::text as release_date
    from pokemon_release_history h
    where not h.withdrawn and h.checked_at between now()-interval '30 days' and now()
      and (case when h.kind='queue' and h.source='calendar' then h.starts_at else coalesce(h.ends_at,h.valid_until) end)<=now()
      and not exists (select 1 from pokemon_retail_events e where e.id=h.id and e.confirmed and e.valid_until>now()
        and (e.kind<>'queue' or e.source='costco' or e.starts_at>now()))
    order by h.checked_at desc, h.listing`);
  // Validate historical destinations and prices as of the observation, not
  // today. Expired windows never enter liveEvents() or the dispatch queue.
  return result.rows.flatMap((row) => readEvent(row, new Date(row.checked_at).getTime()) ?? []);
}

const lifetime = { calendar: 35 * 60000, catalog: 90000, amazon: 15 * 60000 };
const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
// Only successful reads supersede a previous observation. Unconfirmed data
// expires independently when a retailer is down. Never synthesize a sale from a drawing.
export async function observeEvents(
  source: Exclude<EventSource, "costco">, keys: string[], events: RetailEvent[], now = Date.now(), lane: "drawing" | "queue" = "drawing",
  closed: string[] = [],
) {
  if (source === "calendar" && events.some((e) => e.kind !== lane || e.scheduledOnly)) throw new Error("Mixed Walmart calendars");
  const valid = events.filter((e) => keys.includes(e.listing) && eventAllowed(e, source, now));
  const ids = valid.map(eventId);
  const checked = iso(now);
  await db().transaction(async (tx) => {
    for (const [i, e] of valid.entries()) {
      const product = retailerListing(e.listing)!.product.id;
      // Only a fresh, final queue confirmation warrants suppressing stock
      // after launch. This expiry is private, never a published closing time.
      const until = e.kind === "queue" && e.startsAt && e.endsAt
        ? (e.startsAt <= now + 300000 ? e.endsAt : Math.min(e.startsAt, now + 20 * 60000))
        : Math.min(now + lifetime[source], e.endsAt ?? Infinity);
      await tx.execute(sql`insert into pokemon_retail_events as prev
        (id,listing,product,kind,source,starts_at,ends_at,price,url,release_date,checked_at,valid_until,confirmed)
        values (${ids[i]},${e.listing},${product},${e.kind},${source},${iso(e.startsAt)},${iso(e.endsAt)},
          ${e.price},${e.url},${e.releaseDate ?? null},${checked},${iso(until)},${source === "calendar"})
        on conflict(id) do update set
          url=excluded.url, ends_at=excluded.ends_at, release_date=excluded.release_date, starts_at=coalesce(excluded.starts_at,prev.starts_at),price=excluded.price,source=excluded.source,
          checked_at=excluded.checked_at,valid_until=excluded.valid_until,
          confirmed=excluded.confirmed or (prev.valid_until>excluded.checked_at and prev.price is not distinct from excluded.price
            and prev.release_date is not distinct from excluded.release_date
            and (prev.confirmed or excluded.checked_at-prev.checked_at>=interval '1 second'))
        where prev.checked_at < excluded.checked_at`);
    }
    // Keep the ID through a short outage so a reappearing offer won't be sent twice.
    if (keys.length)
      await tx.execute(sql`update pokemon_retail_events set valid_until=${checked},confirmed=false
      where source=${source} and checked_at<${checked} and valid_until>${checked}
      ${source === "calendar" ? sql`and kind=${lane}` : sql``}
      ${source === "calendar" && lane === "queue" ? sql`and starts_at>${checked}` : sql``}
      ${source === "calendar" && lane === "drawing" ? sql`and (
        starts_at is null or starts_at>${checked} or checked_at>=starts_at or ends_at<=${checked}
        ${closed.length ? sql`or listing in (${sql.join(closed.map((key) => sql`${key}`), sql`,`)})` : sql``}
        ${valid.length ? sql`or listing in (${sql.join(valid.map((v) => sql`${v.listing}`), sql`,`)})` : sql``}
      )` : sql``}
      and listing in (${sql.join(
        keys.map((k) => sql`${k}`),
        sql`,`,
      )})
      ${
        ids.length
          ? sql`and id not in (${sql.join(
              ids.map((id) => sql`${id}`),
              sql`,`,
            )})`
          : sql``
      }`);
  });
}

// Avoid back-to-back messages if a new watch arrives just before the
// second phase. In that case only the rechecked reminder is useful.
const usefulLead = sql`(e.kind not in ('drawing','queue') or ${phase}='open' or
  e.starts_at>=now() + (case when e.kind='queue' then interval '5 minutes 30 seconds' else interval '30 seconds' end))`;
export async function enqueueEvents() {
  const results = await db()
    .execute(sql`insert into pokemon_deliveries(user_id,listing,appeared,email_attempts,event_id,event_phase)
    select c.user_id,e.listing,now(),case when c.email_enabled then 0 else 3 end,e.id,
      ${phase}
    from pokemon_retail_events e join (${covered}) c on c.product=e.product
    where c.events_enabled and e.kind<>all(c.excluded_routes) and split_part(e.listing,'-',1)<>all(c.excluded_retailers)
      and (e.source<>'costco' or c.created_at<=e.checked_at)
      and ${eligible} and ${usefulLead} and (c.max_price_cents is null or e.price<=c.max_price_cents)
      and (c.email_enabled or exists (select 1 from push_subscriptions s where s.user_id=c.user_id and s.disabled_at is null))
      and not exists (select 1 from pokemon_deliveries d where d.user_id=c.user_id and d.event_id=e.id
        and d.event_phase=${phase})
    on conflict do nothing returning id`);
  return results.rows.length > 0;
}

export async function resolveEventJob(id: string, email: boolean) {
  const result = await db().execute<EventRow & { email: string | null; appeared: string; event_phase: "scheduled" | "open" }>(sql`
    select e.*,e.release_date::text as release_date,d.appeared,d.event_phase,${email ? sql`u.email` : sql`null`} as email
    from pokemon_deliveries d join pokemon_retail_events e on e.id=d.event_id and e.listing=d.listing
    join (${covered}) c on c.user_id=d.user_id and c.product=e.product
    ${email ? sql`join users u on u.id=d.user_id` : sql``}
    where d.id=${id} and d.sent_at is null and d.appeared>now()-interval '2 minutes'
    and c.events_enabled and e.kind<>all(c.excluded_routes) and split_part(e.listing,'-',1)<>all(c.excluded_retailers)
    and ${email ? sql`c.email_enabled and d.email_sent_at is null and d.email_attempts<3` : sql`d.push_sent_at is null and d.attempts<3`}
    and (e.source<>'costco' or c.created_at<=e.checked_at)
    and ${eligible} and (c.max_price_cents is null or e.price<=c.max_price_cents)
    and d.event_phase=${phase} limit 1`);
  const row = result.rows[0];
  const event = row && readEvent(row);
  if (event) return { event, email: row.email, appeared: new Date(row.appeared), phase: row.event_phase };
}

// Separate from catalog and calendar detection. The single Costco worker
// has already matched a human observation to two fresh configuration reads.
export async function publishCostcoQueue(sku: string, witnessed: number, active: boolean) {
  const listing = retailerListing("costco-" + sku);
  if (!listing || listing.store !== "costco" || !Number.isSafeInteger(witnessed) || witnessed <= 0) return;
  const id = listing.key + ":queue:" + witnessed;
  if (!active) {
    await db().execute(sql`update pokemon_retail_events set confirmed=false,valid_until=least(now(),valid_until)
      where id=${id} and source='costco' and confirmed and valid_until>now()`);
    return;
  }
  const time = Date.now();
  if (witnessed > time || time - witnessed >= 60_000) return;
  const stamp = iso(witnessed);
  await db().execute(sql`insert into pokemon_retail_events
    (id,listing,product,kind,source,starts_at,ends_at,price,url,checked_at,valid_until,confirmed)
    select ${id},${listing.key},${listing.product.id},'queue','costco',${stamp}::timestamptz,null,null,
      ${listing.url},${stamp}::timestamptz,${iso(witnessed + 60_000)}::timestamptz,true
    where ${stamp}::timestamptz between now()-interval '1 minute' and now()+interval '1 second'
      and not exists (select 1 from pokemon_retail_events where listing=${listing.key} and source='costco'
        and checked_at>now()-interval '30 minutes')
    on conflict do nothing`);
}
