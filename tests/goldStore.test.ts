// The gold tables on a real PostgreSQL (PGlite, in memory) with migration 0048 applied: what the poller writes,
// which alert jobs one wave creates, and what the public pages read back five minutes later.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { anyCap, defaults } from "../src/lib/gold/rules";
import { inGroup, type Listing } from "../src/lib/gold/listings";
import { reading, type State } from "../src/lib/gold/signals";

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
// Mail and push are stubbed: what would be sent is kept here.
const mails: { to: string; subject: string; text: string }[] = [];
const pushes: { title: string; body: string; url: string; tag: string }[] = [];
vi.mock("resend", () => ({
  Resend: class {
    emails = {
      send: async (m: { to: string; subject: string; text: string }) => (mails.push(m), { data: { id: "m1" } }),
    };
  },
}));
vi.mock("../src/lib/env", () => ({
  env: { resendKey: () => "test", alertsFrom: () => "RestockWire <a@example.com>" },
}));
vi.mock("../src/lib/mail/resend", () => ({ SUPPORT_REPLY_TO: "support@example.com" }));
vi.mock("../src/lib/push/server", () => ({
  enabledSubscriptionsForUser: async () => [{ id: "d1" }],
  sendPushToRows: async (_rows: unknown, note: (typeof pushes)[number]) => (pushes.push(note), { sent: 1, failed: 0 }),
}));
const store = await import("../src/lib/gold/store");
const delivery = await import("../src/lib/gold/delivery");

const oz = inGroup("oz-bars"),
  small = inGroup("small-bars"),
  large = inGroup("large-bars"),
  coins = inGroup("coins");
const five = small.filter((l) => l.weightSlug === "5-g"),
  quarter = small.filter((l) => l.weightSlug === "25-g");
const count = async (table: string) =>
  Number((await pg.query<{ n: string }>("select count(*) n from " + table)).rows[0].n);
const seen = (l: Listing, state: State, price: number | null, at: number) => ({
  reading: reading(l, at, state, price),
  confirmed: true,
});
const jobs = async () =>
  (await pg.query<{ user_id: string; channel: string; id: string }>("select * from gold_delivery order by user_id,channel")).rows.map(
    (j) => [j.user_id, j.channel, j.id],
  );

describe.skipIf(!lite)("gold tables on PostgreSQL", () => {
  beforeAll(async () => {
    await pg.exec(
      "create table users(id text primary key, email text);" +
        readFileSync("drizzle/0048_gold.sql", "utf8") +
        readFileSync("drizzle/0049_alert_batches.sql", "utf8"),
    );
  });
  beforeEach(async () => {
    await pg.exec(
      "truncate alert_batches, gold_delivery, gold_live, gold_public, gold_history, gold_settings, gold_subscriptions, users cascade",
    );
    await pg.exec("insert into users(id,email) values ('u1','one@example.com'),('u2','two@example.com')");
    mails.length = pushes.length = 0;
    // u1: one ounce bars and small bars at the default limit, email only. u2: coins at any price, push on.
    for (const [user, rules, push] of [
      ["u1", defaults(["oz-bars", "small-bars"]), false],
      ["u2", { ...defaults(["coins"]), caps: { ...defaults().caps, coins: anyCap } }, true],
    ] as const) {
      await pg.exec(
        `insert into gold_subscriptions(id,user_id,customer,status,usd,until_at,event_at)
         values ('sub_${user}','${user}','cus_${user}','active',10,now()+interval '20 days',1);
         insert into gold_settings(user_id,rules,push_on,updated_at)
         values ('${user}','${JSON.stringify(rules)}',${push},now()-interval '1 day')`,
      );
    }
  });

  it("only accepts the one plan", async () => {
    await expect(
      pg.exec(
        "insert into gold_subscriptions(id,user_id,customer,status,usd,until_at,event_at) values ('x','u1','c','active',5,now(),1)",
      ),
    ).rejects.toThrow();
  });

  it("reads a member's plan and rules back", async () => {
    const m = await store.member("u1");
    expect(store.entitled(m.sub)).toBe(true);
    expect(m.sub?.usd).toBe(10);
    expect(m.settings?.rules.groups).toEqual(["oz-bars", "small-bars"]);
    expect(m.settings?.email_on).toBe(true);
    expect((await store.activeRules()).length).toBe(2);
  });

  it("alerts once when a listing of a picked group comes back at or under the limit, by email and by push when it is on", async () => {
    const now = Date.now();
    await store.recordObservations([seen(oz[0], "sold-out", 460_000, now - 60_000)]);
    expect(await count("gold_delivery")).toBe(0);
    // The first sight of a listing is a baseline, never an alert.
    await store.recordObservations([seen(oz[1], "available", 455_000, now - 50_000)]);
    expect(await count("gold_delivery")).toBe(0);
    // Back at 3.3% over the lowest one ounce bar in stock: inside the 5% limit.
    await store.recordObservations([seen(oz[0], "available", 470_000, now - 1_000)]);
    expect(await jobs()).toEqual([["u1", "email", "oz-bars"]]);
    // A second one ounce bar within five minutes joins the same wave.
    await store.recordObservations([seen(oz[2], "sold-out", 458_000, now - 40_000)]);
    await store.recordObservations([seen(oz[2], "available", 458_000, now - 500)]);
    expect(await count("gold_delivery")).toBe(1);
    // Another group of the same member is its own alert.
    await store.recordObservations([seen(quarter[0], "available", 370_000, now - 45_000)]);
    await store.recordObservations([seen(five[0], "sold-out", 79_999, now - 30_000)]);
    await store.recordObservations([seen(five[0], "available", 79_999, now - 450)]);
    expect(await jobs()).toEqual([
      ["u1", "email", "oz-bars"],
      ["u1", "email", "small-bars"],
    ]);
    // The other member, coins, push on: two jobs.
    await store.recordObservations([seen(coins[0], "sold-out", 480_000, now - 30_000)]);
    await store.recordObservations([seen(coins[0], "available", 480_000, now - 400)]);
    expect((await jobs()).filter((j) => j[0] === "u2")).toEqual([
      ["u2", "email", "coins"],
      ["u2", "push", "coins"],
    ]);
  });

  it("alerts again for a group that goes off sale and comes back only after half an hour, three times a batch", async () => {
    const clock = vi.spyOn(Date, "now");
    const start = new Date().getTime() + 60_000;
    const flick = async (min: number) => {
      const now = start + min * 60_000;
      clock.mockReturnValue(now);
      await store.recordObservations([seen(oz[0], "sold-out", 460_000, now - 20_000)]);
      await store.recordObservations([seen(oz[0], "available", 460_000, now - 1_000)]);
    };
    try {
      const sent = [];
      for (const min of [0, 10, 31, 45, 62, 100, 163, 170]) {
        await flick(min);
        sent.push(await count("gold_delivery"));
      }
      // 0, 31 and 62 minutes go out; 100 is the fourth of the batch; 163 is back after an hour off the shelf.
      expect(sent).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    } finally {
      clock.mockRestore();
    }
  });

  it("sends the alert with the group, Costco's own name of the listing and its price", async () => {
    const now = Date.now();
    await store.recordObservations([seen(coins[0], "sold-out", 480_000, now - 30_000)]);
    await store.recordObservations([seen(coins[0], "available", 481_599, now - 400)]);
    expect(await delivery.dispatchGold()).toBe(2);
    expect(mails.length).toBe(1);
    expect(mails[0].to).toBe("two@example.com");
    expect(mails[0].subject).toBe("Gold coins \u00b7 In stock at Costco");
    expect(mails[0].text).toContain(coins[0].name + " \u00b7 $4,815.99");
    expect(mails[0].text).toContain("https://restockwire.com/api/gold/go?offer=" + encodeURIComponent(coins[0].key));
    expect(pushes.length).toBe(1);
    expect(pushes[0].title).toBe(mails[0].subject);
    expect(pushes[0].body).toBe(coins[0].name + " \u00b7 $4,815.99");
    expect(pushes[0].tag).toMatch(/^gold-[0-9a-f]{30}$/);
    // Sent once: nothing is left to send.
    expect(await delivery.dispatchGold()).toBe(0);
    expect(await count("gold_delivery where finished_at is null")).toBe(0);
    // Sold out again before sending: the job is dropped without a message.
    await store.recordObservations([seen(oz[0], "sold-out", 455_000, now - 60_000)]);
    await store.recordObservations([seen(oz[0], "available", 455_000, now - 300)]);
    await store.recordObservations([seen(oz[0], "sold-out", 455_000, now - 100)]);
    mails.length = 0;
    await delivery.dispatchGold();
    expect(mails.length).toBe(0);
  });

  it("stays silent over the limit, without a price, for a group that was not picked, and for an unconfirmed reading", async () => {
    const now = Date.now();
    await store.recordObservations([seen(oz[1], "available", 455_000, now - 90_000)]);
    // 7.7% over the lowest one ounce bar in stock.
    await store.recordObservations([seen(oz[0], "sold-out", 460_000, now - 60_000)]);
    await store.recordObservations([seen(oz[0], "available", 490_000, now - 2_000)]);
    expect(await count("gold_delivery")).toBe(0);
    // A limit needs Costco's price.
    await store.recordObservations([seen(oz[2], "sold-out", null, now - 60_000)]);
    await store.recordObservations([seen(oz[2], "available", null, now - 2_000)]);
    expect(await count("gold_delivery")).toBe(0);
    await store.recordObservations([seen(large[0], "sold-out", 1_480_000, now - 60_000)]);
    await store.recordObservations([seen(large[0], "available", 1_480_000, now - 2_000)]);
    expect(await count("gold_delivery")).toBe(0);
    await store.recordObservations([seen(oz[3], "sold-out", 455_000, now - 60_000)]);
    await store.recordObservations([{ ...seen(oz[3], "available", 455_000, now - 1_000), confirmed: false }]);
    expect(await count("gold_delivery")).toBe(0);
    // A reading older than the alert window, and a return after more than six hours without a reading.
    await store.recordObservations([seen(oz[4], "sold-out", 455_000, now - 400_000)]);
    await store.recordObservations([seen(oz[4], "available", 455_000, now - 200_000)]);
    await store.recordObservations([seen(oz[5], "sold-out", 455_000, now - 7 * 3600_000)]);
    await store.recordObservations([seen(oz[5], "available", 455_000, now - 1_000)]);
    expect(await count("gold_delivery")).toBe(0);
    // "Any price" needs no price at all.
    await store.recordObservations([seen(coins[1], "sold-out", null, now - 60_000)]);
    await store.recordObservations([seen(coins[1], "available", null, now - 1_000)]);
    expect((await jobs()).map((j) => j[0])).toEqual(["u2", "u2"]);
  });

  it("keeps an unread listing's last state, and never replays it as a change", async () => {
    const now = Date.now();
    await store.recordObservations([seen(oz[0], "sold-out", 455_000, now - 60_000)]);
    await store.recordObservations([seen(oz[0], "unknown", null, now - 30_000)]);
    const live = await store.latestChecks();
    expect(live.map((r) => [r.data.state, r.data.price, r.valid])).toEqual([["sold-out", 455_000, false]]);
    // An older reading never overwrites a newer one.
    await store.recordObservations([seen(oz[0], "available", 455_000, now - 90_000)]);
    expect((await store.latestChecks())[0].data.state).toBe("sold-out");
    expect(await count("gold_delivery")).toBe(0);
  });

  it("gives the public pages only what was published, with its history and the restock list", async () => {
    const now = Date.now();
    // The members' table alone shows nothing in public.
    await store.recordObservations([seen(oz[0], "available", 455_000, now - 1_000)]);
    expect(await store.publicChecks()).toEqual([]);
    expect(await store.publicHistory()).toEqual([]);
    const row = (l: Listing, state: State, price: number | null, at: number) => reading(l, at, state, price);
    await store.publish([row(oz[0], "sold-out", 455_000, now - 3_600_000)]);
    await store.publish([row(oz[0], "available", 455_000, now - 1_800_000)]);
    await store.publish([row(oz[0], "available", 455_000, now - 1_700_000)]);
    await store.publish([row(oz[0], "sold-out", 455_000, now - 600_000)]);
    // An unread listing is never published, and an older reading never replaces a newer one.
    await store.publish([row(oz[0], "unknown", null, now - 500_000), row(oz[0], "available", 455_000, now - 900_000)]);
    const checks = await store.publicChecks();
    expect(checks.map((c) => [c.key, c.state, c.observed])).toEqual([[oz[0].key, "sold-out", now - 600_000]]);
    // Newest first; the two equal readings in a row are one stretch.
    expect((await store.publicHistory()).map((p) => p.state)).toEqual(["sold-out", "available", "sold-out"]);
    const back = await store.publicRestocks();
    expect(back.map((p) => [p.key, p.price, p.back, p.until])).toEqual([[oz[0].key, 455_000, true, now - 600_000]]);
    // In stock at the very first reading, then at a new price: two stretches, neither is a restock.
    await store.publish([row(oz[1], "available", 460_000, now - 900_000)]);
    await store.publish([row(oz[1], "available", 462_000, now - 300_000)]);
    const stretches = (await store.publicRestocks()).filter((p) => p.key === oz[1].key);
    expect(stretches.map((p) => [p.price, p.back, p.until])).toEqual([
      [462_000, false, null],
      [460_000, false, null],
    ]);
    // A listing Costco had dropped and lists again is a return too.
    await store.publish([row(oz[2], "unavailable", null, now - 800_000)]);
    await store.publish([row(oz[2], "available", 470_000, now - 200_000)]);
    expect((await store.publicRestocks())[0]).toMatchObject({ key: oz[2].key, back: true, until: null });
    // A price change while sold out is on the record as a change, not as a restock.
    await store.publish([row(oz[0], "sold-out", 457_000, now - 100_000)]);
    expect((await store.publicHistory())[0]).toMatchObject({ key: oz[0].key, state: "sold-out", price: 457_000 });
    expect((await store.publicRestocks()).filter((p) => p.key === oz[0].key)).toHaveLength(1);
  });
});
