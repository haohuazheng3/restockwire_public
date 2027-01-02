import { sql } from "drizzle-orm";
import { db, hasDatabase } from "../db";
import { markListed, roomInBatch, sinceOf } from "../alerts/batches";
import { type Plan, shelfLife } from "./catalog";
import { byKey } from "./listings";
import { type Reading, known, positive } from "./signals";
import { type Rules, validRules } from "./rules";
import { type Base, baseOf, matches } from "./match";

export type Membership = {
  id: string;
  customer: string;
  status: string;
  usd: Plan;
  next_usd: 10 | null;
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
      .execute<Membership>(sql`select id,customer,status,usd,next_usd,until_at,canceling,event_at from gold_subscriptions
    where user_id=${uid} order by (status not in ('canceled','incomplete_expired')) desc,created_at desc,updated_at desc limit 1`),
    db().execute<Settings>(sql`select rules,email_on,push_on,paused from gold_settings where user_id=${uid} limit 1`),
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
  }>(sql`select s.usd,p.rules from gold_settings p join gold_subscriptions s using(user_id)
  where s.status='active' and s.until_at>now() and not p.paused and (p.email_on or p.push_on)`);
  return rows.rows.filter((r) => validRules(r.rules));
}
/** One reading for the members' table. `confirmed` marks a change that a second answer agreed with. */
export type Observation = { reading: Reading; confirmed: boolean };
export type Live = { data: Reading; checked: string; valid: boolean };
export function identityOf(r: Reading) {
  if (!byKey.has(r.key)) throw new Error("invalid gold listing");
  return r.key;
}
/** A reading is current while its listing would not have been read again twice over. */
export function recent(data: Reading, now: number) {
  return data.observed <= now && now - data.observed < shelfLife(data.hot);
}
/**
 * A reading carried over from the last check, for the public pages only. It has no check time (`observed` 0) and
 * no price, so a page shows the state without a date. Stock is never carried, and nothing is carried past a week.
 */
export const carried = (data: Reading) => data.observed === 0;
export const carryFor = 7 * 86400_000;
export const carry = (data: Reading): Reading => ({ ...data, observed: 0, price: null });
/** The public form of a stored reading: itself while it is current, its carried form after that, or nothing. */
export function publicReading(data: Reading, now: number): Reading | undefined {
  if (data.state === "unknown") return undefined;
  if (recent(data, now)) return data;
  return !positive(data.state) && now - data.observed < carryFor ? carry(data) : undefined;
}
/** The longest pause between two readings of a listing across which a change still counts as one. */
export const bridge = 6 * 3600_000;
export function becameEligible(now: Reading, old: Reading | undefined) {
  return (
    !!old &&
    positive(now.state) &&
    old.key === now.key &&
    old.observed < now.observed &&
    now.observed - old.observed < bridge &&
    known(old) &&
    (!positive(old.state) || (now.price !== null && old.price !== null && now.price < old.price))
  );
}
export function changedFor(r: Rules, now: Reading, before: Reading | undefined, base: Base) {
  return !!before && becameEligible(now, before) && matches(r, now, base) && !matches(r, before, base);
}
export async function latestChecks() {
  return (await db().execute<Live>(sql`select data,checked,valid from gold_live`)).rows;
}
/** An alert is queued only while the reading behind it is this fresh. */
export const alertWindow = 60_000;
export async function recordObservations(batch: Observation[]) {
  if (!batch.length) return;
  const values = batch.map(({ reading: data, confirmed }) => ({
    id: identityOf(data),
    data,
    checked: data.observed,
    valid: data.state !== "unknown",
    confirmed,
  }));
  const candidates = values.filter((x) => x.confirmed && positive(x.data.state));
  // Serialize updates within the single writer. Alert jobs and the observation that created them commit
  // together. Never replay a baseline on startup.
  await db().transaction(async (tx) => {
    const prior = candidates.length
      ? (
          await tx.execute<{ id: string; data: Reading }>(
            sql`select id,data from gold_live where id in (${sql.join(
              candidates.map((x) => sql`${x.id}`),
              sql`,`,
            )}) for update`,
          )
        ).rows
      : [];
    await tx.execute(sql`
   insert into gold_live as dest (id,offer,route,store,data,checked,valid)
    select id,id,'shipping','',data,checked,valid from jsonb_to_recordset(${JSON.stringify(values)}::jsonb)
     as v(id text,data jsonb,checked bigint,valid boolean)
   on conflict(id) do update set data=case when excluded.valid then excluded.data else dest.data end,
    checked=excluded.checked,valid=excluded.valid where dest.checked < excluded.checked`);
    // Every group seen on the shelf keeps its batch current, alert or not (lib/alerts/batches.ts).
    const batches = await markListed(
      tx,
      "gold",
      values.flatMap((x) => {
        const l = x.valid && positive(x.data.state) ? byKey.get(x.data.key) : undefined;
        return l ? [{ job: l.group, seen: x.checked }] : [];
      }),
    );
    const before = new Map(prior.map((p) => [p.id, p.data]));
    const alerts = candidates.filter((c) => becameEligible(c.data, before.get(c.id)));
    if (!alerts.length) return;
    const all = await tx.execute<{ data: Reading }>(sql`select data from gold_live`);
    const base = baseOf(
      all.rows.map((r) => r.data),
      Date.now(),
    );
    const members = await tx.execute<Settings & { user_id: string; updated_at: Date }>(sql`
   select user_id,p.rules,p.email_on,p.push_on,p.paused,p.updated_at
   from gold_settings p join gold_subscriptions s using (user_id)
   where s.status='active' and s.until_at>now() and not p.paused and (p.email_on or p.push_on)`);
    const out = [];
    for (const p of members.rows) {
      if (!validRules(p.rules)) continue;
      for (const x of alerts) {
        const d = x.data,
          l = byKey.get(d.key)!;
        if (
          Date.now() - d.observed > alertWindow ||
          new Date(p.updated_at).getTime() > d.observed ||
          !changedFor(p.rules, d, before.get(x.id), base)
        )
          continue;
        for (const channel of ["email", "push"]) {
          if (channel === "push" ? !p.push_on : !p.email_on) continue;
          // Costco often puts several listings of one kind back at once. One job per group, recipient and
          // channel for this wave: the cheapest listing wins.
          out.push({
            user_id: p.user_id,
            channel,
            id: l.group,
            data: d,
            appeared: d.observed,
            since: sinceOf(batches.get(l.group), d.observed),
          });
        }
      }
    }
    if (!out.length) return;
    await tx.execute(sql`insert into gold_delivery(user_id,id,channel,data,appeared,until_at)
   select distinct on (v.user_id,v.id,v.channel) v.user_id,v.id,v.channel,v.data,v.appeared,
    to_timestamp(v.appeared/1000.0)+interval '60 seconds'
   from jsonb_to_recordset(${JSON.stringify(out)}::jsonb) as v(user_id text,id text,channel text,data jsonb,appeared bigint,since bigint)
   where not exists(select from gold_delivery j where j.user_id=v.user_id and j.id=v.id and j.channel=v.channel and j.appeared>v.appeared-300000)
    and ${roomInBatch("gold_delivery")}
   order by v.user_id,v.id,v.channel,(v.data->>'price')::integer asc nulls last on conflict do nothing`);
  });
}
/** Releases readings to the public table. The worker calls it once a reading is five minutes old. */
export async function publish(rows: Reading[]) {
  const values = rows.filter(known).map((data) => ({ id: identityOf(data), data, checked: data.observed }));
  if (!values.length) return;
  await db().execute(sql`
   insert into gold_public as dest (id,offer,route,store,data,checked,valid)
    select id,id,'shipping','',data,checked,true from jsonb_to_recordset(${JSON.stringify(values)}::jsonb)
     as v(id text,data jsonb,checked bigint)
   on conflict(id) do update set data=excluded.data,checked=excluded.checked,valid=true
    where dest.checked < excluded.checked`);
}

export async function publicChecks(): Promise<Reading[]> {
  if (!hasDatabase()) return [];
  return (await db().execute<{ data: Reading }>(sql`select data from gold_public where valid`)).rows.map((v) => v.data);
}
/** Every public change of state or price, newest first. */
export async function publicHistory(since = Date.now() - 120 * 86400_000, limit = 4000) {
  if (!hasDatabase()) return [];
  return (
    await db().execute<{ data: Reading }>(sql`select data from gold_history
  where started>=${since} order by started desc, id limit ${limit}`)
  ).rows.map((v) => v.data);
}
/**
 * A stretch in which Costco had a listing to buy. `back` is true only when the reading before it was a known
 * "not to buy" one: the listing came back. `until` is when it was next read as not to buy, null while it lasts.
 * The first reading of a listing and a price change while in stock are stretches too, and neither is a restock.
 */
export type Stretch = Reading & { back: boolean; until: number | null };
export async function publicRestocks(limit = 1500, since = Date.now() - 120 * 86400_000) {
  if (!hasDatabase()) return [];
  return (
    await db().execute<{ data: Stretch }>(sql`select h.data || jsonb_build_object('back', coalesce((
    select p.data->>'state' from gold_history p where p.id=h.id and p.started<h.started order by p.started desc limit 1
   ) in ('sold-out','unavailable'), false), 'until', (
    select n.started from gold_history n where n.id=h.id and n.started>h.started and n.data->>'state'<>'available'
    order by n.started limit 1)) as data
  from gold_history h where h.data->>'state'='available' and h.started>=${since}
  order by h.started desc, h.id limit ${limit}`)
  ).rows.map((v) => v.data);
}
