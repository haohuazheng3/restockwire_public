/**
 * Declarative pushes on a real Postgres: every migration applied (0029 adds push_subscriptions.push_mode), then the
 * sender and the receipt route run against it. What a device is sent follows its row; a receipt from the current
 * worker moves an iPhone to mode 2, one from an older worker moves it back, and a companion's report changes nothing.
 * The push service is a fake. PGlite is not a dependency (see tests/reminders-tick.test.ts); without it this file is
 * skipped:
 *   npm install --no-save @electric-sql/pglite && npx vitest run tests/push-mode-db.test.ts
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import * as schema from "@/lib/db/schema";

interface Lite { exec(sql: string): Promise<unknown>; query<T>(sql: string): Promise<{ rows: T[] }> }
const PGLITE = "@electric-sql/pglite";
const lite = await import(/* @vite-ignore */ PGLITE).then((m: { PGlite: new () => Lite }) => new m.PGlite(), () => null);
const pg = lite as Lite;
const pdb = lite ? (await import("drizzle-orm/pglite")).drizzle(lite as never, { schema }) : null;

const ops: { level: string; m: string; data: Record<string, unknown> }[] = [];
const sent: { endpoint: string; body: string; topic: string; ttl: number }[] = [];
vi.mock("@/lib/db", async () => ({ db: () => pdb, hasDatabase: () => false, schema: await import("@/lib/db/schema") }));
vi.mock("@/lib/ops", () => ({ logOps: vi.fn(async (_s: string, level: string, m: string, data: Record<string, unknown> = {}) => { ops.push({ level, m, data }); }) }));
vi.mock("@/lib/errors", async (orig) => ({ ...(await orig<typeof import("@/lib/errors")>()), recordError: vi.fn(async () => undefined) }));
vi.mock("web-push", () => ({
  default: {
    sendNotification: vi.fn(async (to: { endpoint: string }, body: string, o: { topic: string; TTL: number }) => {
      sent.push({ endpoint: to.endpoint, body, topic: o.topic, ttl: o.TTL });
      return { statusCode: 201 };
    }),
  },
}));

const KEY = "test-vapid-private-key";
process.env.VAPID_PRIVATE_KEY = KEY;
process.env.VAPID_PUBLIC_KEY = "test-vapid-public-key";
process.env.NEXT_PUBLIC_SITE_URL = "https://restockwire.com";

const { sendPushToRows } = await import("@/lib/push/server");
const { restockPayload, testPayload, TIDY_WORKER } = await import("@/lib/push/payload");
const { receiptToken } = await import("@/lib/push/receipt");
const { POST } = await import("@/app/api/push/receipt/route");

const IPHONE_27 = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36";
const DAY = 24 * 3600 * 1000;

beforeAll(async () => {
  if (!lite) return;
  const dir = new URL("../drizzle/", import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    try { await pg.exec(readFileSync(new URL(f, dir), "utf8").replaceAll("--> statement-breakpoint", "")); }
    catch (e) { throw new Error(`${f}: ${(e as Error).message}`); }
  }
  await pg.exec("insert into users (id, email) values ('m', 'm@example.com')");
});

beforeEach(async () => {
  sent.length = 0;
  ops.length = 0;
  if (!lite) return;
  await pg.exec("delete from push_subscriptions");
});

/** One device row; dates in days before now. */
async function device(id: string, o: { ua: string; platform: string; mode?: number; createdDays?: number; sentDays?: number | null; deliveredDays?: number | null }) {
  const at = (d: number | null | undefined) => (d == null ? "null" : `'${new Date(Date.now() - d * DAY).toISOString()}'`);
  await pg.exec(`insert into push_subscriptions (id, user_id, endpoint, p256dh, auth, platform, standalone, user_agent, created_at, last_sent_at, last_delivered_at${o.mode === undefined ? "" : ", push_mode"})
    values ('${id}', 'm', 'https://web.push.apple.com/${id}', 'p', 'a', '${o.platform}', true, '${o.ua}', ${at(o.createdDays ?? 30)}, ${at(o.sentDays)}, ${at(o.deliveredDays)}${o.mode === undefined ? "" : `, ${o.mode}`})`);
}
const modeOf = (id: string) => pg.query<{ push_mode: number }>(`select push_mode from push_subscriptions where id = '${id}'`).then((r) => r.rows[0]?.push_mode);
const rowsOf = async () => pdb!.select().from(schema.pushSubscriptions).orderBy(schema.pushSubscriptions.id);
const post = (body: unknown) => POST(new Request("https://restockwire.com/api/push/receipt", { method: "POST", body: JSON.stringify(body) }));

const line = {
  store: { storeNumber: "R055", name: "Somerset", city: "Troy", state: "MI", slug: "somerset", country: "us" as const },
  item: { partNumber: "MK1G4LL/A", model: "iPhone Duo", storage: "512GB", color: "Star White" },
  quote: "Available Today",
};

describe.skipIf(!lite)("declarative pushes against the database", () => {
  it("migration 0029: every existing row starts on 0", async () => {
    await device("a", { ua: IPHONE_27, platform: "ios" });
    expect(await modeOf("a")).toBe(0);
  });

  it("the sender: classic, quiet (banner alone), mode 2 with its companion, and an Android phone, in one call", async () => {
    await device("classic", { ua: IPHONE_27, platform: "ios", sentDays: 0.01, deliveredDays: 1 });
    await device("quiet", { ua: IPHONE_27, platform: "ios", sentDays: 0.01, deliveredDays: 9 });
    await device("two", { ua: IPHONE_27, platform: "ios", mode: 2, sentDays: 0.01, deliveredDays: 5 });
    await device("droid", { ua: ANDROID, platform: "android", mode: 2, sentDays: 0.01, deliveredDays: null });
    const payload = restockPayload(line as never, "w1", new Date());
    const r = await sendPushToRows(await rowsOf(), payload, { events: [5_000_000_001] });
    expect(r).toMatchObject({ sent: 4, failed: 0 });
    const to = (id: string) => sent.filter((s) => s.endpoint.endsWith(`/${id}`));
    expect(JSON.parse(to("classic")[0].body)).toMatchObject({ kind: "restock", r: expect.any(String) });
    expect(to("quiet").map((s) => JSON.parse(s.body).web_push)).toEqual([8030]);
    const [banner, companion] = to("two");
    expect(JSON.parse(banner.body).notification.navigate).toMatch(/^https:\/\/restockwire\.com\/account\?from=push&store=R\d+&part=.+/);
    expect(JSON.parse(companion.body)).toMatchObject({ silent: true, tag: payload.tag });
    expect(companion.topic).not.toBe(banner.topic);
    expect(companion.ttl).toBe(60);
    expect(sent.indexOf(banner)).toBeLessThan(sent.indexOf(companion));
    expect(to("droid")).toHaveLength(1); // not an iPhone: classic, whatever its row says
    expect(JSON.parse(to("droid")[0].body).r).toEqual(expect.any(String));
    expect(ops.find((o) => o.m.startsWith("push restock:"))?.data.declarative).toBe(2);
  });

  it("\"Send a test\" to a mode-2 iPhone is one banner", async () => {
    await device("two", { ua: IPHONE_27, platform: "ios", mode: 2, deliveredDays: null });
    await sendPushToRows(await rowsOf(), testPayload({ device: "iPhone (Home Screen app)" }), { ttlSec: 60, source: "web" });
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0].body).web_push).toBe(8030);
  });

  it("the receipt route: current worker → 2, older worker → back to 0, a companion's report → nothing but a log line", async () => {
    await device("p", { ua: IPHONE_27, platform: "ios", sentDays: 0.001 });
    const token = () => receiptToken("p", [], Date.now() - 1000, KEY);
    expect((await post({ r: token(), sv: TIDY_WORKER })).status).toBe(204);
    expect(await modeOf("p")).toBe(2);
    expect(ops.some((o) => o.m === "push mode 0 -> 2" && o.data.why === "receipt")).toBe(true);
    await post({ r: token(), seen: { b0: 1, b1: 1, m: 1, x: 1, s: 0 }, sv: TIDY_WORKER });
    expect(ops.some((o) => o.m === "push companion report" && o.data.b0 === 1)).toBe(true);
    expect(await modeOf("p")).toBe(2);
    await post({ r: token(), sv: "2026-12-03.1" });
    expect(await modeOf("p")).toBe(0);
    await post({ r: token(), sv: "2026-12-03.1" }); // stays classic
    expect(await modeOf("p")).toBe(0);
    await post({ r: "forged.1.1796000000000.AAAAAAAAAAAAAAAAAAAAAA", sv: TIDY_WORKER }); // not ours: nothing moves
    expect(await modeOf("p")).toBe(0);
  });

  it("the receipt route never moves an Android phone, an iPhone in Safari, or a row set to 9", async () => {
    await device("droid", { ua: ANDROID, platform: "android" });
    await device("nine", { ua: IPHONE_27, platform: "ios", mode: 9 });
    await pg.exec(`insert into push_subscriptions (id, user_id, endpoint, p256dh, auth, platform, standalone, user_agent) values ('tab', 'm', 'https://web.push.apple.com/tab', 'p', 'a', 'ios', false, '${IPHONE_27}')`);
    for (const id of ["droid", "nine", "tab"]) await post({ r: receiptToken(id, [], Date.now() - 1000, KEY), sv: TIDY_WORKER });
    expect([await modeOf("droid"), await modeOf("nine"), await modeOf("tab")]).toEqual([0, 9, 0]);
  });
});
