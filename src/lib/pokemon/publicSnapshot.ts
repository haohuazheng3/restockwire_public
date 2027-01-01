import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { sql } from "drizzle-orm";
import { db, hasDatabase } from "../db";
import { listings } from "./catalog";
import type { Stock } from "./signals";
import type { WarehouseReading } from "./costcoReadings";
import type { RetailEvent } from "./events";
import type { HistorySnapshot } from "./history";
import type { Market, TimelinePoint } from "./offerHistory";
import { normalMs } from "./cadence";
import { publicDelayMs, publicNow, type Revisions } from "./publicCycle";

export type Notice = RetailEvent & { checkedAt: number; validUntil?: number };
export type PublicData = {
  stock: Map<string, Stock>;
  notices: Notice[];
  past: Notice[];
  local: Map<string, WarehouseReading>;
  history: NonNullable<HistorySnapshot>;
  market: Market;
  timeline: Map<string, TimelinePoint[]>;
};

export type PublicSnapshot = PublicData & { revisions: Revisions };
// Reuse a bounded ring. The previous deployment's single, immediate snapshot
// cannot be selected, even while a new deployment is warming up.
const slots = Math.ceil(publicDelayMs / normalMs) + 6;
const publicKeys = Array.from({ length: slots }, (_, i) => "pokemon:public:v2:" + i);
export const snapshotKey = (at: number) => publicKeys[Math.floor(at / normalMs) % slots];
const maxAgeMs = 2 * normalMs;
const catalog = new Map(listings.map(l => [l.key, l]));
// Don't use a snapshot from an older release after a SKU, destination or product mapping changes.
const identity = createHash("sha256").update(JSON.stringify(listings.map(l => [l.key,l.url,l.product.id]))).digest("hex");

// Keep the payload private to the database and the server. The public API projects
// only the confirmed board fields or opaque revisions plus check timestamps.
export function pack(snapshot: PublicSnapshot) {
  const { stock, notices, past, local, history, market, timeline, revisions } = snapshot;
  const data = {
    identity, revisions, notices, past, local: [...local], timeline: [...timeline],
    stock: [...stock.values()].map(s => [s.listing, s.checked_at.getTime(), s.state, s.candidate, s.streak, s.price, s.last_restock?.getTime() ?? null]),
    items: [...market.items], checks: [...market.checks],
    history: { ...history, events: history.events.map(({ l, ...r }) => ({ ...r, key: l.key })) },
  };
  return gzipSync(JSON.stringify(data), { level: 3 }).toString("base64");
}

export function unpack(payload: string, now = publicNow()): PublicSnapshot | null {
  const raw = JSON.parse(gunzipSync(Buffer.from(payload, "base64"), { maxOutputLength: 16 * 1024 * 1024 }).toString("utf8"));
  const rev: Revisions = raw.revisions;
  if (raw.identity !== identity || !Number.isSafeInteger(rev?.at) || !Number.isSafeInteger(rev?.until) ||
      rev.at > now || now - rev.at >= maxAgeMs || rev.until <= rev.at || rev.until - rev.at > normalMs) return null;
  const stock = new Map<string, Stock>();
  for (const [listing, checked, state, candidate, streak, price, restock] of raw.stock) {
    if (!catalog.has(listing) || !Number.isSafeInteger(checked) || checked > rev.at || restock > checked) return null;
    stock.set(listing, { listing, checked_at: new Date(checked), state, candidate, streak, price, last_restock: restock ? new Date(restock) : null });
  }
  const history = raw.history;
  for (const row of history.events) {
    const l = catalog.get(row.key);
    if (!l) return null;
    row.l = l;
    delete row.key;
  }
  return {
    stock, history, notices: raw.notices, past: raw.past, local: new Map(raw.local),
    market: { items: new Map(raw.items), checks: new Map(raw.checks) },
    timeline: new Map(raw.timeline), revisions: rev,
  };
}

// The DB publication time and the payload's observation time must BOTH be
// old enough. A per-item expiry shortens CDN reuse, not unrelated histories.
let pending: Promise<PublicSnapshot | null> | undefined;
let expires = 0;
export async function publicSnapshot(): Promise<PublicSnapshot | null> {
  if (!hasDatabase()) return null;
  if (!pending || Date.now() >= expires) {
    expires = Date.now() + 1000;
    const read = async () => {
      const { rows } = await db().execute<{ payload: string }>(sql`
        select value->>'payload' as payload from poller_state
        where key=any(${sql.param(publicKeys)}::text[])
          and updated_at <= now() - ${publicDelayMs} * interval '1 millisecond'
          and updated_at > now() - ${publicDelayMs + maxAgeMs} * interval '1 millisecond'
        order by updated_at desc limit 1`);
      return rows[0]?.payload ? unpack(rows[0].payload) : null;
    };
    const current = read().catch(() => null);
    pending = current;
    void current.then(value => {
      if (pending === current) expires = value
        ? Math.max(Date.now() + 1000, value.revisions.until + publicDelayMs)
        : Date.now() + 1000;
    });
  }
  const data = await pending;
  const cutoff = publicNow();
  if (!data || data.revisions.at > cutoff || cutoff - data.revisions.at >= maxAgeMs) return null;
  return data;
}
