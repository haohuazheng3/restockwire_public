import { sql } from "drizzle-orm";
import { db } from "../src/lib/db";
import {
  publicWarehouseReading,
  warehouseItem,
  warehouseKey,
  type WarehouseReading,
} from "../src/lib/pokemon/costcoReadings";
import type { CostcoJournal } from "./costcoJournal";

type Snapshot = WarehouseReading & { sku: string; warehouse: string };
export type WarehouseSink = (batch: Record<string, Snapshot>) => Promise<void>;

// Read only the latest local observation. No raw responses, operator diagnostics,
// control items or online/Queue-it state leave the journal through this path.
export function warehousePublisher(j: CostcoJournal, sink: WarehouseSink) {
  const published = new Map<string, WarehouseReading>();
  return async () => {
    const halted = j.halted("warehouse") || !!j.recovery("warehouse");
    const stores: { id: string }[] = JSON.parse(j.get("stores") || "[]");
    const active = new Set(stores.map((s) => s.id));
    const rows = j.db
      .prepare("SELECT warehouse, seen, latest, detail, known, known_at FROM readings WHERE lane='warehouse' AND sku=?")
      .all(warehouseItem);
    const now = Date.now();
    const batch: Record<string, Snapshot> = {};
    for (const { warehouse, seen, latest, detail, known, known_at } of rows) {
      if (typeof warehouse !== "string") continue;
      const key = warehouseKey(warehouse);
      if (!key) continue;
      const confirmed =
        !halted &&
        active.has(warehouse) &&
        latest === known &&
        seen === known_at &&
        ((latest === "available" && (detail === "INSTOCK" || detail === "LOWSTOCK")) ||
          (latest === "unavailable" && detail === "NOSTOCK"));
      const reading = publicWarehouseReading(confirmed ? detail : "UNKNOWN", Number(seen), now);
      const previous = published.get(key);
      if (previous?.checkedAt === reading.checkedAt && previous.status === reading.status) continue;
      batch[key] = { sku: warehouseItem, warehouse, ...reading };
    }
    // One short upsert per group. On a failed write the next pass takes the
    // newest readings directly from SQLite instead of replaying old stock.
    const changes = Object.entries(batch);
    for (let i = 0; i < changes.length; i += 100) {
      const group = changes.slice(i, i + 100);
      await sink(Object.fromEntries(group));
      for (const [key, reading] of group) published.set(key, reading);
    }
  };
}

export const saveWarehouseReadings: WarehouseSink = async (batch) => {
  await db().execute(sql`
    insert into public.poller_state as current_state (key, value, updated_at)
    select key, value, coalesce((value->>'checkedAt')::timestamptz, now())
    from jsonb_each(${JSON.stringify(batch)}::jsonb)
    where true
    on conflict (key) do update set value=excluded.value, updated_at=excluded.updated_at
    where current_state.updated_at <= excluded.updated_at and current_state.value is distinct from excluded.value
  `);
};

export type WarehouseNotice = (id: string, at: number) => Promise<void>;

// Share the confirmed observation with the normal warehouse feed immediately.
// The durable outbox survives a failed DB call; no extra retailer request.
export async function flushWarehouse(j: CostcoJournal, sink: WarehouseSink, notice: WarehouseNotice) {
  const item = j.db.prepare("SELECT warehouse,sku,at,detail FROM warehouse_outbox ORDER BY at LIMIT 1").get();
  if (!item) return;
  const id = String(item.warehouse), at = Number(item.at), key = warehouseKey(id);
  const current = () => !j.halted("warehouse") && !j.recovery("warehouse") &&
    Date.now() >= at && Date.now() - at < 60_000 &&
    j.db.prepare("SELECT 1 FROM readings WHERE lane='warehouse' AND sku=? AND warehouse=? AND seen=? AND known_at=? AND detail=? AND latest='available' AND known=latest")
      .get(warehouseItem, id, at, at, item.detail);
  if (key && item.sku === warehouseItem && (item.detail === "INSTOCK" || item.detail === "LOWSTOCK") &&
      current() && JSON.parse(j.get("stores") || "[]").some((w: { id: string }) => w.id === id)) {
    await sink({ [key]: { warehouse: id, sku: warehouseItem, status: item.detail, checkedAt: new Date(at).toISOString() } });
    if (current()) await notice(id, at);
  }
  j.db.prepare("DELETE FROM warehouse_outbox WHERE warehouse=? AND at=?").run(id, at);
}
