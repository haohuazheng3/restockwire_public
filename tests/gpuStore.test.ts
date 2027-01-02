// The graphics card tables on a real PostgreSQL (PGlite, in memory) with migration 0047 applied: what the poller
// writes, which alert jobs one wave creates, and what the public pages read back.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { anyPrice, defaults } from "../src/lib/gpu/rules";
import { listed } from "../src/lib/gpu/listings";
import { reading } from "../src/lib/gpu/signals";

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
const store = await import("../src/lib/gpu/store");
const delivery = await import("../src/lib/gpu/delivery");

const asus = listed("asus-store", "5090"),
  zotac = listed("zotac-store", "5090"),
  bestbuy = listed("best-buy", "5080");
const count = async (table: string) =>
  Number((await pg.query<{ n: string }>("select count(*) n from " + table)).rows[0].n);
const seen = (o: (typeof asus)[number], state: Parameters<typeof reading>[3], price: number | null, at: number) => ({
  reading: reading(o, "shipping", at, state, price),
  publish: true,
  confirmed: true,
});

describe.skipIf(!lite)("graphics card tables on PostgreSQL", () => {
  beforeAll(async () => {
    await pg.exec(
      "create table users(id text primary key, email text);" +
        readFileSync("drizzle/0047_gpu.sql", "utf8") +
        readFileSync("drizzle/0049_alert_batches.sql", "utf8"),
    );
  });
  beforeEach(async () => {
    await pg.exec(
      "truncate alert_batches, gpu_delivery, gpu_live, gpu_public, gpu_history, gpu_settings, gpu_subscriptions, users cascade",
    );
    await pg.exec("insert into users(id,email) values ('u1','one@example.com'),('u2','two@example.com')");
    mails.length = pushes.length = 0;
    for (const [user, models, push] of [
      ["u1", ["5090"], false],
      ["u2", ["5080"], true],
    ] as const) {
      await pg.exec(
        `insert into gpu_subscriptions(id,user_id,customer,status,usd,until_at,event_at)
         values ('sub_${user}','${user}','cus_${user}','active',5,now()+interval '20 days',1);
         insert into gpu_settings(user_id,rules,push_on,updated_at)
         values ('${user}','${JSON.stringify(defaults([...models]))}',${push},now()-interval '1 day')`,
      );
    }
  });

  it("only accepts the one plan", async () => {
    await expect(
      pg.exec(
        "insert into gpu_subscriptions(id,user_id,customer,status,usd,until_at,event_at) values ('x','u1','c','active',8,now(),1)",
      ),
    ).rejects.toThrow();
  });

  it("reads a member's plan and rules back", async () => {
    const m = await store.member("u1");
    expect(store.entitled(m.sub)).toBe(true);
    expect(m.sub?.usd).toBe(5);
    expect(m.settings?.rules.models).toEqual(["5090"]);
    expect(m.settings?.email_on).toBe(true);
    expect((await store.activeRules()).length).toBe(2);
  });

  it("alerts once when a picked card comes back at or under the limit, by email and by push when it is on", async () => {
    const now = Date.now();
    await store.recordObservations([seen(asus[0], "sold-out", null, now - 60_000)]);
    expect(await count("gpu_delivery")).toBe(0);
    // The first sight of a listing is a baseline, never an alert.
    await store.recordObservations([seen(zotac[0], "available", 299_999, now - 50_000)]);
    expect(await count("gpu_delivery")).toBe(0);
    await store.recordObservations([seen(asus[0], "available", 299_999, now - 1_000)]);
    const jobs = (await pg.query<{ user_id: string; channel: string; id: string }>("select * from gpu_delivery")).rows;
    expect(jobs.map((j) => [j.user_id, j.channel, j.id])).toEqual([["u1", "email", "asus-store:5090:shipping:"]]);
    // A second listing of the same card at the same store within five minutes joins the same wave.
    await store.recordObservations([seen(asus[1], "sold-out", null, now - 40_000)]);
    await store.recordObservations([seen(asus[1], "available", 289_999, now - 500)]);
    expect(await count("gpu_delivery")).toBe(1);
    // The other member, another card, push on: two jobs.
    await store.recordObservations([seen(bestbuy[0], "sold-out", null, now - 30_000)]);
    await store.recordObservations([seen(bestbuy[0], "available", 109_999, now - 400)]);
    const second = (
      await pg.query<{ user_id: string; channel: string }>("select * from gpu_delivery where user_id='u2'")
    ).rows;
    expect(second.map((j) => j.channel).sort()).toEqual(["email", "push"]);
  });

  it("alerts again for a card that goes off sale and comes back only after half an hour, three times a batch", async () => {
    const clock = vi.spyOn(Date, "now");
    const start = new Date().getTime() + 60_000;
    const flick = async (min: number) => {
      const now = start + min * 60_000;
      clock.mockReturnValue(now);
      await store.recordObservations([seen(asus[0], "sold-out", null, now - 20_000)]);
      await store.recordObservations([seen(asus[0], "available", 299_999, now - 1_000)]);
    };
    try {
      const sent = [];
      for (const min of [0, 10, 31, 45, 62, 100, 163, 170]) {
        await flick(min);
        sent.push(await count("gpu_delivery"));
      }
      // 0, 31 and 62 minutes go out; 100 is the fourth of the batch; 163 is back after an hour off the shelf.
      expect(sent).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    } finally {
      clock.mockRestore();
    }
  });

  it("sends the alert with the card, the retailer, the exact model and the price", async () => {
    const now = Date.now();
    await store.recordObservations([seen(bestbuy[0], "sold-out", null, now - 30_000)]);
    await store.recordObservations([seen(bestbuy[0], "available", 109_999, now - 400)]);
    expect(await delivery.dispatchGpu()).toBe(2);
    expect(mails.length).toBe(1);
    expect(mails[0].to).toBe("two@example.com");
    expect(mails[0].subject).toBe("RTX 5080 \u00b7 In stock at Best Buy");
    expect(mails[0].text).toContain(bestbuy[0].name + " \u00b7 $1,099.99");
    expect(mails[0].text).toContain("https://restockwire.com/api/gpu/go?offer=" + encodeURIComponent(bestbuy[0].key));
    expect(pushes.length).toBe(1);
    expect(pushes[0].title).toBe(mails[0].subject);
    expect(pushes[0].body).toBe(bestbuy[0].name + " \u00b7 $1,099.99");
    expect(pushes[0].tag).toMatch(/^gpu-[0-9a-f]{30}$/);
    // Sent once: nothing is left to send.
    expect(await delivery.dispatchGpu()).toBe(0);
    expect(await count("gpu_delivery where finished_at is null")).toBe(0);
    // Sold out again before sending: the job is dropped without a message.
    await store.recordObservations([seen(asus[0], "sold-out", null, now - 60_000)]);
    await store.recordObservations([seen(asus[0], "available", 299_999, now - 300)]);
    await store.recordObservations([seen(asus[0], "sold-out", null, now - 100)]);
    mails.length = 0;
    await delivery.dispatchGpu();
    expect(mails.length).toBe(0);
  });

  it("stays silent over the limit, for a card that was not picked, and for an unconfirmed reading", async () => {
    const now = Date.now();
    await store.recordObservations([seen(asus[0], "sold-out", null, now - 60_000)]);
    await store.recordObservations([seen(asus[0], "available", 1_500_000, now - 2_000)]);
    expect(await count("gpu_delivery")).toBe(0);
    const other = listed("asus-store", "5070")[0];
    await store.recordObservations([seen(other, "sold-out", null, now - 60_000)]);
    await store.recordObservations([seen(other, "available", 59_999, now - 2_000)]);
    expect(await count("gpu_delivery")).toBe(0);
    await store.recordObservations([seen(zotac[0], "sold-out", null, now - 60_000)]);
    await store.recordObservations([{ ...seen(zotac[0], "available", 250_000, now - 1_000), confirmed: false }]);
    expect(await count("gpu_delivery")).toBe(0);
    expect(anyPrice).toBeGreaterThan(1_500_000);
  });

  it("keeps the public reading, its history and the restock list", async () => {
    const now = Date.now();
    await store.recordObservations([seen(asus[0], "sold-out", null, now - 3_600_000)]);
    await store.recordObservations([seen(asus[0], "available", 299_999, now - 1_800_000)]);
    await store.recordObservations([seen(asus[0], "available", 299_999, now - 1_700_000)]);
    await store.recordObservations([seen(asus[0], "sold-out", null, now - 600_000)]);
    const checks = await store.publicChecks();
    expect(checks.map((c) => [c.data.key, c.data.state, c.valid])).toEqual([[asus[0].key, "sold-out", true]]);
    const past = await store.publicHistory();
    // Newest first; the two equal readings in a row are one interval.
    expect(past.map((p) => [p.state, p.price])).toEqual([
      ["sold-out", null],
      ["available", 299_999],
      ["sold-out", null],
    ]);
    const back = await store.publicRestocks();
    // It came back after a sold-out reading: a restock.
    expect(back.map((p) => [p.key, p.state, p.price, p.back])).toEqual([[asus[0].key, "available", 299_999, true]]);
    // In stock at the very first reading, then at a new price: two stretches, neither is a restock.
    await store.recordObservations([seen(zotac[0], "available", 250_000, now - 900_000)]);
    await store.recordObservations([seen(zotac[0], "available", 240_000, now - 300_000)]);
    const stretches = (await store.publicRestocks()).filter((p) => p.key === zotac[0].key);
    expect(stretches.map((p) => [p.price, p.back])).toEqual([
      [240_000, false],
      [250_000, false],
    ]);
    // Sold by a marketplace seller only, then by the store itself again: that is a return.
    await store.recordObservations([seen(zotac[0], "marketplace", 400_000, now - 200_000)]);
    await store.recordObservations([seen(zotac[0], "low", 245_000, now - 100_000)]);
    expect((await store.publicRestocks())[0]).toMatchObject({ key: zotac[0].key, state: "low", back: true });
    // An unknown reading keeps the last known data and marks the row as not valid.
    await store.recordObservations([seen(asus[0], "unknown", null, now - 1_000)]);
    const after = await store.publicChecks();
    expect(after[0].valid).toBe(false);
    expect(after[0].data.state).toBe("sold-out");
  });
});
