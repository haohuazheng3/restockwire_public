import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "../src/lib/db";
import { listings } from "../src/lib/pokemon/catalog";
import { normalMs } from "../src/lib/pokemon/cadence";
import { warehouses } from "../src/lib/pokemon/costcoDirectory";
import { warehouseReadings } from "../src/lib/pokemon/costcoReadings";
import { liveEvents, recentRetailEvents } from "../src/lib/pokemon/eventStore";
import { inventory } from "../src/lib/pokemon/store";
import { readHistory } from "../src/lib/pokemon/history";
import { readMarket, readFirstPages } from "../src/lib/pokemon/offerHistory";
import { publicListing } from "../src/app/pokemon/[[...parts]]/publicListing";
import { pack, snapshotKey, type PublicData } from "../src/lib/pokemon/publicSnapshot";
import type { Revisions } from "../src/lib/pokemon/publicCycle";

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("base64url").slice(0, 14);
const storeCodes = { INSTOCK: "1", LOWSTOCK: "2", NOSTOCK: "0", UNKNOWN: "?" } as const;
const sorted = (rows: unknown[]) => rows.map(r => JSON.stringify(r)).sort();

// Unchanged quotes and check clocks must not force a full page reload.
// Price, seller, route, event window, a new history entry or a change in
// confidence must. Digests are embargoed together with the actual readings.
export function revisions(data: PublicData, at: number): Revisions {
  const result: Revisions = { at, until: at + normalMs, listings: {}, stores: {} };
  function boundary(ms?: number | null) {
    if (ms && ms > at) result.until = Math.min(result.until, ms);
  }
  for (const event of data.notices) {
    boundary(event.validUntil);
    boundary(event.endsAt);
    boundary(event.startsAt);
    if (event.kind === "queue" && event.startsAt === event.checkedAt) boundary(event.checkedAt + 60_000);
  }
  for (const item of listings) {
    const key = item.key;
    const sample = publicListing(item, data.stock, at);
    if (sample.state !== "unknown") boundary((sample.at?.getTime() ?? 0) + 90_001);
    const offers = data.market.items.get(key);
    const digest = hash([
      sample.state, sample.price, sample.restock, Boolean(sample.at),
      sorted(data.notices.filter(e => e.listing === key).map(e => [
        e.kind,e.url,e.price,e.startsAt,e.endsAt,e.releaseDate,e.scheduledOnly,!!e.startsAt && e.startsAt <= at,
      ])),
      sorted(data.past.filter(e => e.listing === key)),
      data.history.events.filter(e => e.l.key === key).map(e => [e.time,e.price,e.window,e.prior]),
      offers?.confirmed, offers?.confirmedLow, offers?.confirmedPrice, offers?.spots,
      sorted(offers?.quotes.map(({ last, ...q }) => [q, Math.floor(last / 86400000)]) ?? []),
      sorted(offers?.activity.map(a => [a.first,a.route,a.sellers,a.state,a.mentions]) ?? []),
      sorted(offers?.events.map(e => [e.first,e.kind,e.starts,e.ends,e.cents,e.withdrawn,e.releaseDate]) ?? []),
      (data.timeline.get(key) ?? []).map(record => ({ ...record, last: undefined })),
    ]);
    result.listings[key] = [digest, sample.at?.getTime() ?? 0];
  }
  for (const [id, reading] of data.local) {
    const seen = reading.checkedAt ? Date.parse(reading.checkedAt) : 0;
    if (reading.status !== "UNKNOWN") boundary(seen + 30 * 60_000 + 1);
    result.stores[id] = [storeCodes[reading.status], seen];
  }
  return result;
}

export async function preparePublicSnapshot() {
  // Freeze all tiers together. This write has no customer-facing read path
  // until the server releases the snapshot after the full embargo.
  const [history, market] = await Promise.all([readHistory(), readMarket()]);
  if (!history) throw new Error("Public history unavailable");
  const [timeline, local] = await Promise.all([readFirstPages(), warehouseReadings(warehouses.map(w => w.id), true)]);
  const [notices, past, stock] = await Promise.all([liveEvents(), recentRetailEvents(), inventory(true)]);
  if (!stock.size) throw new Error("Public stock unavailable");
  const data = { stock, local, history, market, notices, past, timeline };
  const rev = revisions(data, Date.now());
  return { revisions: rev, payload: pack({ ...data, revisions: rev }) };
}

export async function publishPublicSnapshot() {
  const { revisions: rev, payload } = await preparePublicSnapshot();
  if (rev.at + normalMs <= Date.now()) return;
  await db().execute(sql`
    insert into poller_state(key,value,updated_at)
      values (${snapshotKey(rev.at)},${JSON.stringify({ at: rev.at, until: rev.until, payload })}::jsonb,clock_timestamp())
    on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at
      where (poller_state.value->>'at')::bigint < ${rev.at}`);
}
