import { cache } from "react";
import { sharePublic } from "./publicCache";
import { hasDatabase } from "../db";
import { type Reading } from "./signals";
import { publicChecks, publicReading, publicHistory, publicRestocks, recent, type Stretch } from "./store";
import { byKey } from "./listings";
import { type Base, baseOf } from "./match";

// The public rows arrive five minutes after the reading. A minute of shared cache costs nothing in freshness.
const pullNational = sharePublic("online", 60, () => publicChecks());
const pullHistory = sharePublic("history", 300, () => publicHistory());
const pullRestocks = sharePublic("restocks", 300, () => publicRestocks());
/**
 * `current`: the latest public reading per listing, by its key. A reading too old to count is carried without a
 * check time and without a price, and an in-stock one is dropped. `base`: the lowest current price per troy ounce
 * of each group. `past`: every change of state or price on record in the last 120 days, newest first.
 * `restocks`: the rows in which Costco had the listing to buy. A row is a restock only when its `back` is true.
 */
export type Snapshot = { at: number; current: Map<string, Reading>; base: Base; past: Reading[]; restocks: Stretch[] };
export const emptySnapshot = (): Snapshot => ({ at: Date.now(), current: new Map(), base: {}, past: [], restocks: [] });
const here = cache(async (): Promise<Snapshot> => {
  if (!hasDatabase()) return emptySnapshot();
  const [us, past, restocks] = await Promise.all([
    pullNational().catch(() => []),
    pullHistory().catch(() => []),
    pullRestocks().catch(() => []),
  ]);
  const at = Date.now(),
    current = new Map<string, Reading>();
  const known = (r: Reading) => byKey.has(r.key);
  for (const data of us) {
    const shown = known(data) ? publicReading(data, at) : undefined;
    if (shown) current.set(data.key, shown);
  }
  return {
    at,
    current,
    base: baseOf(
      us.filter((r) => known(r) && recent(r, at)),
      at,
    ),
    past: past.filter(known),
    restocks: restocks.filter(known),
  };
});
export const snapshot = () => here();
export type StockView = { time: number; data: Reading[]; base: Base };
/** The current public readings and the lowest price per ounce of each group: what the live board and the setup read. */
export async function national(): Promise<StockView> {
  const rows = hasDatabase() ? await pullNational() : [];
  const time = Date.now();
  const data = rows.filter((r) => byKey.has(r.key) && recent(r, time) && r.state !== "unknown");
  return { time, data, base: baseOf(data, time) };
}
