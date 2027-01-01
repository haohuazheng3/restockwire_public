import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const library = "@electric-sql/pglite";
interface Pg {
  exec(s: string): Promise<unknown>;
  query(s: string): Promise<{ rows: Record<string, unknown>[] }>;
  close(): Promise<void>;
}
const pg: Pg = await import(/* @vite-ignore */ library).then(
  (m) => new m.PGlite(),
  () => null,
);
describe.skipIf(!pg)("public Pokémon history on PostgreSQL", () => {
  beforeAll(async () => {
    await pg.exec(
      "begin; create table pokemon_stock(listing text primary key,public_sample jsonb); create table poller_state(key text primary key,value jsonb);" +
        readFileSync("drizzle/0035_pokemon_public_history.sql", "utf8") +
        "commit;",
    );
  });
  afterAll(async () => {
    await pg?.close();
  });
  async function play(key: string, reads: string[]) {
    let last: string | null = null;
    for (const [i, line] of reads.entries()) {
      const [state, candidate = state, price = "4999", restart, delay] = line.split(" ");
      const checked_at = new Date(1797957600000 + i * 20000 + Number(delay || 0)).toISOString();
      if (restart === "return") last = checked_at;
      const s = JSON.stringify({
        listing: key,
        state,
        candidate,
        price: price === "none" ? null : Number(price),
        streak: state === candidate ? 2 : 1,
        checked_at,
        last_restock: last,
      });
      await pg.exec(
        "insert into pokemon_stock values ('" +
          key +
          "','" +
          s +
          "') on conflict(listing) do update set public_sample=excluded.public_sample",
      );
    }
    return (
      await pg.query(
        "select outcome,price_cents,extract(epoch from last_positive-confirmed_at)::int lo,extract(epoch from first_negative-confirmed_at)::int hi from pokemon_online_returns where listing='" +
          key +
          "' order by confirmed_at",
      )
    ).rows;
  }
  const opening = ["unavailable", "unavailable available", "available available 4999 return"];
  it("only counts confirmed restocks and brackets the first missed check after a confirmed negative", async () => {
    expect(
      await play("target-45", [
        ...opening,
        "available",
        "available unavailable",
        "unavailable",
        "unavailable",
        "unavailable available",
        "available available 4999 return",
      ]),
    ).toEqual([
      { outcome: "out", price_cents: 4999, lo: 20, hi: 40 },
      { outcome: "watching", price_cents: 4999, lo: null, hi: null },
    ]);
    expect(await play("target-46", ["available", "available"])).toEqual([]);
    expect(await play("target-47", [...opening.slice(0, 2), "available available 5000 return"])).toEqual([]);
    expect(await play("target-48", [...opening, "available unavailable", "available", "unavailable"])).toMatchObject([
      { outcome: "interrupted" },
    ]);
    expect(await play("amazon-78", [...opening, "available no_offer", "no_offer"])).toMatchObject([
      { outcome: "interrupted" },
    ]);
    expect(await play("amazon-79", [...opening, "available available 4999 hold 90000"])).toMatchObject([
      { outcome: "interrupted" },
    ]);
    expect(await play("costco-2007495", ["unavailable", "available available none return", "unavailable"])).toEqual([
      { outcome: "out", price_cents: null, lo: 0, hi: 20 },
    ]);
  });
  it("never counts unknown, low-to-stock, other sku or a first observation as a local return", async () => {
    for (const [i, status] of [
      "NOSTOCK",
      "UNKNOWN",
      "NOSTOCK",
      "LOWSTOCK",
      "INSTOCK",
      "NOSTOCK",
      "INSTOCK",
    ].entries()) {
      const value = JSON.stringify({
        warehouse: "454",
        sku: "2007495",
        checkedAt: new Date(1797957600000 + i * 1200000).toISOString(),
        status,
      });
      await pg.exec(
        "insert into poller_state values('pokemon:costco:warehouse:2007495:454','" +
          value +
          "'),('cluster','" +
          value +
          "'),('pokemon:costco:warehouse:2007495:400','" +
          value +
          "') on conflict(key) do update set value=excluded.value",
      );
    }
    expect(
      (await pg.query("select status from pokemon_warehouse_history where restocked order by checked_at")).rows,
    ).toEqual([{ status: "LOWSTOCK" }, { status: "INSTOCK" }]);
  });
});

import { observations, median, trends, localTimeline, type ReturnRow } from "@/lib/pokemon/history";
import { listings } from "@/lib/pokemon/catalog";
const listing = listings.find((l) => l.store === "target")!.key;
const instant = Date.parse("2026-12-22T11:00:00Z");
const iso = (n: number) => new Date(instant + n).toISOString();
const observed: ReturnRow = {
  listing,
  confirmed_at: iso(0),
  price_cents: 1,
  last_positive: iso(10000),
  first_negative: iso(30000),
  outcome: "out",
};
it("rejects stale, duplicate, future, retired and interrupted windows and keeps MSRP separate", () => {
  const rows = observations(
    [
      observed,
      observed,
      { ...observed, listing: "macys-1" },
      { ...observed, confirmed_at: iso(-31 * 86400000) },
      { ...observed, confirmed_at: iso(90000) },
      { ...observed, confirmed_at: iso(-10000), outcome: "prior" },
      { ...observed, confirmed_at: iso(-20000), outcome: "interrupted" },
    ],
    instant + 60000,
  );
  expect(rows).toHaveLength(3);
  expect(rows[0]).toMatchObject({ window: { lo: 10000, hi: 30000 }, msrp: true });
  expect(rows[1]).toMatchObject({ price: null, msrp: null, window: null });
  expect(rows[2].window).toBeNull();
  expect(observations([{ ...observed, listing: "costco-2007495" }], instant)[0].msrp).toBeNull();
  expect(
    localTimeline([{ warehouse: "1", checked_at: iso(0), status: "NOSTOCK", restocked: false }], ["2"], instant),
  ).toEqual([]);
});
it("requires 30 distinct new returns before comparing distributions, and uses US Eastern time", () => {
  const rows = observations(
    Array.from({ length: 30 }, (_, i) => ({ ...observed, confirmed_at: iso(i * 1000) })),
    instant + 60000,
  );
  expect(trends(rows.slice(1))).toBeNull();
  expect(median([1, 3])).toBeNull();
  expect(median(rows.map((_, i) => i))).toBe(14.5);
  expect(trends(rows)?.hours[1].n).toBe(30);
  expect(trends(rows)?.days[2].n).toBe(30);
});
