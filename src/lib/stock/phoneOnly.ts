/**
 * A SQL condition that keeps a phone statistic about phones.
 *
 * Apple TV 4K rows (every country), Apple HomeView rows (five countries) and, from 2026-12-12, Mac Studio rows
 * (every country) share store_sku_status and availability_events with the iPhones; the GEAR list of catalog-core
 * names the three products. Their pages always ask
 * for their own part numbers. A read that asks for no part numbers at all, whether one store's or the whole
 * site's, would mix them into phone stock and phone restocks. Such a read adds this condition.
 */
import { sql, type SQL } from "drizzle-orm";
import { ALL_GEAR_PART_NUMBERS } from "../apple/catalog";

/** Renders `part_number not in (…)` over the three products' part numbers of every country. Give the column for an aliased table. */
export function notGear(column: SQL = sql`part_number`): SQL {
  if (ALL_GEAR_PART_NUMBERS.length === 0) return sql`true`;
  return sql`${column} not in (${sql.join(ALL_GEAR_PART_NUMBERS.map((p) => sql`${p}`), sql`, `)})`;
}
