import { sql } from "drizzle-orm";
import { db, hasDatabase } from "../db";
import { markListed, roomInBatch, sinceOf } from "../alerts/batches";
import { type Plan, type Route, shelfLife } from "./catalog";
import { byKey, targetKey } from "./listings";
import { type Reading, canMonitor, positive } from "./signals";
import { type Rules, validRules } from "./rules";
import { matches } from "./match";

export type Membership = {
  id: string;
  customer: string;
  status: string;
  usd: Plan;
  next_usd: 5 | null;
  until_at: Date;
  canceling: boolean;
  event_at: string;
};
export type Settings = { rules: Rules; email_on: boolean; push_on: boolean; paused: boolean };
export function entitled(sub?: Membership, now = Date.now()): sub is Membership {
  return !!sub && sub.status === "active" && sub.until_at.getTime() > now;
}
export async function member(uid: string) {
  const [subs, prefs] = await Promise.all([
    db()
      .execute<Membership>(sql`select id,customer,status,usd,next_usd,until_at,canceling,event_at from gpu_subscriptions
    where user_id=${uid} order by (status not in ('canceled','incomplete_expired')) desc,created_at desc,updated_at desc limit 1`),
    db().execute<Settings>(sql`select rules,email_on,push_on,paused from gpu_settings where user_id=${uid} limit 1`),
  ]);
  const s = subs.rows[0];
  return {
    sub: s ? { ...s, until_at: new Date(s.until_at) } : undefined,
    settings: prefs.rows[0] as Settings | undefined,
  };
}
export async function activeRules() {
  const rows = await db().execute<{
    usd: Plan;
    rules: Rules;
  }>(sql`select s.usd,p.rules from gpu_settings p join gpu_subscriptions s using(user_id)
  where s.status='active' and s.until_at>now() and not p.paused and (p.email_on or p.push_on)`);
  return rows.rows.filter((r) => validRules(r.rules));
}
export type Observation = { reading: Reading; publish: boolean; confirmed: boolean };
export type Live = { data: Reading; checked: string; valid: boolean };
export function identityOf(r: Reading) {
  const offer = byKey.get(r.key);
  if (!offer || !offer.paths.includes(r.route)) throw new Error("invalid graphics card listing");
  return targetKey(offer, r.route, r.store);
}
export function recent(data: Reading, now: number) {
  const offer = byKey.get(data.key);
  return !!offer && data.observed <= now && now - data.observed < shelfLife(offer.shop);
}
/**
 * A reading carried over from the last confirmed check, for the public pages only. It has no check time
 * (`observed` 0), so a page shows the state without a date. Stock and open queues are never carried, and a
 * third-party price is dropped. A state older than a week is not carried.
 */
export const carried = (data: Reading) => data.observed === 0;
export const carryFor = 7 * 86400_000;
export const carry = (data: Reading): Reading => ({
  ...data,
  observed: 0,
  price: data.state === "marketplace" ? null : data.price,
});
/** What a public page may show: a current reading, or the last confirmed state of a listing that is not for sale. */
export const shown = (data: Reading, now: number) => carried(data) || recent(data, now);
/** The public form of a stored reading: itself while it is current, its carried form after that, or nothing. */
export function publicReading(data: Reading, valid: boolean, now: number): Reading | undefined {
  if (data.state === "unknown") return undefined;
  if (valid && recent(data, now)) return data;
  return !positive(data.state) && now - data.observed < carryFor ? carry(data) : undefined;
}
export function becameEligible(now: Reading, old: Reading | undefined) {
  return (
    !!old &&
    positive(now.state) &&
    old.key === now.key &&
    old.route === now.route &&
    old.store === now.store &&
    old.observed < now.observed &&
    recent(old, now.observed) &&
    canMonitor(old) &&
    (!positive(old.state) || (now.price !== null && old.price !== null && now.price < old.price))
  );
}
export function changedFor(r: Rules, usd: Plan, now: Reading, before: Reading | undefined) {
  return !!before && becameEligible(now, before) && matches(r, usd, now) && !matches(r, usd, before);
}
export async function latestChecks() {
  return (await db().execute<Live>(sql`select data,checked,valid from gpu_live`)).rows;
}
/** What a member is alerted about: one model at one retailer, by route and store. */
const jobOf = (d: Reading) => {
  const o = byKey.get(d.key);
  return o ? [o.shop, o.model, d.route, d.store].join(":") : undefined;
};
export async function recordObservations(batch: Observation[]) {
  if (!batch.length) return;
  const values = batch.map(({ reading: data, publish, confirmed }) => ({
    id: identityOf(data),
    offer: data.key,
    route: data.route,
    store: data.store,
    data,
    checked: data.observed,
    valid: data.state !== "unknown",
    publish,
    confirmed,
  }));
  const encoded = JSON.stringify(values);
  const candidates = values.filter((x) => x.confirmed && positive(x.data.state));
  const source = sql`select * from jsonb_to_recordset(${encoded}::jsonb)
   as v(id text,offer text,route text,store text,data jsonb,checked bigint,valid boolean,publish boolean,confirmed boolean)`;
  const write = (pub: boolean) => sql`
   insert into ${pub ? sql`gpu_public` : sql`gpu_live`} as dest (id,offer,route,store,data,checked,valid)
    select id,offer,route,store,data,checked,valid from (${source}) t where ${pub ? sql`publish` : sql`true`}
   on conflict(id) do update set data=case when excluded.valid then excluded.data else dest.data end,
    checked=excluded.checked,valid=excluded.valid where dest.checked < excluded.checked`;
  // Serialize updates within the single writer. Alert jobs and the observation
  // that created them commit together. Never replay a baseline on startup.
  await db().transaction(async (tx) => {
    const prior = candidates.length
      ? (
          await tx.execute<{ id: string; data: Reading }>(
            sql`select id,data from gpu_live where id in (${sql.join(
              candidates.map((x) => sql`${x.id}`),
              sql`,`,
            )}) for update`,
          )
        ).rows
      : [];
    await tx.execute(write(false));
    // Every job seen on the shelf keeps its batch current, alert or not (lib/alerts/batches.ts).
    const batches = await markListed(
      tx,
      "gpu",
      values.flatMap((x) => {
        const job = x.valid && positive(x.data.state) ? jobOf(x.data) : undefined;
        return job ? [{ job, seen: x.checked }] : [];
      }),
    );
    if (values.some((x) => x.publish)) await tx.execute(write(true));
    const before = new Map(prior.map((p) => [p.id, p.data]));
    const alerts = candidates.filter((c) => becameEligible(c.data, before.get(c.id)));
    if (!alerts.length) return;
    const members = await tx.execute<Settings & { user_id: string; usd: Plan; updated_at: Date }>(sql`
   select user_id,s.usd,p.rules,p.email_on,p.push_on,p.paused,p.updated_at
   from gpu_settings p join gpu_subscriptions s using (user_id)
   where s.status='active' and s.until_at>now() and not p.paused and (p.email_on or p.push_on)`);
    const out = [];
    for (const p of members.rows) {
      if (!validRules(p.rules)) continue;
      for (const x of alerts) {
        const d = x.data,
          o = byKey.get(d.key)!;
        if (
          !recent(d, Date.now()) ||
          new Date(p.updated_at).getTime() > d.observed ||
          !changedFor(p.rules, p.usd, d, before.get(x.id))
        )
          continue;
        for (const channel of ["email", "push"]) {
          if (channel === "push" ? !p.push_on : !p.email_on) continue;
          // Many listings of one card can light up together at one retailer. One job per card,
          // route, retailer, recipient and channel for this wave: the cheapest listing wins.
          out.push({
            user_id: p.user_id,
            channel,
            id: [o.shop, o.model, d.route, d.store].join(":"),
            data: d,
            appeared: d.observed,
            since: sinceOf(batches.get(jobOf(d)!), d.observed),
          });
        }
      }
    }
    if (!out.length) return;
    await tx.execute(sql`insert into gpu_delivery(user_id,id,channel,data,appeared,until_at)
   select distinct on (v.user_id,v.id,v.channel) v.user_id,v.id,v.channel,v.data,v.appeared,
    to_timestamp(v.appeared/1000.0)+interval '60 seconds'
   from jsonb_to_recordset(${JSON.stringify(out)}::jsonb) as v(user_id text,id text,channel text,data jsonb,appeared bigint,since bigint)
   where not exists(select from gpu_delivery j where j.user_id=v.user_id and j.id=v.id and j.channel=v.channel and j.appeared>v.appeared-300000)
    and ${roomInBatch("gpu_delivery")}
   order by v.user_id,v.id,v.channel,(v.data->>'price')::integer asc nulls last on conflict do nothing`);
  });
}

export type PublicCheck = { data: Reading; valid: boolean };
export type Scope = { stores?: string[]; keys?: string[]; routes?: Route[]; since?: number };
function filters(scope: Scope) {
  const clauses = [
    scope.stores?.length
      ? sql`store in (${sql.join(
          scope.stores.map((s) => sql`${s}`),
          sql`,`,
        )})`
      : sql`store=''`,
  ];
  if (scope.keys?.length)
    clauses.push(
      sql`offer in (${sql.join(
        scope.keys.map((s) => sql`${s}`),
        sql`,`,
      )})`,
    );
  if (scope.routes?.length)
    clauses.push(
      sql`route in (${sql.join(
        scope.routes.map((s) => sql`${s}`),
        sql`,`,
      )})`,
    );
  return sql.join(clauses, sql` and `);
}
export async function publicChecks(scope: Scope = {}): Promise<PublicCheck[]> {
  if (!hasDatabase()) return [];
  return (await db().execute<PublicCheck>(sql`select data,valid from gpu_public where ${filters(scope)}`)).rows;
}
export async function publicHistory(scope: Scope = {}, limit = 500) {
  if (!hasDatabase()) return [];
  return (
    await db().execute<{ data: Reading }>(sql`select data from gpu_history where ${filters(scope)}
  and started>=${scope.since ?? Date.now() - 30 * 86400_000} order by started desc, id limit ${limit}`)
  ).rows.map((v) => v.data);
}
/**
 * A stretch in which the retailer itself had a listing to buy. `back` is true only when the reading before it was a
 * known "not to buy" one: the listing came back. The first reading of a listing, a price change while in stock and the
 * first reading after a gap in monitoring are stretches too, and none of them is a restock.
 */
export type Stretch = Reading & { back: boolean };
/** History rows in which the retailer itself had a listing to buy, newest first: the in-stock record. */
export async function publicRestocks(limit = 1500, since = Date.now() - 120 * 86400_000) {
  if (!hasDatabase()) return [];
  return (
    await db().execute<{ data: Stretch }>(sql`select h.data || jsonb_build_object('back', coalesce((
    select p.data->>'state' from gpu_history p where p.id=h.id and p.started<h.started order by p.started desc limit 1
   ) in ('sold-out','unavailable','closed','marketplace'), false)) as data
  from gpu_history h where h.store='' and h.data->>'state' in ('available','low','open') and h.started>=${since}
  order by h.started desc, h.id limit ${limit}`)
  ).rows.map((v) => v.data);
}
