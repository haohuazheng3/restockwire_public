// One batch, one alert (lib/alerts/batches.ts): the pure rules, the alert_batches table on a real PostgreSQL
// (PGlite, in memory), and the PS5 writer queueing alerts for a console that keeps going on and off sale.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  ALERTS_PER_BATCH,
  BATCH_LOOKBACK_MS,
  FOLLOW_EVERY_MS,
  SAME_BATCH_GAP_MS,
  batchStart,
  markListed,
  mayAlert,
  sinceOf,
} from "../src/lib/alerts/batches";
import { byKey } from "../src/lib/ps5/catalog";
import { defaults } from "../src/lib/ps5/rules";
import { reading } from "../src/lib/ps5/signals";

interface Lite {
  exec(sql: string): Promise<unknown>;
  query<T>(sql: string): Promise<{ rows: T[] }>;
}
const PGLITE = "@electric-sql/pglite";
const lite = await import(/* @vite-ignore */ PGLITE).then(
  (m: { PGlite: new () => Lite }) => new m.PGlite(),
  () => null,
);
const pg = lite as Lite;
const pdb = lite ? (await import("drizzle-orm/pglite")).drizzle(lite as never) : null;
vi.mock("../src/lib/db", () => ({ db: () => pdb, hasDatabase: () => true }));
const store = await import("../src/lib/ps5/store");

const MIN = 60_000;

describe("the batch rules", () => {
  it("keeps the numbers the owner's rule rests on", () => {
    expect(SAME_BATCH_GAP_MS).toBe(60 * MIN);
    expect(FOLLOW_EVERY_MS).toBe(30 * MIN);
    expect(ALERTS_PER_BATCH).toBe(3);
    expect(BATCH_LOOKBACK_MS).toBe(360 * MIN);
  });

  it("starts a new batch only after an hour off the shelf", () => {
    expect(batchStart(undefined, 500)).toBe(500);
    const prev = { listed: 100 * MIN, batch: 10 * MIN };
    expect(batchStart(prev, 100 * MIN + 59 * MIN)).toBe(10 * MIN);
    expect(batchStart(prev, 100 * MIN + 60 * MIN)).toBe(160 * MIN);
  });

  it("gives a member three alerts a batch, half an hour apart, and forgets alerts after six hours", () => {
    const batch = 0;
    expect(mayAlert([], batch, 0)).toBe(true);
    expect(mayAlert([0], batch, 29 * MIN)).toBe(false);
    expect(mayAlert([0], batch, 30 * MIN)).toBe(true);
    expect(mayAlert([0, 30 * MIN], batch, 60 * MIN)).toBe(true);
    expect(mayAlert([0, 30 * MIN, 60 * MIN], batch, 200 * MIN)).toBe(false);
    // Still the same batch seven hours on: the first alert is older than the lookback and no longer counts.
    expect(mayAlert([0, 30 * MIN, 60 * MIN], batch, 360 * MIN)).toBe(false);
    expect(mayAlert([0, 30 * MIN, 60 * MIN], batch, 361 * MIN)).toBe(true);
    // A new batch starts clean, whatever went out for the one before.
    expect(mayAlert([0, 30 * MIN, 60 * MIN], 125 * MIN, 125 * MIN)).toBe(true);
    expect(sinceOf(undefined, 999)).toBe(999);
    expect(sinceOf(5, 7 * 60 * MIN)).toBe(60 * MIN);
  });
});

describe.skipIf(!lite)("batches on PostgreSQL", () => {
  const digital = byKey.get("target:94961316")!;
  const seen = (state: "available" | "sold-out", at: number) => ({
    reading: reading(digital, "shipping", at, state, state === "available" ? 59_999 : null, "Target"),
    publish: true,
    confirmed: true,
  });
  const alerts = async (user = "u1") =>
    Number(
      (await pg.query<{ n: string }>(`select count(*) n from ps5_delivery where channel='email' and user_id='${user}'`))
        .rows[0].n,
    );
  const member = (user: string) =>
    pg.exec(
      `insert into users(id,email) values ('${user}','${user}@example.com');
       insert into ps5_subscriptions(id,user_id,customer,status,usd,until_at,event_at)
       values ('sub_${user}','${user}','cus_${user}','active',8,now()+interval '20 days',1);
       insert into ps5_settings(user_id,rules,updated_at)
       values ('${user}','${JSON.stringify(defaults(["digital"]))}',now()-interval '1 day')`,
    );
  // Readings must be fresh to alert, so the clock moves with them.
  let clock: ReturnType<typeof vi.spyOn>;
  const start = new Date().getTime() + MIN;
  /** Off sale, then back on sale, `min` minutes into the story. */
  const flick = async (min: number) => {
    const now = start + min * MIN;
    clock.mockReturnValue(now);
    await store.recordObservations([seen("sold-out", now - 20_000)]);
    await store.recordObservations([seen("available", now - 1_000)]);
  };

  beforeAll(async () => {
    await pg.exec(
      "create table users(id text primary key, email text);" +
        readFileSync("drizzle/0045_ps5.sql", "utf8") +
        readFileSync("drizzle/0049_alert_batches.sql", "utf8"),
    );
  });
  beforeEach(async () => {
    await pg.exec(
      "truncate alert_batches, ps5_delivery, ps5_live, ps5_public, ps5_history, ps5_settings, ps5_subscriptions, users cascade",
    );
    await member("u1");
    clock = vi.spyOn(Date, "now");
  });
  afterEach(() => clock.mockRestore());

  it("records when an item was last on the shelf and when its batch began", async () => {
    const row = async () =>
      (
        await pg.query<{ listed: string; batch: string }>("select listed,batch from alert_batches where job='a'")
      ).rows.map((r) => [Number(r.listed), Number(r.batch)])[0];
    const t = 1_000_000;
    expect(await markListed(pdb!, "ps5", [])).toEqual(new Map());
    expect(await markListed(pdb!, "ps5", [{ job: "a", seen: t }])).toEqual(new Map([["a", t]]));
    // Still on the shelf ten seconds later: the row is left alone.
    expect(await markListed(pdb!, "ps5", [{ job: "a", seen: t + 10_000 }])).toEqual(new Map([["a", t]]));
    expect(await row()).toEqual([t, t]);
    // Seen again 40 minutes on: the same batch, a later sighting. Two listings of one job count once.
    const later = t + 40 * MIN;
    expect(
      await markListed(pdb!, "ps5", [
        { job: "a", seen: later - 5 },
        { job: "a", seen: later },
        { job: "b", seen: later },
      ]),
    ).toEqual(
      new Map([
        ["a", t],
        ["b", later],
      ]),
    );
    expect(await row()).toEqual([later, t]);
    // An older sighting changes nothing.
    await markListed(pdb!, "ps5", [{ job: "a", seen: t + MIN }]);
    expect(await row()).toEqual([later, t]);
    // An hour off the shelf, then back: a new batch. Another section keeps its own rows.
    const back = later + 60 * MIN;
    expect(await markListed(pdb!, "ps5", [{ job: "a", seen: back }])).toEqual(new Map([["a", back]]));
    expect(await markListed(pdb!, "gpu", [{ job: "a", seen: 5 }])).toEqual(new Map([["a", 5]]));
    expect(await row()).toEqual([back, back]);
  });

  it("alerts three times for a console that keeps going on and off sale, then waits for a new batch", async () => {
    await flick(0);
    expect(await alerts()).toBe(1);
    await flick(6);
    expect(await alerts()).toBe(1);
    await flick(35);
    expect(await alerts()).toBe(2);
    await flick(50);
    expect(await alerts()).toBe(2);
    await flick(70);
    expect(await alerts()).toBe(3);
    await flick(110);
    await flick(150);
    expect(await alerts()).toBe(3);
    // A member who joins during the batch has had nothing yet: the next return is their first alert.
    await member("u2");
    await flick(190);
    expect(await alerts()).toBe(3);
    expect(await alerts("u2")).toBe(1);
    // 61 minutes off the shelf, then back: a new batch, and the alert goes out at once.
    await flick(251);
    expect(await alerts()).toBe(4);
    expect(await alerts("u2")).toBe(2);
    await flick(256);
    expect(await alerts()).toBe(4);
  });
});
