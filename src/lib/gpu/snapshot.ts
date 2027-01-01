import { cache } from "react";
import { sharePublic } from "./publicCache";
import { hasDatabase } from "../db";
import { type Reading } from "./signals";
import { publicChecks, publicReading, publicHistory, publicRestocks, recent, identityOf, type Stretch } from "./store";
import { byKey, type Offer } from "./listings";
import type { Route } from "./catalog";

// The public lanes read every two to five minutes. A minute of shared cache costs nothing in freshness.
const pullNational = sharePublic("online", 60, () => publicChecks());
const pullHistory = sharePublic("history", 300, () => publicHistory({}, 2000));
const pullRestocks = sharePublic("restocks", 300, () => publicRestocks());
/**
 * `current`: the latest public reading per listing and route, keyed by identityOf(). `past`: every change on record in
 * the last 30 days, newest first (at most 2000). `restocks`: only the rows in which the retailer itself had the card to
 * buy, newest first, last 120 days: one row per stretch at one price. A row is a restock only when its `back` is true.
 */
export type Snapshot = { at: number; current: Map<string, Reading>; past: Reading[]; restocks: Stretch[] };
const here = cache(async (): Promise<Snapshot> => {
  const current = new Map<string, Reading>();
  if (!hasDatabase()) return { current, past: [], restocks: [], at: Date.now() };
  const [us, past, restocks] = await Promise.all([
    pullNational().catch(() => []),
    pullHistory().catch(() => []),
    pullRestocks().catch(() => []),
  ]);
  const at = Date.now();
  for (const { data, valid } of us) {
    // A check that gave no answer leaves the last confirmed state on the page, without a check time.
    const shown = byKey.has(data.key) ? publicReading(data, valid, at) : undefined;
    if (shown) current.set(identityOf(data), shown);
  }
  const known = (r: Reading) => byKey.has(r.key);
  return { at, current, past: past.filter(known), restocks: restocks.filter(known) };
});
export const snapshot = () => here();
export const emptySnapshot = (): Snapshot => ({ at: Date.now(), current: new Map(), past: [], restocks: [] });
export type Cell = { offer: Offer; route: Route; data?: Reading };
export type StockView = { time: number; data: Reading[] };
export async function national(): Promise<StockView> {
  const rows = hasDatabase() ? await pullNational() : [];
  const time = Date.now();
  return {
    time,
    data: rows
      .filter(
        (r) => r.valid && !r.data.store && recent(r.data, time) && byKey.has(r.data.key) && r.data.state !== "unknown",
      )
      .map((r) => r.data),
  };
}
