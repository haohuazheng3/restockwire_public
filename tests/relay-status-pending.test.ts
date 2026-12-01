/**
 * The relay must not copy a cluster row that is only behind this site's fast lane: the cluster still holds the old
 * status with ours as its pending one. Copying it undid a restock the fast lane had confirmed, and the next fast
 * round recorded it again (ops review 2026-11-27: R039, R076, R149). No database here, so the clause is checked
 * in the relay's upsert itself.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const relay = readFileSync(new URL("../poller/relay.ts", import.meta.url), "utf8");
const upsert = relay.slice(relay.indexOf("insert into store_sku_status"), relay.indexOf("statusCursor = new Date(newest"));

describe("relay status mirror", () => {
  it("keeps this site's status while the cluster's pending status equals it", () => {
    expect(upsert).toMatch(/and not coalesce\(excluded\.status <> store_sku_status\.status and excluded\.pending_status = store_sku_status\.status, false\)/);
  });
  it("still lets a newer check replace the row (the time rule is one parenthesised group)", () => {
    expect(upsert).toMatch(/where \(store_sku_status\.last_checked_at is null[\s\S]*excluded\.status is distinct from store_sku_status\.status\)\)/);
  });
});
