import { sql } from "drizzle-orm";
import { db, hasDatabase } from "../db";
import { plans, byId, listings, type Listing, type Retailer } from "./catalog";
import { validCaps, type PriceCaps } from "./options";
import { normalizeExclusions, validRetailerSelection } from "./retailerFilter";
import { hasEventRoutes, memberRouteExclusions, validRoutes, type AlertRoute } from "./alertRoutes";
import { allowsLocal, areaOnly, isArea, type VerifiedArea } from "./local";
import { amazonWindowMs, normalMs } from "./cadence";
import { transition, type Stock, type Reading } from "./signals";
import { amazonRecoveryBatch } from "./amazonRecovery";

// Drizzle's raw SQL adapter leaves timestamptz columns as strings.
function asStock(row: Stock): Stock {
  return { ...row, checked_at: new Date(row.checked_at), last_restock: row.last_restock ? new Date(row.last_restock) : null };
}
type PublicSample = Stock & { scheduled_at: number };
type StockRow = Stock & { public_sample: PublicSample | null; calendar_kind?: string; stable_price: number | null; price_changed_at: string | null };
const activeListings = new Set(listings.map((l) => l.key));

// Only the private snapshot producer needs the latest observations across
// tiers. Setup coverage continues to use its own regular samples.
export async function inventory(forDelayedPublication = false) {
  const map = new Map<string, Stock>();
  if (!hasDatabase()) return map;
  const result = await db().execute<{ public_sample: PublicSample; guard?: string }>(
    sql`select ${forDelayedPublication ? sql`jsonb_build_object(
      'listing',listing,'checked_at',checked_at,'state',state,'price',price,
      'candidate',candidate,'streak',streak,'last_restock',last_restock)` : sql`public_sample`} as public_sample,
      case when listing like 'walmart-%' then (
      select min(e.kind) from pokemon_retail_events e where e.listing=pokemon_stock.listing
      and e.kind in ('drawing','queue') and e.confirmed and e.valid_until>now() and e.ends_at>now()
    ) end as guard from pokemon_stock where ${forDelayedPublication ? sql`true` : sql`public_sample is not null`}`,
  );
  // Retired listings may still have historical samples in the database.
  for (const { public_sample: row, guard } of result.rows) {
    if (guard && [row.state, row.candidate].some((state) => state === "available" || state === "preorder")) {
      const state = guard === "drawing" ? "drawing" : "unverified";
      if (activeListings.has(row.listing)) map.set(row.listing, asStock({ ...row, state, candidate: state, price: null }));
      continue;
    }
    if (activeListings.has(row.listing)) map.set(row.listing, asStock(row));
  }
  return map;
}

export type Membership = {
  id: string;
  customer: string;
  usd: number;
  until_at: Date;
  canceling: boolean;
  status: string;
  next_usd: number | null;
};
// Honor an existing $30 subscription or an already-paid checkout. Only the
// public catalog can offer a new plan. Web and worker read the same limits.
const paidPlans = [...plans, { usd: 30, limit: 20 }];
export function paidLimit(usd: number) {
  return paidPlans.find((p) => p.usd === usd)?.limit ?? 0;
}

export function allowance(sub?: Membership) {
  return sub && sub.status === "active" && new Date(sub.until_at).getTime() > Date.now()
    ? paidLimit(sub.usd)
    : 0;
}
export async function pokemonSubscription(uid: string) {
  const [sub] = (
    await db().execute<Membership>(
      sql`select * from pokemon_subscriptions where user_id=${uid} and status not in ('canceled','incomplete_expired') order by (status='active') desc,until_at desc limit 1`,
    )
  ).rows;
  return sub ? { ...sub, until_at: new Date(sub.until_at) } : undefined;
}
export async function membership(uid: string) {
  const sub = await pokemonSubscription(uid);
  const watches = (await db().execute<{ product: string; max_price_cents: number | null }>(
    sql`select product,max_price_cents from pokemon_watches where user_id=${uid} order by created_at,product`,
  )).rows.filter((w) => byId.has(w.product));
  const ids = watches.map((w) => w.product);
  const caps: Record<string, number> = Object.fromEntries(
    watches.flatMap((w) => w.max_price_cents == null ? [] : [[w.product, w.max_price_cents]]),
  );
  const [prefs] = (await db().execute<{ email_enabled: boolean; events_enabled: boolean; excluded_retailers: string[]; excluded_routes: string[]; nearby: VerifiedArea | null }>(
    sql`select email_enabled,events_enabled,excluded_retailers,excluded_routes,nearby from pokemon_preferences where user_id=${uid}`,
  )).rows;
  return {
    sub,
    nearby: areaOnly(prefs?.nearby),
    ids, limit: allowance(sub), caps,
    emailEnabled: prefs?.email_enabled === true,
    eventsEnabled: prefs?.events_enabled === true,
    excludedRetailers: normalizeExclusions(prefs?.excluded_retailers),
    excludedRoutes: sub || prefs || ids.length ? memberRouteExclusions(prefs?.excluded_routes, !!prefs?.events_enabled) : [],
  };
}

export async function setPokemonEvents(uid: string, enabled: boolean) {
  await db().transaction(async tx => {
    await tx.execute(sql`insert into pokemon_preferences (user_id,events_enabled) values (${uid},${enabled})
      on conflict(user_id) do update set events_enabled=excluded.events_enabled`);
    if (!enabled) await tx.execute(sql`update pokemon_deliveries set sent_at=now(),attempts=3,email_attempts=3
      where user_id=${uid} and event_id is not null and sent_at is null`);
  });
}

export async function setPokemonEmail(uid: string, enabled: boolean) {
  await db().transaction(async (tx) => {
    await tx.execute(sql`insert into pokemon_preferences (user_id,email_enabled) values (${uid},${enabled})
      on conflict(user_id) do update set email_enabled=excluded.email_enabled`);
    if (!enabled) await tx.execute(sql`update pokemon_deliveries set email_attempts=3
      where user_id=${uid} and sent_at is null and email_sent_at is null and email_attempts<3`);
  });
}

export async function saveSelection(
  uid: string, ids: string[], caps?: PriceCaps, excludedRetailers?: Retailer[], excludedRoutes?: AlertRoute[],
  nearby?: VerifiedArea | null,
) {
  if (new Set(ids).size !== ids.length || ids.some((id) => !byId.has(id))) return false;
  if (caps && !validCaps(ids, caps)) return false;
  return db().transaction(async (tx) => {
    const sub = (
      await tx.execute<Membership>(
        sql`select * from pokemon_subscriptions where user_id=${uid} and status='active' order by until_at desc limit 1 for update`,
      )
    ).rows[0];
    const max = allowance(sub);
    if (!max || ids.length > max) return false;
    // Products, retailers and routes are one decision. A stale tab changing
    // just one part must not silently reset any other part.
    const [prefs] = (await tx.execute<{ excluded_retailers: string[]; excluded_routes: string[]; events_enabled: boolean; nearby: VerifiedArea | null }>(
      sql`select excluded_retailers,excluded_routes,events_enabled,nearby from pokemon_preferences where user_id=${uid} for update`,
    )).rows;
    const excluded = excludedRetailers ?? normalizeExclusions(prefs?.excluded_retailers);
    const routes = excludedRoutes ?? memberRouteExclusions(prefs?.excluded_routes, !!prefs?.events_enabled);
    if (nearby && (!isArea(nearby) || !allowsLocal(ids, excluded) || !nearby.warehouses.length)) return false;
    const area = allowsLocal(ids, excluded) ? (nearby === undefined ? prefs?.nearby : nearby) : null;
    if (!validRetailerSelection(ids, excluded) || !validRoutes(ids, excluded, routes, !!area)) return false;
    if ((nearby !== undefined || prefs?.nearby) && (area || prefs?.nearby)) {
      const change = await tx.execute(sql`insert into pokemon_preferences(user_id,nearby)
        values(${uid},${area ? JSON.stringify(area) : null}::jsonb)
        on conflict(user_id) do update set nearby=excluded.nearby
        where pokemon_preferences.nearby is distinct from excluded.nearby returning user_id`);
      if (change.rows.length) await tx.execute(sql`update pokemon_deliveries set sent_at=now(),attempts=3,email_attempts=3
        where user_id=${uid} and warehouse_id is not null and sent_at is null`);
    }
    if (excludedRoutes !== undefined) {
      const disabled = sql`string_to_array(${routes.join(",")}, ',')`;
      await tx.execute(sql`insert into pokemon_preferences (user_id,events_enabled,excluded_routes)
        values (${uid},${hasEventRoutes(routes)},${disabled})
        on conflict(user_id) do update set events_enabled=excluded.events_enabled,excluded_routes=excluded.excluded_routes`);
      if (routes.length) await tx.execute(sql`update pokemon_deliveries j set sent_at=now(),attempts=3,email_attempts=3
        where j.user_id=${uid} and j.sent_at is null and (
          (j.event_id is null and j.warehouse_id is null and 'shipping'=any(${disabled})) or
          exists (select 1 from pokemon_retail_events e where e.id=j.event_id and e.kind=any(${disabled})))`);
    }
    if (excludedRetailers !== undefined) {
      const stores = sql`string_to_array(${excluded.join(",")}, ',')`;
      await tx.execute(sql`insert into pokemon_preferences (user_id,excluded_retailers) values (${uid},${stores})
        on conflict(user_id) do update set excluded_retailers=excluded.excluded_retailers`);
      // Cancel both channels, including delayed retries, even if the member
      // turns the retailer back on before the next dispatch loop.
      if (excluded.length) await tx.execute(sql`update pokemon_deliveries set sent_at=now(),attempts=3,email_attempts=3
        where user_id=${uid} and sent_at is null and split_part(listing,'-',1)=any(${stores})`);
    }
    // Old tabs that omit caps should preserve the ceilings on retained items.
    const prices = caps ?? Object.fromEntries((await tx.execute<{ product: string; max_price_cents: number | null }>(
      sql`select product,max_price_cents from pokemon_watches where user_id=${uid}`,
    )).rows.map((r) => [r.product, r.max_price_cents]));
    await tx.execute(sql`delete from pokemon_watches where user_id=${uid}`);
    for (const [i, id] of ids.entries())
      await tx.execute(
        sql`insert into pokemon_watches(user_id,product,created_at,max_price_cents) values (${uid},${id},now()+${i} * interval '1 microsecond',${prices[id] ?? null})`,
      );
    return true;
  });
}

// Check again at dispatch. A canceled, expired or downgraded subscription cannot deliver.
export const covered = sql`
 select w.user_id,w.product,w.max_price_cents,w.created_at,p.email_enabled,p.events_enabled,p.nearby,
   coalesce(p.excluded_retailers,'{}'::text[]) as excluded_retailers,
   coalesce(p.excluded_routes,'{}'::text[]) as excluded_routes
 from pokemon_subscriptions s
 left join pokemon_preferences p on p.user_id=s.user_id
 cross join lateral (select user_id,product,max_price_cents,created_at from pokemon_watches
 where user_id=s.user_id order by created_at,product limit case s.usd
   ${sql.join(paidPlans.map((p) => sql`when ${p.usd} then ${p.limit}::int`), sql` `)}
   else 0 end) w
 where s.status='active' and s.until_at>now()`;

// Accelerated samples only serve shipping alerts. Preorders share the
// regular public samples and the other event monitors run independently.
export async function paidListingCoverage() {
  const { rows } = await db().execute<{ product: string; excluded_retailers: string[]; ceiling: number | null }>(
    sql`select product,excluded_retailers,
      case when bool_or(max_price_cents is null) then null else max(max_price_cents) end as ceiling
      from (${covered}) c where 'shipping'<>all(c.excluded_routes) group by product,excluded_retailers`,
  );
  const paid = new Set<string>();
  // The union only determines whether another check is useful. The outbox
  // and sender still verify each user's current routes, plan and own ceiling.
  const amazonCaps = new Map<string, number>();
  for (const listing of listings) {
    for (const row of rows) {
      if (row.product !== listing.product.id || row.excluded_retailers.includes(listing.store)) continue;
      paid.add(listing.key);
      if (listing.store !== "amazon") break;
      amazonCaps.set(listing.key, Math.max(amazonCaps.get(listing.key) ?? 0, row.ceiling ?? Infinity));
    }
  }
  return { paid, amazonCaps };
}

export async function paidListingKeys() {
  return (await paidListingCoverage()).paid;
}

// The direct worker confirms a change before committing it to its outbox.
// Replaying an outbox entry must not move time backwards or re-arm a restock.
// Its online availability response does not include a current sale price.
export async function recordCostcoOnline(
  listing: Listing,
  available: boolean,
  restocked: boolean,
  observed: Date,
  publicStart: number | null = null,
): Promise<boolean> {
  if (listing.store !== "costco" || !listings.some((l) => l.store === "costco" && l.key === listing.key &&
      l.sku === listing.sku && l.product.id === listing.product.id)) throw new Error("Invalid Costco listing");
  if (typeof available !== "boolean" || typeof restocked !== "boolean" || (restocked && !available))
    throw new Error("Invalid Costco online observation");
  const at = observed.toISOString();
  const state = available ? "available" : "unavailable";
  return db().transaction(async (tx) => {
    const [prev] = (await tx.execute<StockRow>(
      sql`select * from pokemon_stock where listing=${listing.key} for update`,
    )).rows;
    const old = prev && asStock(prev);
    if (old && old.checked_at >= observed) return false;
    const notify = restocked && old?.state === "unavailable";
    // Keep the regular setup sample independent of faster alert checks.
    const prior = prev?.public_sample ?? null;
    const publish = publicStart !== null && Number.isSafeInteger(publicStart) && publicStart > 0 &&
      publicStart <= observed.getTime() && (!prior || publicStart - prior.scheduled_at >= normalMs);
    const sample: PublicSample | null = publish ? {
      listing: listing.key, state, candidate: state, streak: 2, price: null,
      scheduled_at: publicStart, checked_at: observed,
      last_restock: available && prior?.state === "unavailable" &&
        observed.getTime() - new Date(prior.checked_at).getTime() <= 45_000
        ? observed : (prior?.last_restock ?? null),
    } : prior;
    const last = notify ? at : (old?.last_restock?.toISOString() ?? null);
    const saved = await tx.execute(sql`
      insert into pokemon_stock(listing,checked_at,state,price,candidate,streak,last_restock,public_sample)
        values (${listing.key},${at},${state},null,${state},2,${last},${sample ? JSON.stringify(sample) : null}::jsonb)
      on conflict(listing) do update set checked_at=excluded.checked_at,state=excluded.state,price=null,
        candidate=excluded.candidate,streak=excluded.streak,last_restock=excluded.last_restock,
        public_sample=excluded.public_sample,stable_price=null,price_changed_at=null
      where pokemon_stock.checked_at < excluded.checked_at returning listing`);
    if (!notify || !saved.rows.length) return false;
    const jobs = await tx.execute(sql`
      insert into pokemon_deliveries(user_id,listing,appeared,email_attempts)
        select e.user_id,${listing.key},${at},case when e.email_enabled then 0 else 3 end
        from (${covered}) e
        where e.product=${listing.product.id} and 'costco'<>all(e.excluded_retailers)
          and 'shipping'<>all(e.excluded_routes) and e.max_price_cents is null
        on conflict do nothing returning id`);
    return jobs.rows.length > 0;
  });
}

// Rate-limit by request start so response-time jitter cannot skip a normal round.
// Confirmation and last_restock are independent of any intervening paid observations.
function publicSample(
  prev: PublicSample | null, listing: Listing, obs: Reading, now: Date, scheduledAt: number,
  recovery: ReturnType<typeof amazonRecoveryBatch>,
): PublicSample {
  if (prev && scheduledAt - prev.scheduled_at < normalMs) return prev;
  const prior = prev ? asStock(prev) : undefined;
  const elapsed = prior ? now.getTime() - prior.checked_at.getTime() : Infinity;
  const reset = prior && ((listing.store === "amazon" ? elapsed >= amazonWindowMs() : elapsed > 45_000) ||
    (obs.state === "available" && prior.price !== obs.price));
  const previous = reset ? { ...prior, streak: 0 } : prior;
  const next = listing.store === "amazon" ? recovery.check("public", listing.key, previous, obs, now) : transition(previous, obs, now);
  return {
    listing: listing.key,
    scheduled_at: scheduledAt,
    checked_at: now,
    state: next.state,
    candidate: obs.state,
    streak: next.streak,
    price: obs.price,
    last_restock: next.alert ? now : (prior?.last_restock ?? null),
  };
}

// Preserve the last trusted observation, but disqualify pending notifications.
// A response from a newer request must never be invalidated by an old failure.
export async function interruptBatch(group: Listing[], start: number) {
  const keys = group.filter((l) => l.store !== "costco").map((l) => l.key);
  if (!keys.length) return;
  await db().execute(sql`update pokemon_stock set candidate='unknown',streak=0
    where listing in (${sql.join(keys.map((k) => sql`${k}`), sql`,`)})
      and checked_at<=${new Date(start).toISOString()} and candidate<>'unknown'`);
}

// The worker holds the cluster-wide advisory lock. Persist each response in one transaction.
export async function recordBatch(
  batch: { listing: Listing; reading: Reading }[],
  now = new Date(),
  scheduledAt = now.getTime(),
  watched: ReadonlySet<string> = new Set(),
  amazonFast = false,
) {
  const published = new Set<string>();
  const amazonPending: { listing: Listing; price: number }[] = [];
  // Ignore in-flight observations for listings removed from the catalog.
  batch = batch.filter(({ listing }) => activeListings.has(listing.key));
  if (!batch.length) return { notify: false, published, amazonPending };
  const at = now.toISOString();
  const recovery = amazonRecoveryBatch();
  const result = await db().transaction(async (tx) => {
    const calendar = batch.some(({ listing }) => listing.store === "walmart")
      ? sql`(select min(e.kind) from pokemon_retail_events e where e.listing=pokemon_stock.listing and e.kind in ('drawing','queue')
          and e.confirmed and e.valid_until>now() and e.ends_at>now())`
      : sql`null`;
    const existing = await tx.execute<StockRow>(
      sql`select *,${calendar} as calendar_kind from pokemon_stock where listing in (${sql.join(
        batch.map(({ listing: l }) => sql`${l.key}`),
        sql`,`,
      )}) for update`,
    );
    const previous = new Map(existing.rows.map((r) => [r.listing, r]));
    const alerts: { listing: Listing; price: number; from: number | null }[] = [];
    const values = batch.flatMap(({ listing: l, reading: obs }) => {
      const row = previous.get(l.key);
      const old = row ? asStock(row) : undefined;
      if (old && old.checked_at >= now) return [];
      // Walmart can label a drop IN_STOCK before anyone can check out.
      if (row?.calendar_kind && ["available", "preorder"].includes(obs.state))
        obs = { state: row.calendar_kind === "drawing" ? "drawing" : "unverified", price: null };
      // Price and availability must agree across independent checks. A late
      // result, rapid replay or price change starts a new confirmation pair.
      const age = old ? now.getTime() - old.checked_at.getTime() : Infinity;
      if (obs.state === "available" && (obs.price == null || !Number.isSafeInteger(obs.price) || obs.price <= 0))
        obs = { state: "unverified", price: null };
      // Amazon's minute cadence needs jitter room on both streams. A missed
      // minute, a transport error or a price change still breaks a pair.
      const gap = l.store === "amazon" ? age >= amazonWindowMs() : age > (watched.has(l.key) ? 30_000 : 45_000);
      const restart = old && (age < 1000 || gap || (obs.state === "available" && obs.price !== old.price));
      const baseline = old && restart ? { ...old, streak: 0 } : old;
      const next = l.store === "amazon" ? recovery.check("member", l.key, baseline, obs, now) : transition(baseline, obs, now);
      if (l.store === "amazon" && obs.state === "available" && obs.price !== null && next.streak === 1)
        amazonPending.push({ listing: l, price: obs.price });
      const last = next.alert ? at : (old?.last_restock?.toISOString() ?? null);
      // Keep a separate confirmed baseline for a continuous first-party offer.
      // One downward spike cannot trigger a price alert or reset the baseline.
      const continuing = old?.state === "available" && next.state === "available" &&
        now.getTime() - old.checked_at.getTime() < (l.store === "amazon" ? amazonWindowMs() : 90000);
      let stable = continuing ? row?.stable_price ?? null : null;
      let changedAt = continuing ? row?.price_changed_at ?? null : null;
      if (next.state === "available" && obs.state === "available" && obs.price != null && obs.price > 0) {
        if (next.alert) alerts.push({ listing: l, price: obs.price, from: null });
        if (next.streak === 2 && old?.price === obs.price && stable !== obs.price) {
          if (stable !== null && stable > obs.price)
            alerts.push({ listing: l, price: obs.price, from: stable });
          stable = obs.price;
          changedAt = at;
        }
      }
      const prior = row?.public_sample ?? null;
      const sample = amazonFast && l.store === "amazon" ? prior : publicSample(prior, l, obs, now, scheduledAt, recovery);
      if (sample !== prior) published.add(l.key);
      return [sql`(${l.key},${at},${next.state},${obs.price},${obs.state},${next.streak},${last},${sample ? JSON.stringify(sample) : null}::jsonb,${stable},${changedAt})`];
    });
    if (!values.length) return { notify: false, published, amazonPending };
    await tx.execute(sql`insert into pokemon_stock(listing,checked_at,state,price,candidate,streak,last_restock,public_sample,stable_price,price_changed_at)
      values ${sql.join(values, sql`,`)}
      on conflict(listing) do update set checked_at=excluded.checked_at,state=excluded.state,price=excluded.price,
      candidate=excluded.candidate,streak=excluded.streak,last_restock=excluded.last_restock,
      public_sample=excluded.public_sample,stable_price=excluded.stable_price,price_changed_at=excluded.price_changed_at`);
    for (const { listing: l, price, from } of alerts)
      await tx.execute(sql`insert into pokemon_deliveries(user_id,listing,appeared,email_attempts,price_from)
        select e.user_id,${l.key},${at},case when e.email_enabled then 0 else 3 end,${from}::integer
        from (${covered}) e
        where e.product=${l.product.id} and ${l.store}<>all(e.excluded_retailers) and 'shipping'<>all(e.excluded_routes)
          and (e.max_price_cents is null or e.max_price_cents>=${price})
          ${from === null ? sql`` : sql`and e.max_price_cents<${from}`}
        on conflict do nothing`);
    return { notify: alerts.length > 0, published, amazonPending };
  });
  recovery.commit();
  return result;
}
