import { cache } from "react";
import { sharePublic } from "./publicCache";
import { sql } from "drizzle-orm";
import { db, hasDatabase } from "../db";
import { type Reading, type State } from "./signals";
import { type PublicCheck, publicChecks, publicHistory, publicReading, recent, identityOf } from "./store";
import { byKey, type Offer, type Route } from "./catalog";
import type { Place } from "./places";
import type { LocalRestock } from "./restocks";

type Compact = [string, string, State, number | null, number, boolean];
const pullLocal = sharePublic("locations", 55, async (): Promise<Compact[]> => {
  // Bound the size and share the same public directory read across every
  // region. No account data or membership samples are part of this cache.
  const { rows } = await db().execute<PublicCheck>(
    sql`select data,valid from ps5_public where store<>'' and checked>${Date.now() - 24 * 3600000} order by id`,
  );
  return rows.map(({ data: d, valid }) => [d.key, d.store, d.state, d.price, d.observed, valid]);
});
const pullNational = sharePublic("online", 10, () => publicChecks());
const pullHistory = sharePublic("history", 60, () => publicHistory({}, 1500));
const pullLocalHistory = sharePublic(
  "store-history",
  90,
  async (key: string, id: string) => {
    const keys = [...byKey.values()].filter((o) => o.shop === key).map((o) => o.key);
    return await publicHistory({ stores: [id], keys }, 150);
  },
  { limit: 32, keepEmpty: true },
);
const recentLocal = sharePublic(
  "store-finds",
  90,
  async () => {
    const { rows } = await db().execute<{
      data: Reading;
    }>(sql`select data from ps5_history where store<>'' and started>=${Date.now() - 30 * 86400000}
   and data->>'state' in ('available','low') order by started desc limit 600`);
    return rows.map((r) => r.data);
  },
  { keepEmpty: true },
);
// Local restocks: a store reading with stock right after one without, and the first later reading without stock.
// A first reading has nothing before it and is never one. Same public rows as the history above, no account data.
const pullRestocks = sharePublic(
  "store-restocks",
  300,
  async (): Promise<LocalRestock[]> => {
    const { rows } = await db().execute<{ offer: string; store: string; started: string }>(
      sql`select offer, store, started from (
        select offer, store, started, data->>'state' as state, lag(data->>'state') over w as before
        from ps5_history where store<>'' and started>=${Date.now() - 90 * 86400000}
        window w as (partition by offer, route, store order by started)
      ) x
      where state in ('available','low','open') and before is not null and before not in ('available','low','open')
      order by started desc limit 8000`,
    );
    return rows.map((r) => [r.offer, r.store, Number(r.started)]);
  },
  { keepEmpty: true },
);
export type Snapshot = {
  at: number;
  current: Map<string, Reading>;
  past: Reading[];
  localFinds: Reading[];
  /** Only on the pages that list local restocks: a state, city or store page and a state’s restock page. */
  restocks?: LocalRestock[];
};
const here = cache(async (): Promise<Snapshot> => {
  const current = new Map<string, Reading>();
  if (!hasDatabase()) return { current, past: [], localFinds: [], at: Date.now() };
  const [us, local, past, localFinds] = await Promise.all([
    pullNational().catch(() => []),
    pullLocal().catch(() => []),
    pullHistory().catch(() => []),
    recentLocal().catch(() => []),
  ]);
  const at = Date.now();
  const add = (r: Reading, valid: boolean) => {
    // A check that gave no answer leaves the last confirmed state on the page, without a check time.
    const shown = byKey.has(r.key) ? publicReading(r, valid, at) : undefined;
    if (shown) current.set(identityOf(r), shown);
  };
  for (const { data, valid } of us) add(data, valid);
  for (const [key, store, state, price, observed, valid] of local) {
    const target = key.startsWith("target:");
    add(
      {
        key,
        store,
        state,
        price,
        observed,
        seller: target ? "Target" : "Costco",
        route: target ? "pickup" : "in-store",
      },
      valid,
    );
  }
  return { at, current, past, localFinds };
});
export async function snapshot(place?: Place, local = false): Promise<Snapshot> {
  const [snap, history, restocks] = await Promise.all([
    here(),
    place && hasDatabase() ? pullLocalHistory(place.shop, place.id).catch(() => []) : null,
    local && hasDatabase() ? pullRestocks().catch(() => [] as LocalRestock[]) : undefined,
  ]);
  const base = restocks ? { ...snap, restocks } : snap;
  return history ? { ...base, past: [...base.past, ...history].sort((a, b) => b.observed - a.observed) } : base;
}
export type Cell = { offer: Offer; route: Route; place?: Place; data?: Reading };
export type StockView = { time: number; data: Reading[] };
export async function national(): Promise<StockView> {
  const rows = hasDatabase() ? await pullNational() : [];
  const time = Date.now();
  return {
    time,
    data: rows
      .filter(
        (r) =>
          r.valid && !r.data.store && recent(r.data, time, true) && byKey.has(r.data.key) && r.data.state !== "unknown",
      )
      .map((r) => r.data),
  };
}
