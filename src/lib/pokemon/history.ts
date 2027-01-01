import { amazonContinuityMs, normalMs } from "./cadence";
import { sql } from "drizzle-orm";
import { db, hasDatabase } from "../db";
import { listings, type Listing } from "./catalog";
import { priceGuide } from "./prices";

export const dayMs = 86400000;
export const minimumEvents = 30;
export type ReturnRow = {
  listing: string;
  confirmed_at: string;
  price_cents: number | null;
  outcome: "prior" | "interrupted" | "watching" | "out";
  last_positive: string | null;
  first_negative: string | null;
};
export type LocalRow = {
  warehouse: string;
  checked_at: string;
  status: "NOSTOCK" | "INSTOCK" | "LOWSTOCK";
  restocked: boolean;
};
const catalog = new Map(listings.map((l) => [l.key, l]));

export function observations(rows: ReturnRow[], now: number) {
  const seen = new Set<string>();
  return rows
    .flatMap((r) => {
      const l = catalog.get(r.listing);
      const time = Date.parse(r.confirmed_at);
      const key = r.listing + "/" + time;
      if (!l || !Number.isFinite(time) || time > now || time < now - 30 * dayMs || seen.has(key)) return [];
      seen.add(key);
      const prior = r.outcome === "prior";
      const price =
        !prior && l.store !== "costco" && Number.isSafeInteger(r.price_cents) && r.price_cents! > 0
          ? r.price_cents
          : null;
      const ref = priceGuide(l.product.id);
      const msrp = price !== null && ref.kind === "msrp" ? price <= ref.cents : null;
      const lo = Date.parse(r.last_positive ?? "") - time;
      const hi = Date.parse(r.first_negative ?? "") - time;
      const window =
        r.outcome === "out" && lo >= 0 && hi > lo && (l.store === "amazon" ? hi - lo < amazonContinuityMs : hi - lo <= 45000) && time + hi <= now ? { lo, hi } : null;
      return [{ l, time, price, msrp, window, prior }];
    })
    .sort((a, b) => b.time - a.time || a.l.key.localeCompare(b.l.key));
}
export type Observation = ReturnType<typeof observations>[number];
export function forListings(data: Observation[], items: Listing[]) {
  const keys = new Set(items.map((l) => l.key));
  return data.filter((r) => keys.has(r.l.key));
}
export function median(numbers: number[]) {
  const s = [...numbers].sort((a, b) => a - b);
  if (s.length < minimumEvents) return null;
  return (s[Math.floor(s.length / 2)] + s[Math.floor((s.length - 1) / 2)]) / 2;
}
const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "2-digit",
  hourCycle: "h23",
  weekday: "short",
});
export function trends(records: Observation[]) {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((label) => ({ label, n: 0 }));
  const hours = ["12–6 am", "6 am–noon", "Noon–6 pm", "6 pm–midnight"].map((label) => ({ label, n: 0 }));
  const current = records.filter((r) => !r.prior);
  if (current.length < minimumEvents) return null;
  for (const r of current) {
    const parts = eastern.formatToParts(new Date(r.time));
    days.find((d) => d.label === parts.find((p) => p.type === "weekday")!.value)!.n++;
    hours[Math.floor(Number(parts.find((p) => p.type === "hour")!.value) / 6)].n++;
  }
  return { days, hours, n: current.length };
}
export function localTimeline(rows: LocalRow[], ids: string[], now: number) {
  const active = new Set(ids);
  return rows
    .filter(
      (r) => active.has(r.warehouse) && Date.parse(r.checked_at) <= now && Date.parse(r.checked_at) >= now - 30 * dayMs,
    )
    .sort((a, b) => Date.parse(b.checked_at) - Date.parse(a.checked_at));
}
type History = { events: Observation[]; local: LocalRow[]; asOf: number; since: number };
// One public-only snapshot per warm server. Live status comes from the regular stock path.
let pending: Promise<History | null> | undefined;
let refreshAt = 0;
export function history(): Promise<History | null> {
  if (!hasDatabase()) return Promise.resolve(null);
  if (pending && Date.now() < refreshAt) return pending;
  refreshAt = Date.now() + normalMs;
  pending = readHistory().catch(() => {
    console.warn("Pokémon history unavailable");
    return null;
  });
  return pending;
}
export async function readHistory(): Promise<History | null> {
  const {
    rows: [r],
  } = await db().execute<{ started: string; as_of: string; online: ReturnRow[] | null; local: LocalRow[] | null }>(sql`
    select applied_at as started, now() as as_of,
     (select json_agg(e) from (select listing,confirmed_at,price_cents,outcome,last_positive,first_negative
      from pokemon_online_returns where confirmed_at between now()-interval '30 days' and now()) e) as online,
     (select json_agg(w) from (select warehouse,checked_at,status,restocked from pokemon_warehouse_history
      where checked_at between now()-interval '30 days' and now() order by checked_at desc) w) as local
     from _migrations where name='0035_pokemon_public_history.sql'`);
  if (!r) return null;
  const asOf = new Date(r.as_of).getTime();
  return {
    asOf,
    since: Math.max(asOf - 30 * dayMs, new Date(r.started).getTime()),
    events: observations(r.online ?? [], asOf),
    local: r.local ?? [],
  };
}
export type HistorySnapshot = Awaited<ReturnType<typeof history>>;
