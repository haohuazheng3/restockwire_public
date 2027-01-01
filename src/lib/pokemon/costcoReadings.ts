import { sql } from "drizzle-orm";
import { db, hasDatabase } from "../db";
import { warehouseItem } from "./local";

// A warehouse observation is separate from the offer used for online checkout.
// This is the only item currently checked at individual Costco locations.
export { warehouseItem };
export type WarehouseReading = {
  status: "INSTOCK" | "LOWSTOCK" | "NOSTOCK" | "UNKNOWN";
  checkedAt: string | null;
};

export function warehouseKey(id: string) {
  return /^[1-9]\d{0,5}$/.test(id) ? "pokemon:costco:warehouse:" + warehouseItem + ":" + id : null;
}

export function publicWarehouseReading(status: unknown, seen: number, now: number): WarehouseReading {
  if (!Number.isSafeInteger(seen) || seen <= 0 || seen > now) return { status: "UNKNOWN", checkedAt: null };
  const known = status === "INSTOCK" || status === "LOWSTOCK" || status === "NOSTOCK";
  return {
    status: known && now - seen <= 30 * 60_000 ? status : "UNKNOWN",
    checkedAt: new Date(seen).toISOString(),
  };
}

/**
 * What a page shows for a warehouse. A reading that is not current carries no check time. The last confirmed
 * "out of stock" stands in for it for a week; stock is never carried over. The worker keeps publishing through
 * publicWarehouseReading: this is the reading side only.
 */
export function shownWarehouseReading(status: unknown, seen: number, now: number): WarehouseReading {
  const reading = publicWarehouseReading(status, seen, now);
  if (reading.status !== "UNKNOWN") return reading;
  const carried = status === "NOSTOCK" && Number.isSafeInteger(seen) && seen > 0 && seen <= now && now - seen <= 7 * 86400_000;
  return { status: carried ? "NOSTOCK" : "UNKNOWN", checkedAt: null };
}

export async function warehouseReadings(ids: string[], strict = false): Promise<Map<string, WarehouseReading>> {
  const requested = new Map<string, string>();
  const readings = new Map<string, WarehouseReading>();
  for (const id of ids) {
    const key = warehouseKey(id);
    if (!key) continue;
    requested.set(key, id);
    readings.set(id, { status: "UNKNOWN", checkedAt: null });
  }
  if (!requested.size || !hasDatabase()) return readings;
  try {
    const { rows } = await db().execute<{
      key: string;
      value: WarehouseReading & { sku: string; warehouse: string };
    }>(sql`select key, value from public.poller_state where key = any(${sql.param([...requested.keys()])}::text[])`);
    // Check age here too. A stopped worker or delayed replica cannot prolong a stock claim.
    const now = Date.now();
    for (const { key, value } of rows) {
      const id = requested.get(key);
      if (!id || value?.sku !== warehouseItem || value.warehouse !== id || typeof value.checkedAt !== "string")
        continue;
      const reading = publicWarehouseReading(value.status, Date.parse(value.checkedAt), now);
      if (reading.checkedAt === value.checkedAt) readings.set(id, reading);
    }
  } catch (error) {
    if (strict) throw error;
    // Warehouse lookup failures must leave national availability usable.
    console.warn("pokemon costco warehouse readings unavailable");
  }
  return readings;
}
