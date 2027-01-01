import { publicNow } from "./publicCycle";
import { normalMs } from "./cadence";
import { sql } from "drizzle-orm";
import { db, hasDatabase } from "../db";
import { listings, type Listing } from "./catalog";
import { warehouseItem, warehouseKey } from "./costcoReadings";
import type { Merchant, Point, Route, SeenState } from "./offer";
import type { RetailEvent } from "./events";

export type Quoted = {
  listing: string;
  merchant: Merchant;
  route: Route;
  first: number;
  last: number;
  low: number;
  high: number;
  sum: number;
  n: number;
  latest: number;
  seller: string | null;
  lowAt: number;
  highAt: number;
  lowState: SeenState;
  lastState: SeenState;
};
export type Activity = {
  listing: string;
  route: Route;
  first: number;
  last: number;
  state: SeenState;
  mentions: number;
  positive: number | null;
  sellers: number;
};
export type Release = {
  listing: string;
  kind: RetailEvent["kind"];
  first: number;
  last: number;
  starts: number | null;
  ends: number | null;
  cents: number | null;
  withdrawn: boolean;
  validUntil?: number;
  releaseDate: string | null;
};
export type Spot = {
  listing: string;
  day: string;
  at: number | null;
  kind: "single" | "invitation" | "catalog" | "comparison";
  merchant: Merchant;
  seller: string | null;
  cents: number;
  offers: number;
  area: string | null;
};
export type HistoryItem = {
  quotes: Quoted[];
  activity: Activity[];
  events: Release[];
  spots: Spot[];
  confirmed: number | null;
  confirmedPrice: number | null;
  confirmedLow: number | null;
};
export type Market = {
  items: Map<string, HistoryItem>;
  checks: Map<string, { first: number; last: number }>;
};
export type MarketData = Market | null;

export function recentCostcoQueues(market: MarketData, now = publicNow()) {
  const observed = new Map<string, Release>();
  for (const [key, data] of market?.items ?? []) {
    if (!key.startsWith("costco-")) continue;
    const event = data.events.find(e => e.listing === key && e.kind === "queue" && !e.withdrawn &&
      e.starts === e.last && e.last <= now && now - e.last < 60000 && (e.validUntil ?? 0) > now);
    if (event) observed.set(key, event);
  }
  return observed;
}
// Seller-list snapshots can establish a new low. Only the minimum survived
// some early comparisons, so do not average those minima as individual offers.
export function recordedRange(data: Pick<HistoryItem, "quotes" | "spots">, merchant?: Merchant) {
  const pool = data.quotes.filter((q) => !merchant || q.merchant === merchant);
  const extra = data.spots.filter((s) => s.kind !== "invitation" && (!merchant || s.merchant === merchant));
  const quote = summarize(pool);
  const spot = extra.reduce<Spot | undefined>((best, s) => (!best || best.cents > s.cents ? s : best), undefined);
  if (!quote && !spot) return;
  const lowSpot = spot && (!quote || spot.cents < quote.low) ? spot : undefined;
  const peak = extra.reduce<Spot | undefined>((a, r) => (!a || r.cents > a.cents ? r : a), undefined);
  const highSpot = peak && (!quote || peak.cents > quote.high) ? peak : undefined;
  return {
    low: lowSpot?.cents ?? quote!.low,
    lowSpot,
    high: highSpot?.cents ?? quote!.high,
    highSpot,
    quote,
  };
}
export function summarize(rows: Quoted[]) {
  if (!rows.length) return;
  const n = rows.reduce((n, r) => n + r.n, 0);
  const best = rows.reduce((a, r) => (r.low < a.low || (r.low === a.low && r.lowAt < a.lowAt) ? r : a));
  const peak = rows.reduce((a, r) => (r.high > a.high || (r.high === a.high && r.highAt < a.highAt) ? r : a));
  const latest = rows.reduce((a, r) => (r.last > a.last ? r : a));
  return {
    n,
    low: best.low,
    lowAt: best.lowAt,
    best,
    high: peak.high,
    highAt: peak.highAt,
    average: Math.round(rows.reduce((sum, r) => sum + r.sum, 0) / n),
    first: Math.min(...rows.map((r) => r.first)),
    latest,
  };
}

// Each priced run belongs to exactly one seller and one buying option.
// Combine its options only within the same listing and seller identity.
export function namedSellers(data: HistoryItem) {
  type Seller = { seller: string; merchant: Merchant; quotes: Quoted[]; spots: Spot[] };
  const groups = new Map<string, Seller>();
  function group(seller: string, merchant: Merchant) {
    const key = merchant + "/" + seller;
    const rows = groups.get(key) ?? { seller, merchant, quotes: [], spots: [] };
    groups.set(key, rows);
    return rows;
  }
  for (const q of data.quotes) if (q.seller) group(q.seller, q.merchant).quotes.push(q);
  for (const s of data.spots) if (s.seller && s.kind === "single") group(s.seller, s.merchant).spots.push(s);
  return [...groups]
    .map(([key, rows]) => {
      const range = recordedRange(rows)!;
      return {
        key,
        seller: rows.seller,
        merchant: rows.merchant,
        low: range.low,
        high: range.high,
        n: range.quote?.n ?? 0,
        average: range.quote?.average ?? null,
        latest: range.quote?.latest,
        spot: rows.spots[0],
      };
    })
    .sort((a, b) => (b.latest?.last ?? 0) - (a.latest?.last ?? 0) || a.key.localeCompare(b.key));
}

// All current pages share a small public summary. Account and alert tables are
// intentionally outside the read path. Each price episode counts once, regardless
// of observation frequency or stock-only flips at the same seller and price.
export async function readMarket(): Promise<Market> {
  const items: Market["items"] = new Map(
    listings.map((l) => [
      l.key,
      {
        quotes: [],
        activity: [],
        events: [],
        spots: [],
        confirmed: null,
        confirmedPrice: null,
        confirmedLow: null,
      },
    ]),
  );
  const {
    rows: [data],
  } = await db().execute<{
    quotes: Quoted[] | null;
    activity: Activity[] | null;
    events: Release[] | null;
    spots: Spot[] | null;
    confirmed: { listing: string; at: number; cents: number | null; low: number | null }[] | null;
    checks: { source: string; first: number; last: number }[] | null;
  }>(sql`
    with changes as (
      select *, (lag(row(merchant,seller,cents,route)) over(partition by listing order by first_at)
        is distinct from row(merchant,seller,cents,route)) as changed
      from pokemon_listing_history where track in ('listing','signal') and cents is not null
        and route in ('shipping','preorder','store') and last_at<=now()
    ), prices as (
      select listing,merchant,route,seller,min(cents) as low,max(cents) as high,
        sum(cents) filter(where changed) as sum,count(*) filter(where changed) as n,
        min(first_at) as first_at,max(last_at) as last_at,
        (array_agg(first_at order by cents,first_at))[1] as low_at,
        (array_agg(first_at order by cents desc,first_at))[1] as high_at,
        (array_agg(state order by cents,first_at))[1] as low_state,
        (array_agg(state order by last_at desc))[1] as last_state,
        (array_agg(cents order by last_at desc))[1] as latest
      from changes group by listing,merchant,route,seller
    ), paths as (
      select listing,route,min(first_at) as first_at,max(last_at) as last_at,
        (array_agg(state order by last_at desc))[1] as state,
        count(distinct seller) as sellers,
        count(*) filter(where state not in ('no_invitation','not_listed','no_offer','ended')) as mentions,
        max(last_at) filter(where state in ('available','store','invitation','preorder','drawing','scheduled')) as positive
      from pokemon_listing_history where last_at<=now() group by listing,route
    )
    select
      (select json_agg(x) from (select listing,merchant,route,low,high,sum,n,seller,latest,
        extract(epoch from first_at)*1000 as first,extract(epoch from last_at)*1000 as last,
        extract(epoch from low_at)*1000 as "lowAt",extract(epoch from high_at)*1000 as "highAt",
        low_state as "lowState",last_state as "lastState"
        from prices) x) as quotes,
      (select json_agg(x) from (select listing,route,mentions,sellers,state,
        extract(epoch from first_at)*1000 as first,extract(epoch from last_at)*1000 as last,
        extract(epoch from positive)*1000 as positive from paths) x) as activity,
      (select json_agg(x) from (select distinct on(listing) listing,price_cents as cents,
        min(price_cents) filter(where price_cents>0) over(partition by listing) as low,
        extract(epoch from checked_at)*1000 as at
        from pokemon_offer_changes where state='available' and checked_at<=now()
        order by listing,checked_at desc) x) as confirmed,
      (select json_agg(x) from (select listing,kind,price as cents,withdrawn,release_date::text as "releaseDate",
        extract(epoch from valid_until)*1000 as "validUntil",
        extract(epoch from first_seen)*1000 as first,extract(epoch from checked_at)*1000 as last,
        extract(epoch from starts_at)*1000 as starts,extract(epoch from ends_at)*1000 as ends
        from pokemon_release_history where checked_at<=now() order by checked_at desc) x) as events,
      (select json_agg(x) from (select listing,observed_day::text as day,
        extract(epoch from observed_at)*1000 as at,kind,merchant,seller,cents,offers,area
        from pokemon_price_checks where observed_day<=(now() at time zone 'UTC')::date
        order by observed_day desc) x) as spots,
      (select json_agg(x) from (select source,extract(epoch from first_at)*1000 as first,
        extract(epoch from last_at)*1000 as last from pokemon_route_checks where last_at<=now()) x) as checks`);
  for (const q of data.quotes ?? []) items.get(q.listing)?.quotes.push(q);
  for (const a of data.activity ?? []) items.get(a.listing)?.activity.push(a);
  for (const e of data.events ?? []) items.get(e.listing)?.events.push(e);
  for (const s of data.spots ?? []) items.get(s.listing)?.spots.push(s);
  for (const c of data.confirmed ?? []) {
    const entry = items.get(c.listing);
    if (entry) {
      entry.confirmed = c.at;
      entry.confirmedPrice = c.cents;
      entry.confirmedLow = c.low;
    }
  }
  return { items, checks: new Map((data.checks ?? []).map((c) => [c.source, c])) };
}
let refreshing: Promise<MarketData> | undefined,
  refreshAt = 0;
export function offerHistory(): Promise<MarketData> {
  if (!hasDatabase()) return Promise.resolve(null);
  if (refreshing && Date.now() < refreshAt) return refreshing;
  refreshAt = Date.now() + normalMs;
  refreshing = readMarket().catch(() => {
    console.warn("Pokémon offer summary unavailable");
    return null;
  });
  return refreshing;
}

export type TimelinePoint = Omit<Point, "track"> & {
  track: Point["track"] | "warehouse";
  warehouse?: string | null;
  level?: "INSTOCK" | "LOWSTOCK" | "NOSTOCK" | null;
};
export type Timeline = { rows: TimelinePoint[]; older?: number; before?: number } | null;
export function historyCursor(raw?: string | string[]) {
  return typeof raw === "string" && /^\d{13}$/.test(raw) && Number(raw) <= Date.now() ? Number(raw) : undefined;
}
// Stable cursors keep new observations from pushing older ones off a page.
// Ties are included in full (two designs can share an observation time).
const currentPages = new Map<string, { expires: number; result: Promise<Timeline> }>();
export function offerTimeline(items: Listing[], before?: number, location?: string, asOf = publicNow()): Promise<Timeline> {
  if (!items.length || !hasDatabase()) return Promise.resolve(null);
  const warehouse =
    items.length === 1 && items[0].key === "costco-" + warehouseItem && location && warehouseKey(location)
      ? location
      : undefined;
  if (before) return timelinePage(items, Math.min(before, asOf), warehouse, asOf);
  const key = items.map((l) => l.key).join(",") + "/" + (warehouse ?? "");
  const prior = currentPages.get(key);
  if (prior && prior.expires > Date.now()) return prior.result;
  const result = timelinePage(items, undefined, warehouse, asOf);
  currentPages.set(key, { expires: Date.now() + normalMs, result });
  return result;
}
async function timelinePage(items: Listing[], before: number | undefined, warehouse: string | undefined, asOf: number): Promise<Timeline> {
  if (!items.length || !hasDatabase()) return null;
  try {
    const scope = sql.join(
      items.map((i) => sql`${i.key}`),
      sql`,`,
    );
    const until = sql`to_timestamp(${before ?? asOf}::float8/1000)`;
    // Only the warehouse-tracked bundle has local history. National views
    // include returns, never all the initial out-of-stock readings as a batch.
    const local =
      items.length === 1 && items[0].key === "costco-" + warehouseItem
        ? sql`union all
          (select ${items[0].key}::text,'warehouse','store','store','direct',null,null,
             checked_at,checked_at,null,null,warehouse,status from pokemon_warehouse_history
             where ${warehouse ? sql`warehouse=${warehouse}` : sql`restocked`} and checked_at < ${until}
             order by checked_at desc fetch first 16 rows with ties)`
        : sql``;
    const { rows } = await db().execute<TimelinePoint>(sql`
      with observations as (
        (select listing,track,route,state,merchant,seller,cents,first_at,
          case when last_at <= to_timestamp(${asOf}::float8 / 1000) then last_at else first_at end as last_at,
          starts_at,ends_at,
          null::text as warehouse,null::text as level
          from pokemon_listing_history where listing in (${scope}) and first_at < ${until}
          order by first_at desc fetch first 16 rows with ties)
        union all
        (select listing,'confirmed','shipping',state,
           case when listing like 'target-%' then 'unspecified' else 'direct' end,null,price_cents,
           checked_at,checked_at,null,null,null,null
           from pokemon_offer_changes where listing in (${scope}) and state='available' and checked_at < ${until}
           order by checked_at desc fetch first 16 rows with ties)
        ${local}
      )
      select listing,track,route,state,merchant,seller,cents,warehouse,level,
        (extract(epoch from first_at)*1000)::float8 as first,
        (extract(epoch from last_at)*1000)::float8 as last,
        (extract(epoch from starts_at)*1000)::float8 as starts,
        (extract(epoch from ends_at)*1000)::float8 as ends
        from observations
        order by first_at desc,listing,track,warehouse`);
    return visibleTimeline(rows, before);
  } catch {
    console.warn("Pokémon listing timeline unavailable");
    return null;
  }
}


export function visibleTimeline(rows: TimelinePoint[], before?: number): NonNullable<Timeline> {
  // If a group straddles the boundary, start the next page at its first row.
  const extra = rows[15]?.first;
  const visible = extra
    ? rows.filter((r) => r.first > extra || (extra === rows[0].first && r.first === extra))
    : rows;
  return { rows: visible, before, older: extra ? visible.at(-1)?.first : undefined };
}

// The dashboard uses a separate path. These are only the same public rows
// as timelinePage, batched by listing and warehouse for the first page.
export async function readFirstPages() {
  const { rows } = await db().execute<TimelinePoint>(sql`
    with recent as (
      select listing,track,route,state,merchant,seller,cents,first_at,last_at,starts_at,ends_at,
        null::text as warehouse, null::text as level,
        rank() over(partition by listing order by first_at desc) as position
        from pokemon_listing_history where first_at<now()
      union all
      select listing,'confirmed','shipping',state,
        case when listing like 'target-%' then 'unspecified' else 'direct' end,null,price_cents,
        checked_at,checked_at,null,null,null,null,rank() over(partition by listing order by checked_at desc)
        from pokemon_offer_changes where state='available' and checked_at<now()
      union all
      select ${"costco-" + warehouseItem}::text,'warehouse','store','store','direct',null,null,
        checked_at,checked_at,null,null,warehouse,status,rank() over(partition by warehouse order by checked_at desc)
        from pokemon_warehouse_history where checked_at<now()
      union all
      select ${"costco-" + warehouseItem}::text,'returns','store','store','direct',null,null,
        checked_at,checked_at,null,null,warehouse,status,rank() over(order by checked_at desc)
        from pokemon_warehouse_history where restocked and checked_at<now()
    )
    select listing,track,route,state,merchant,seller,cents,warehouse,level,
      (extract(epoch from first_at)*1000)::float8 as first,
      (extract(epoch from last_at)*1000)::float8 as last,
      (extract(epoch from starts_at)*1000)::float8 as starts,
      (extract(epoch from ends_at)*1000)::float8 as ends
      from recent where position<=16 order by first_at desc,listing,track,warehouse`);
  const pages = new Map<string, TimelinePoint[]>();
  const active = new Set(listings.map(l => l.key));
  for (const row of rows) {
    if (!active.has(row.listing)) continue;
    const key = row.track === "warehouse" ? "warehouse:" + row.warehouse : row.listing;
    if (String(row.track) === "returns") row.track = "warehouse";
    const group = pages.get(key) ?? [];
    group.push(row);
    pages.set(key, group);
  }
  return pages;
}
