import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MODEL_STOCK_STALE_MS, staleStockEntry } from "@/lib/stock/queries";

/**
 * 2026-12-07: a product page with no recent visitor printed "Checked 36m ago" over 36-minute-old stock, because
 * the data cache answers the first request with its old entry. modelStock now measures the entry's latest check
 * and goes to the database when it is past MODEL_STOCK_STALE_MS.
 */
describe("modelStock does not print an entry that has gone old in the cache", () => {
  const at = Date.UTC(2026, 11, 7, 1, 0, 0);
  const checked = (secondsBefore: number) => Math.round(at / 1000) - secondsBefore;

  it("keeps the cached entry up to the limit", () => {
    expect(MODEL_STOCK_STALE_MS).toBeGreaterThanOrEqual(30_000);
    for (const s of [2, 15, 40]) expect(staleStockEntry(checked(s), at), `${s}s`).toBe(false);
  });

  it("calls the entry old past the limit", () => {
    for (const s of [50, 300, 36 * 60]) expect(staleStockEntry(checked(s), at), `${s}s`).toBe(true);
  });

  it("has nothing to measure on an entry with no check yet", () => {
    expect(staleStockEntry(0, at)).toBe(false);
  });

  it("re-reads from the database, and falls back to the cached entry when that read throws", () => {
    expect(readFileSync("src/lib/stock/queries.ts", "utf8")).toContain("staleStockEntry(newest, Date.now()) ? await readModelStock(model, country).catch(() => cached) : cached");
  });
});
