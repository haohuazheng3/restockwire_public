/** Only public product identifiers leave RestockWire. Do not send any account or subscription data. */
export function memberPairs(targets: Map<string, string[]>) {
  const stores: string[] = [];
  const parts: string[] = [];
  for (const [store, items] of targets) {
    for (const part of new Set(items)) {
      stores.push(store);
      parts.push(part);
    }
  }
  return { stores, parts };
}

// Zip the arrays. Independent ANY lists would query a cross product and leak unrelated configurations.
// Re-read the small set, including an old baseline when a member adds a store during a quiet period.
export const statusQuery = `
  select s.store_number, s.part_number, s.status, s.quote, s.since, s.last_checked_at,
    s.last_changed_at, s.last_available_at, s.pending_status, s.pending_since, s.pending_seen
  from unnest($1::text[], $2::text[]) as wanted(store_number,part_number)
  join store_sku_status s using(store_number,part_number)
  order by s.store_number, s.part_number`;

// Use the same source snapshot for the watermark and for the events it covers.
// Even when an account has no watches the watermark advances, so activating a
// new store cannot create a notification for an earlier, unmonitored batch.
// Include other storage and colour options at the store, only for the retained phone.
export const eventsQuery = `
  with head as (select coalesce(max(id),0) as newest from availability_events)
  select head.newest, e.id, e.store_number, e.part_number, e.kind, e.quote, e.at, e.sweep_id, e.first_seen, e.seen_until
  from head left join availability_events e on
    e.store_number = any($2::text[]) and e.part_number = any($3::text[])
    and (e.id > $1 or e.at > now() - interval '10 minutes')
  order by e.id`;

// Historical backfill serves the dashboard only. It never enters the notification path.
export const backfillQuery = `
  select id, store_number, part_number, kind, quote, at, sweep_id, first_seen, seen_until
  from availability_events
  where store_number = any($1::text[]) and part_number = any($3::text[]) and at > now() - interval '30 days' and id <= $2
  order by id`;

export function relayLag(now: number, statusTick: number, eventTick: number, newestCheck: number | null) {
  return Math.max(0, Math.round((now - Math.min(statusTick, eventTick, newestCheck ?? now)) / 1000));
}
