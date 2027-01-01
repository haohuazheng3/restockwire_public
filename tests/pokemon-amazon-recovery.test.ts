import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { amazonRecoveryBatch } from "@/lib/pokemon/amazonRecovery";
import { listings } from "@/lib/pokemon/catalog";
import type { State, Stock } from "@/lib/pokemon/signals";

function replay(key: string) {
  let prev: Stock | undefined;
  return (seconds: number, state: State, rollback = false, dated = false) => {
    const now = new Date(seconds * 1000);
    const batch = amazonRecoveryBatch();
    const price = state === "available" ? 4437 : null;
    const next = batch.check("member", key, prev, { state, price, amazonDated: dated ? true : undefined }, now);
    if (!rollback) {
      batch.commit();
      prev = { listing: key, state: next.state, price, candidate: state, streak: next.streak, checked_at: now, last_restock: null };
    }
    return next.alert;
  };
}

describe("Amazon recovery across uncertain readings", () => {
  it.each([600, 960])("waits for two immediate stock reads after %is of Amazon dated offers", (seconds) => {
    const step = replay("dated" + seconds);
    step(0, "marketplace");
    step(30, "marketplace");
    for (let t = 60; t <= seconds; t += 30) expect(step(t, "unverified", false, true)).toBe(false);
    expect(step(seconds + 30, "available")).toBe(false);
    expect(step(seconds + 60, "available")).toBe(seconds === 600);
    expect(step(seconds + 90, "available")).toBe(false);
  });
  it.each(["unknown", "unverified"] as const)("can bridge 3 minutes of %s without treating it as an offer", (state) => {
    const step = replay(state);
    step(0, "no_offer");
    step(30, "no_offer");
    for (let t = 60; t <= 240; t += 30) expect(step(t, state)).toBe(false);
    expect(step(270, "available")).toBe(false);
    expect(step(300, "available", true)).toBe(true); // transaction rolled back
    expect(step(300, "available")).toBe(true);
    expect(step(330, "available")).toBe(false);
    step(360, state);
    step(390, state);
    expect(step(420, "available")).toBe(false);
    expect(step(450, "available")).toBe(false);
  });

  it.each([0, 1, 2])("never infers a restock from %i initial positive checks and no confirmed absence", (n) => {
    const step = replay("cold" + n);
    for (let i = 0; i < n; i++) step(i * 30, "available");
    step(60, "marketplace"); // a single negative does not arm alerts
    step(90, "unverified");
    step(120, "unknown");
    step(150, "unknown");
    expect(step(180, "available")).toBe(false);
    expect(step(210, "available")).toBe(false);
  });

  it.each([300, 360])("expires a baseline after 5 minutes, including between confirmations (%is)", (length) => {
    const step = replay("expired" + length);
    step(0, "unavailable");
    step(30, "unavailable");
    for (let t = 60; t <= length; t += 30) step(t, "unverified");
    expect(step(length + 30, "available")).toBe(false);
    expect(step(length + 60, "available")).toBe(false);
  });

  it("discards recovery after a 90s gap and rearms only on a fresh confirmed absence", () => {
    const step = replay("gap");
    step(0, "no_offer");
    step(30, "no_offer");
    step(60, "unknown");
    step(90, "unknown");
    expect(step(180, "available")).toBe(false);
    expect(step(210, "available")).toBe(false);
    step(240, "no_offer");
    step(270, "no_offer");
    expect(step(300, "available")).toBe(false);
    expect(step(330, "available")).toBe(true);
  });
});

interface Lite {
  exec(query: string): Promise<unknown>;
  query<T>(query: string): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}
const PGLITE = "@electric-sql/pglite";
const lite = await import(/* @vite-ignore */ PGLITE).then(
  (m: { PGlite: new () => Lite }) => new m.PGlite(),
  () => null,
);
const pg = lite as Lite;
const pdb = lite ? (await import("drizzle-orm/pglite")).drizzle(lite as never) : null;
vi.mock("@/lib/db", () => ({ db: () => pdb, hasDatabase: () => true }));
const { recordBatch, inventory, interruptBatch, paidListingCoverage } = await import("@/lib/pokemon/store");
const listing = listings.find((l) => l.key === "amazon-B0GR6Q72ND")!;
const start = Date.now() - 600000;
const write = (sec: number, state: State, price: number | null = state === "available" ? 4437 : null, fast = false) =>
  recordBatch([{ listing, reading: { state, price } }], new Date(start + sec * 1000), start + sec * 1000, new Set([listing.key]), fast);
const deliveries = async () => (await pg.query("select user_id from pokemon_deliveries")).rows;
const returns = async () => (await pg.query("select price_cents from pokemon_online_returns")).rows;

describe.skipIf(!lite)("Amazon recovery in the worker with local PostgreSQL", () => {
  beforeAll(async () => {
    await pg.exec("create table poller_state(key text primary key,value jsonb,updated_at timestamptz); create table users(id text primary key,email text not null)");
    for (const file of ["0030_pokemon", "0031_pokemon_public_sample", "0032_pokemon_alert_options", "0033_pokemon_retail_events",
      "0034_pokemon_retailer_filter", "0035_pokemon_public_history", "0036_pokemon_release_history", "0037_pokemon_setup_drafts",
      "0040_pokemon_alert_routes", "0041_pokemon_nearby", "0042_pokemon_email_default"])
      await pg.exec("begin;" + readFileSync("drizzle/" + file + ".sql", "utf8") + "commit;");
  }, 30000);
  afterAll(async () => { await lite?.close(); });
  beforeEach(async () => {
    await pg.exec(`
      truncate users, pokemon_stock, pokemon_online_returns cascade;
      insert into users values ('a','member@example.com'),('b','cap@example.com');
      insert into pokemon_preferences(user_id) values ('a'),('b');
      insert into pokemon_subscriptions(id,user_id,customer,status,usd,until_at)
        values ('sub','a','cus','active',5,now()+interval '1 day'),('sub2','b','cus2','active',5,now()+interval '1 day');
      insert into pokemon_watches(user_id,product,max_price_cents)
        values ('a','${listing.product.id}',4437),('b','${listing.product.id}',2963);`);
  });

  it("unions only current eligible Amazon shipping watches, including uncapped ones", async () => {
    const cap = async () => (await paidListingCoverage()).amazonCaps.get(listing.key);
    expect(await cap()).toBe(4437);
    await pg.exec("update pokemon_preferences set excluded_retailers='{amazon}' where user_id='a'");
    expect(await cap()).toBe(2963);
    await pg.exec("update pokemon_watches set max_price_cents=null where user_id='b'");
    expect(await cap()).toBe(Infinity);
    await pg.exec("update pokemon_preferences set excluded_routes='{shipping}' where user_id='b'");
    expect(await cap()).toBeUndefined();
    await pg.exec("update pokemon_preferences set excluded_retailers='{}',excluded_routes='{}'; update pokemon_subscriptions set until_at=now() where user_id='b'");
    expect(await cap()).toBe(4437);
    await pg.exec("update pokemon_subscriptions set status='canceled'");
    expect(await cap()).toBeUndefined();
  });

  it("arms after two minute rounds, verifies five seconds later, queues once and keeps the extra check private", async () => {
    await write(0, "marketplace");
    await write(64, "marketplace");
    expect((await inventory()).get(listing.key)?.state).toBe("marketplace");
    const first = await write(120, "available");
    expect(first.amazonPending).toEqual([{ listing, price: 4437 }]);
    expect(await deliveries()).toEqual([]);
    const second = await write(125, "available", 4437, true);
    expect(second.published.size).toBe(0);
    expect(second.amazonPending).toEqual([]);
    expect(await deliveries()).toEqual([{ user_id: "a" }]);
    expect((await inventory()).get(listing.key)?.checked_at).toEqual(new Date(start + 120000));
    expect((await inventory(true)).get(listing.key)).toMatchObject({ state: "available", streak: 2, price: 4437 });
    expect((await write(180, "available")).amazonPending).toEqual([]);
    expect((await write(240, "available")).notify).toBe(false);
    expect(await deliveries()).toEqual([{ user_id: "a" }]);
  });

  it("keeps an extra seller lookup private even if a normal sample is more than 30s old", async () => {
    await write(0, "no_offer");
    await write(60, "no_offer");
    const first = await write(100, "available", 4437, true);
    const second = await write(105, "available", 4437, true);
    expect(first.published.size + second.published.size).toBe(0);
    expect((await inventory()).get(listing.key)?.checked_at).toEqual(new Date(start + 60000));
    expect(await deliveries()).toEqual([{ user_id: "a" }]);
  });

  it("refuses to bridge 90 seconds or an interrupted verification and does not repeat a price alert", async () => {
    await write(0, "no_offer");
    await write(60, "no_offer");
    await write(150, "available", 6000);
    await write(155, "available", 6000, true);
    expect(await deliveries()).toEqual([]);
    await write(210, "available");
    await interruptBatch([listing], start + 212000);
    await write(215, "available", 4437, true);
    expect(await deliveries()).toEqual([]);
    await write(270, "available");
    await write(330, "available");
    expect(await deliveries()).toEqual([{ user_id: "a" }]);
    expect((await pg.query("select price_from from pokemon_deliveries")).rows).toEqual([{ price_from: 6000 }]);
  });

  it("records the public return once and queues only a subscriber within the price cap", async () => {
    await write(0, "marketplace");
    await write(30, "marketplace");
    for (let t = 60; t <= 240; t += 30) await write(t, "unverified");
    expect((await inventory()).get(listing.key)?.state).toBe("unverified");
    await write(270, "available");
    expect(await returns()).toEqual([]);
    expect(await deliveries()).toEqual([]);
    await write(300, "available");
    await write(330, "available");
    expect(await deliveries()).toEqual([{ user_id: "a" }]);
    expect(await returns()).toEqual([{ price_cents: 4437 }]);
    expect((await inventory()).get(listing.key)?.last_restock).toEqual(new Date(start + 300000));
  });

  it("requires two fresh same-price checks after interruption and isolates paid and public history", async () => {
    await write(0, "no_offer");
    await write(5, "no_offer");
    await write(10, "unknown");
    await write(15, "unknown");
    await write(20, "available", 4400);
    await interruptBatch([listing], start + 21000);
    await write(25, "available", 4400);
    await write(30, "available");
    expect(await deliveries()).toEqual([]);
    await write(35, "available");
    expect(await deliveries()).toEqual([{ user_id: "a" }]);
    await write(60, "available");
    expect(await returns()).toEqual([]);
    expect((await inventory()).get(listing.key)).toMatchObject({ state: "available", last_restock: null });
  });
});
