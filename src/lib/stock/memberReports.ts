import { createHash } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { gzipSync, gunzipSync } from "node:zlib";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { PART_INDEX, STORE_INDEX, storeTimeZone } from "../apple/catalog";
import { isPickupPart } from "../apple/pickupParts";
import type { RestockSlotRow } from "./queries";
import { MAX_STORES, NEAREST, WINDOW_DAYS } from "./windows";
import { STATS_DAYS } from "./window";

// The private dashboard sometimes compares a member's own stores with others.
// Ask only for an historical comparison, on demand. The relay has no access
// to account data on the source cluster, and no location or identity is sent.
export type HistoryRequest = { kind: "windows"; stores: string[]; parts: string[] }
  | { kind: "area"; stores: string[]; parts: string[]; zone: string };
export type WindowRow = [string, string, number, number];
export type AreaRow = [string, number, number, number];
export const reportPrefix = "member:report:v1:";
export const requestPrefix = "member:request:v1:";
const normalize = (values: string[]) => [...new Set(values)].sort();
export function reportKey(request: HistoryRequest) {
  const {kind,stores,parts} = request;
  const query = { kind, stores: normalize(stores), parts: normalize(parts), ...(kind === "area" ? {zone:request.zone} : {}) };
  return createHash("sha256").update(JSON.stringify(query)).digest("hex");
}

export function validReport(r: HistoryRequest) {
  if (!r || !Array.isArray(r.stores) || !Array.isArray(r.parts) || !r.stores.length || !r.parts.length ||
      r.stores.length > STORE_INDEX.size || r.parts.length > PART_INDEX.size ||
      !r.parts.every(isPickupPart) || !r.stores.every(s => STORE_INDEX.has(s))) return false;
  if (r.kind === "windows") return r.stores.length <= MAX_STORES + NEAREST;
  return r.kind === "area" && r.stores.every(s => storeTimeZone(STORE_INDEX.get(s)!) === r.zone);
}

export function encodeReport(rows: WindowRow[] | AreaRow[]) {
  return gzipSync(JSON.stringify(rows), { level: 2 }).toString("base64");
}
async function result(id: string) {
  const res = await db().execute<{body: string}>(sql`
    select value->>'body' as body from poller_state
      where key = ${reportPrefix + id} and updated_at > now() - interval '5 minutes'`);
  const data = res.rows[0]?.body;
  return data ? JSON.parse(gunzipSync(Buffer.from(data,"base64"), {maxOutputLength: 16 * 1024 * 1024}).toString("utf8")) : null;
}

// The only callers are the paid account view and authenticated pickup-window
// route. Each distinct group is computed once for five minutes. When the
// relay has no answer, omit the comparison instead of reporting zero stock.
export function memberReport(request: HistoryRequest & { kind: "area" }): Promise<AreaRow[] | null>;
export function memberReport(request: HistoryRequest & { kind: "windows" }): Promise<WindowRow[] | null>;
export async function memberReport(request: HistoryRequest): Promise<WindowRow[] | AreaRow[] | null> {
  if (!validReport(request)) return null;
  const id = reportKey(request);
  const hit = await result(id);
  if (hit) return hit;
  await db().execute(sql`
    insert into poller_state(key,value,updated_at)
      values (${requestPrefix + id}, ${JSON.stringify(request)}::jsonb, now())
    on conflict(key) do update set updated_at=excluded.updated_at
      where poller_state.updated_at < now() - interval '10 seconds'`);
  for (const wait of [240, 350, 500, 800]) {
    await pause(wait);
    const found = await result(id);
    if (found) return found;
  }
  return null;
}

// Same bins as restockPattern and restockSlots. A location has one drop per
// ten-minute bucket, even if several phone configurations returned together.
export function areaFor(rows: AreaRow[], own: string[]) {
  const mine = new Set(own);
  const byHour = Array<number>(24).fill(0);
  const byWeekday = Array<number>(7).fill(0);
  const slots = new Map<string, RestockSlotRow>();
  let total = 0;
  for (const [store, dow, min, n] of rows) {
    total += n;
    byHour[Math.floor(min / 60)] += n;
    byWeekday[dow] += n;
    if (mine.has(store)) continue;
    const slot = Math.floor(min / 15);
    const k = store + ":" + slot;
    const v = slots.get(k) ?? {store, slot, drops: 0, mins: 0};
    v.drops++;
    v.mins += min;
    slots.set(k, v);
  }
  return { pattern: {total, byHour, byWeekday}, slots: [...slots.values()].map(v => ({...v,mins:v.mins/v.drops})) };
}

export const areaSql = `
  with ev as (
    select store_number as store, at at time zone $3 as t
    from availability_events where store_number=any($1::text[]) and part_number=any($2::text[])
    and not first_seen and kind='restock' and at > now()-interval '${STATS_DAYS} days' and at <= now()
  ), clock as (
    select store, t::date as d, (extract(hour from t)*60 + extract(minute from t))::int as m from ev
  )
  select store, extract(dow from d)::int as dow, min(m) as minute, count(*)::int as drops
  from clock group by store, d, m/10`;

export const windowsSql = `
  select e.store_number as store, e.part_number as part, (extract(epoch from e.at)*1000)::float8 as start_ms,
         (extract(epoch from coalesce(e.next_at,greatest(e.at,st.last_available_at)))*1000)::float8 as end_ms
  from (
    select store_number,part_number,kind,at,lead(at) over(partition by store_number,part_number order by at,id) as next_at
    from availability_events where not first_seen and at > now()-interval '${WINDOW_DAYS} days' and at <= now()
      and store_number=any($1::text[]) and part_number=any($2::text[])
  ) e left join store_sku_status st using(store_number,part_number)
  where e.kind='restock'`;
