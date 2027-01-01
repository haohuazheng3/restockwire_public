import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { listings } from "@/lib/pokemon/catalog";
import { listedPrice } from "@/lib/pokemon/prices";
import { dueListings, normalMs } from "@/lib/pokemon/cadence";
import { GET } from "@/app/api/pokemon/go/route";
import { GET as publicBoard } from "@/app/api/pokemon/live/route";
import { publicListing } from "@/app/pokemon/[[...parts]]/publicListing";
import { alertRoutes, type AlertRoute } from "@/lib/pokemon/alertRoutes";
import { setupState } from "@/lib/pokemon/setup";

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
const mail = vi.fn();
const push = vi.fn();
const devices = vi.fn();
vi.mock("@/lib/db", () => ({ db: () => pdb, hasDatabase: () => true }));
vi.mock("@/lib/push/server", () => ({ enabledSubscriptionsForUser: devices, sendPushToRows: push }));
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: mail };
  },
}));
const { drawingUrl } = await import("@/lib/pokemon/events");
const { publishCostcoQueue, observeEvents, liveEvents, previousCalendar, recentRetailEvents, enqueueEvents, resolveEventJob } = await import("@/lib/pokemon/eventStore");
const { parseWalmartDrawings } = await import("@/lib/pokemon/drawings");
const { dispatchPokemon } = await import("@/lib/pokemon/delivery");
const { sendPokemonTestEmail } = await import("@/lib/pokemon/email");
const { inventory, recordBatch, interruptBatch, recordCostcoOnline, setPokemonEmail, setPokemonEvents, membership, paidListingKeys, saveSelection } = await import("@/lib/pokemon/store");
const listing = listings.find((l) => l.key === "target-1012850570")!;
const inbox = "member@example.com";
const go = (query: string) => GET(new Request("https://restockwire.com/api/pokemon/go?" + query));

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "local-mock");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://restockwire.com");
  vi.stubEnv("ALERTS_FROM", "RestockWire <alerts@restockwire.com>");
  mail.mockReset().mockResolvedValue({ data: { id: "mock-mail-id" } });
  push.mockReset().mockResolvedValue({ sent: 1 });
  devices.mockReset().mockResolvedValue([{ id: 1 }]);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await lite?.close();
});

describe("Pokémon click-through and test mail", () => {
  it("redirects only exact catalog keys to the matching retailer SKU", () => {
    for (const item of listings) {
      const response = go("listing=" + item.key);
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(item.url);
      expect(response.headers.get("x-robots-tag")).toContain("noindex");
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
    for (const query of [
      "",
      "listing=https://example.com",
      "listing=retired",
      "listing=macys-29029625",
      "listing=gamestop-449048",
      "listing=" + listing.key + "&url=x",
      "listing=" + listing.key + "&listing=x",
    ]) {
      expect(go(query).status).toBe(404);
      expect(go(query).headers.has("location")).toBe(false);
    }
  });
  it("distinctly labels a test, uses the RestockWire sender, and strips provider errors", async () => {
    await expect(sendPokemonTestEmail(inbox, "test-1")).resolves.toBe("mock-mail-id");
    expect(mail.mock.calls[0][0]).toMatchObject({
      from: "RestockWire <alerts@restockwire.com>",
      replyTo: "contact@restockwire.com",
      to: inbox,
      subject: expect.stringContaining("test"),
      text: expect.stringContaining("/account/pokemon#pokemon-notifications"),
    });
    mail.mockRejectedValueOnce(new Error("private provider details"));
    await expect(sendPokemonTestEmail(inbox, "2")).rejects.toThrow(/^Could not send Pokémon email$/);
    await expect(sendPokemonTestEmail(inbox + ",attacker@example.com", "3")).rejects.toThrow();
    expect(mail).toHaveBeenCalledTimes(2);
  });
});

describe.skipIf(!lite)("Pokémon delivery queue with local PostgreSQL", () => {
  beforeAll(async () => {
    await pg.exec("create table poller_state(key text primary key,value jsonb,updated_at timestamptz)");
    await pg.exec("create table pokemon_warehouse_history(warehouse text,checked_at timestamptz,status text,restocked boolean,primary key(warehouse,checked_at))");
    await pg.exec("create table push_subscriptions (user_id text, disabled_at timestamptz)");
    await pg.exec("create table users (id text primary key, email text not null)");
    for (const file of ["0030_pokemon", "0031_pokemon_public_sample", "0032_pokemon_alert_options", "0033_pokemon_retail_events", "0034_pokemon_retailer_filter", "0040_pokemon_alert_routes"])
      await pg.exec(readFileSync("drizzle/" + file + ".sql", "utf8"));
    await pg.exec(readFileSync("drizzle/0037_pokemon_setup_drafts.sql", "utf8"));
    await pg.exec("begin;" + readFileSync("drizzle/0041_pokemon_nearby.sql", "utf8") + "commit;");
    await pg.exec("begin;" + readFileSync("drizzle/0042_pokemon_email_default.sql", "utf8") + "commit;");
    await pg.exec("begin;" + readFileSync("drizzle/0036_pokemon_release_history.sql", "utf8") + "commit;");
  }, 30000);
  beforeEach(async () => {
    await pg.exec(`
      truncate users, poller_state, pokemon_warehouse_history, push_subscriptions, pokemon_stock, pokemon_retail_events, pokemon_release_history, pokemon_offer_changes cascade;
      insert into users values ('a','${inbox}');
      insert into pokemon_preferences(user_id) values ('a');
      insert into pokemon_subscriptions(id,user_id,customer,status,usd,until_at) values ('sub','a','cus','active',5,now()+interval '1 day');
      insert into pokemon_watches(user_id,product,max_price_cents) values ('a','${listing.product.id}',2499);`);
  });
  it("persists public state and price changes, not single readings, faster checks, or reseller prices", async () => {
    const t = Date.now() - 290000;
    async function save(ms: number, state: "available" | "unavailable" | "marketplace", price: number) {
      await recordBatch([{ listing, reading: { state, price } }], new Date(t + ms), t + ms);
    }
    await save(0, "unavailable", 500);
    await save(30000, "unavailable", 500);
    await save(33000, "available", 800);
    await save(60000, "available", 2100);
    await save(90000, "available", 1800);
    expect((await inventory()).get(listing.key)?.streak).toBe(1);
    await save(120000, "available", 1800);
    await save(150000, "available", 1800);
    await save(180000, "available", 2800);
    await save(210000, "available", 2800);
    await save(240000, "marketplace", 7700);
    await save(270000, "marketplace", 7700);
    expect((await pg.query("select state,price_cents from pokemon_offer_changes order by checked_at")).rows).toEqual([
      { state: "unavailable", price_cents: null }, { state: "available", price_cents: 1800 },
      { state: "available", price_cents: 2800 }, { state: "marketplace", price_cents: null },
    ]);
  });
  async function restock(price: number | null = 2499) {
    const now = Date.now();
    for (const [i, state] of (["unavailable", "unavailable", "available", "available"] as const).entries()) {
      await recordBatch([{ listing, reading: { state, price } }], new Date(now - (3 - i) * 5000));
    }
  }
  async function both() {
    await Promise.all([dispatchPokemon("email"), dispatchPokemon("push")]);
  }
  async function retry() {
    await pg.exec("update pokemon_deliveries set retry_at=now(),email_retry_at=now()");
    await both();
  }

  it("keeps a catalog-wide outage and recovery out of both member channels", async () => {
    // One paid account per product so every listing is eligible, even under the smallest plan.
    const products = [...new Set(listings.map(l => l.product.id))];
    await pg.exec(`
      insert into users select product, product||'@example.com'
        from jsonb_array_elements_text('${JSON.stringify(products)}') as t(product);
      insert into pokemon_preferences(user_id,email_enabled,events_enabled)
        select id,true,true from users where id <> 'a';
      insert into pokemon_subscriptions(id,user_id,customer,status,usd,until_at)
        select id,id,id,'active',5,now()+interval '1 day' from users where id <> 'a';
      insert into pokemon_watches(user_id,product,created_at)
        select id,id,now()-interval '1 day' from users where id <> 'a';`);
    const watched = await paidListingKeys();
    expect(watched).toEqual(new Set(listings.map(l => l.key)));
    const group = listings.filter(l => l.store !== "costco");
    const direct = listings.filter(l => l.store === "costco");
    const t = Date.now() - 50000;
    async function check(ms: number, state: "available" | "unknown" | "unverified") {
      const reading = { state, price: state === "available" ? 2499 : null };
      const saved = await recordBatch(group.map(listing => ({ listing, reading })), new Date(t + ms), t + ms, watched);
      expect(saved.notify).toBe(false);
      // The direct worker withholds failed checks and only publishes trusted observations.
      if (state === "available") {
        for (const l of direct) expect(await recordCostcoOnline(l, true, false, new Date(t + ms))).toBe(false);
      }
    }
    await check(0, "available");
    await check(5000, "available");
    await interruptBatch(group, t + 10000);
    await both();
    await check(15000, "unknown");
    await check(20000, "unknown");
    await check(25000, "unverified");
    await check(30000, "unverified");
    await both();
    await check(40000, "available");
    await check(45000, "available");
    expect(await enqueueEvents()).toBe(false);
    await both();
    expect((await pg.query("select listing from pokemon_stock")).rows).toHaveLength(listings.length);
    expect((await pg.query("select listing from pokemon_deliveries")).rows).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
  });

  const wal = listings.find((l) => l.key === "walmart-15718673510")!;
  const amz = listings.find((l) => l.key === "amazon-B0H78BB9TY")!;
  const costco = listings.find((l) => l.key === "costco-2007495")!;
  it.each(["invitation", "preorder"] as const)("keeps the Amazon %s on its own two-observation path", async (kind) => {
    const now = Date.now();
    const source = kind === "invitation" ? "amazon" : "catalog";
    const event = { listing: amz.key, kind, url: amz.url, price: 2499, startsAt: null, endsAt: null };
    expect(await saveSelection("a", [amz.product.id], {}, [], ["shipping"])).toBe(true);
    await observeEvents(source, [amz.key], [event], now - (kind === "invitation" ? 20_000 : 65_000));
    expect(await enqueueEvents()).toBe(false);
    await observeEvents(source, [amz.key], [event], now);
    expect(await enqueueEvents()).toBe(true);
    await both();
    expect(await enqueueEvents()).toBe(false);
    expect(mail).toHaveBeenCalledOnce();
    expect(push).toHaveBeenCalledOnce();
  });

  it("sends one immediate Amazon restock after a minute baseline and a matched five-second confirmation", async () => {
    expect(await saveSelection("a", [amz.product.id], { [amz.product.id]: 4437 })).toBe(true);
    await pg.exec("update pokemon_watches set created_at=now()-interval '2 hours'");
    const t = Date.now() - 126_000;
    for (const seconds of [0, 60, 120, 125]) {
      const at = t + seconds * 1000;
      const reading = seconds < 120 ? { state: "marketplace", price: null } as const : { state: "available", price: 4437 } as const;
      await recordBatch([{ listing: amz, reading }], new Date(at), at, new Set([amz.key]), seconds === 125);
      await both();
      expect(mail).toHaveBeenCalledTimes(Number(seconds === 125));
      expect(push).toHaveBeenCalledTimes(Number(seconds === 125));
    }
    await retry();
    expect(mail).toHaveBeenCalledOnce();
    expect(push).toHaveBeenCalledOnce();
  });
  async function queueSelection() {
    expect(await saveSelection("a", [costco.product.id], {}, [], alertRoutes.filter(r => r !== "queue"))).toBe(true);
    await pg.exec("update pokemon_watches set created_at=now()-interval '1 hour';");
  }
  it("sends the exact waiting room link once, with no Walmart parameters or promise of stock", async () => {
    await queueSelection();
    const time = Date.now() - 2000;
    await publishCostcoQueue(costco.sku, time, true);
    expect(await liveEvents()).toEqual([expect.objectContaining({ listing: costco.key, kind: "queue", url: costco.url })]);
    expect(await enqueueEvents()).toBe(true);
    await both();
    await publishCostcoQueue(costco.sku, Date.now(), true);
    expect(await enqueueEvents()).toBe(false);
    await retry();
    expect(mail).toHaveBeenCalledOnce();
    expect(push).toHaveBeenCalledOnce();
    const message = push.mock.calls[0][1];
    expect(message.title).toBe("Costco waiting room · " + costco.product.title);
    expect(message.body).toContain("Item " + costco.sku + " · Last listed at " + listedPrice(costco.product.id) + " · ");
    expect(message.url).toBe("/api/pokemon/go?listing=costco-2007495");
    expect(mail.mock.calls[0][0].text).toContain(costco.url);
    expect(mail.mock.calls[0][0].text).not.toContain("Walmart");
    expect(push.mock.calls[0][2].ttlSec).toBeLessThanOrEqual(58);
    await publishCostcoQueue(costco.sku, time, false);
    expect(await liveEvents()).toEqual([]);
    expect(await recentRetailEvents()).toEqual([expect.objectContaining({ kind: "queue", listing: costco.key })]);
  });
  it.each(["queue off","costco off","events off","invalid","late","closed","expired plan"])(
    "checks the actual Costco queue and the watch again before dispatch (%s)", async (mode) => {
      await queueSelection();
      const time = Date.now() - (mode === "late" ? 61000 : 2000);
      await publishCostcoQueue(mode === "invalid" ? "2022357" : costco.sku, time, true);
      expect(await enqueueEvents()).toBe(!["late","invalid"].includes(mode));
      if (mode === "queue off") await pg.exec("update pokemon_preferences set excluded_routes='{queue}'");
      if (mode === "costco off") await pg.exec("update pokemon_preferences set excluded_retailers='{costco}'");
      if (mode === "events off") await pg.exec("update pokemon_preferences set events_enabled=false");
      if (mode === "closed") await publishCostcoQueue(costco.sku, time, false);
      if (mode === "expired plan") await pg.exec("update pokemon_subscriptions set until_at=now()-interval '1 minute'");
      await both();
      expect(mail).not.toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
    });
  async function localReturn(site = "1", status = "LOWSTOCK", restocked = true) {
    const area = { zip: "98134", miles: 10 as const, warehouses: ["1"] };
    expect(await saveSelection("a", [costco.product.id], {}, [], [...alertRoutes], area)).toBe(true);
    const at = Date.now() - 1000;
    const time = new Date(at).toISOString();
    await pg.exec(`update pokemon_watches set created_at=now()-interval '2 hours';
      insert into pokemon_warehouse_history values ('${site}','${time}','${status}',${restocked});
      insert into poller_state values ('pokemon:costco:warehouse:2007495:${site}',
      '{"status":"${status}","sku":"2007495","warehouse":"${site}","checkedAt":"${time}"}','${time}');`);
    return at;
  }
  it("sends only verified local returns to nearby subscribers, independently of the shipping setting", async () => {
    const { enqueueWarehouse } = await import("@/lib/pokemon/warehouseAlerts");
    const at = await localReturn();
    expect(await enqueueWarehouse("1", at)).toBe(true);
    expect(await enqueueWarehouse("1", at)).toBe(false);
    await both();
    await retry();
    expect(mail).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
    expect(mail.mock.calls[0][0].text).toContain("Costco Seattle, WA #1 · Low stock");
    expect(push.mock.calls[0][1].url).toContain("/seattle/1/in-store/2007495");
    expect(push.mock.calls[0][1].body).not.toContain("Available online");
    // The notice names the exact product. The only amount is the labelled Costco.com price.
    const online = listedPrice(costco.product.id)!;
    expect(push.mock.calls[0][1]).toMatchObject({
      title: "In store · " + costco.product.title,
      body: "Costco Seattle, WA #1 · Low stock · Item 2007495 · " + online + " at Costco.com · Call ahead",
    });
    expect(mail.mock.calls[0][0].subject).toBe("In store · " + costco.product.title + " · Costco Seattle, WA #1");
    expect(mail.mock.calls[0][0].text).toContain(online + " at Costco.com. In-person purchase only. The warehouse price can differ from Costco.com.");
    expect(await enqueueWarehouse("1", at)).toBe(false);
  });
  it.each([["454","INSTOCK",true],["1","INSTOCK",false],["1","NOSTOCK",true]] as const)
    ("rejects a distant, initial or empty reading %s %s %s", async (site, status, restocked) => {
      const { enqueueWarehouse } = await import("@/lib/pokemon/warehouseAlerts");
      expect(await enqueueWarehouse(site, await localReturn(site, status, restocked))).toBe(false);
      await both();
      expect(mail).not.toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
    });
  it.each(["zip", "membership", "latest", "retailer", "removed"])("rechecks %s before local delivery", async change => {
    const { enqueueWarehouse } = await import("@/lib/pokemon/warehouseAlerts");
    expect(await enqueueWarehouse("1", await localReturn())).toBe(true);
    if (change === "zip") {
      await saveSelection("a", [costco.product.id], {}, [], [], { zip: "92618", miles: 10, warehouses: ["454"] });
    } else if (change === "retailer") await pg.exec("update pokemon_preferences set excluded_retailers='{costco}'");
    else if (change === "membership") await pg.exec("update pokemon_subscriptions set status='canceled'");
    else if (change === "removed") await saveSelection("a", [], {}, [], [], null);
    else await pg.exec("update poller_state set value='{}'::jsonb");
    await both();
    expect(mail).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
  it("sends a Costco member restock without publishing its time, then records the public return independently", async () => {
    await saveSelection("a", [costco.product.id]);
    const at = Date.now() - 65_000;
    const write = (ms: number, stock: boolean, restock: boolean, slot: number | null) =>
      recordCostcoOnline(costco, stock, restock, new Date(at + ms), slot == null ? null : at + slot);
    await write(90, false, false, 0);
    const initial = (await inventory()).get(costco.key)!;
    expect(await write(16_650, true, true, null)).toBe(true);
    expect((await inventory()).get(costco.key)).toEqual(initial);
    expect((await pg.query("select state from pokemon_offer_changes")).rows).toEqual([{ state: "unavailable" }]);
    await write(30_100, true, false, 30_000);
    expect((await inventory()).get(costco.key)).toMatchObject({
      state: "available", last_restock: new Date(at + 30_100), checked_at: new Date(at + 30_100),
    });
    await write(45_100, false, false, null);
    expect((await inventory()).get(costco.key)?.state).toBe("available");
    await write(60_110, false, false, 60_000);
    expect((await inventory()).get(costco.key)).toMatchObject({
      state: "unavailable", last_restock: new Date(at + 30_100),
    });
    expect((await pg.query("select listing from pokemon_deliveries")).rows).toEqual([{ listing: costco.key }]);
  });
  it("does not expose an intermediate Costco check on a cold start or through a replay", async () => {
    const start = Date.now() - 40_000;
    await recordCostcoOnline(costco, false, false, new Date(start), null);
    expect((await inventory()).has(costco.key)).toBe(false);
    await recordCostcoOnline(costco, false, false, new Date(start + 15_040), start + 15_000);
    const initial = (await inventory()).get(costco.key);
    await recordCostcoOnline(costco, true, true, new Date(start + 30_100), start + 30_000);
    await recordCostcoOnline(costco, true, true, new Date(start + 30_100), null);
    expect((await inventory()).get(costco.key)).toEqual(initial);
    expect((await pg.query("select state from pokemon_offer_changes")).rows).toEqual([{ state: "unavailable" }]);
  });
  it("publishes direct Costco stock while suppressing a second batch inside the quiet period", async () => {
    await saveSelection("a", [costco.product.id]);
    const start = Date.now() - 52000;
    const write = (available: boolean, restocked: boolean, seconds: number) =>
      recordCostcoOnline(costco, available, restocked, new Date(start + 1000 * seconds), start + 1000 * seconds);
    expect(await write(true, false, 0)).toBe(false);
    expect((await inventory()).get(costco.key)).toMatchObject({
      state: "available", candidate: "available", price: null, last_restock: null, checked_at: new Date(start),
    });
    expect(await write(false, false, 12)).toBe(false);
    expect((await inventory()).get(costco.key)?.state).toBe("available");
    expect(await write(true, true, 25)).toBe(true);
    expect(await write(true, true, 25)).toBe(false);
    expect(await write(false, false, 12)).toBe(false);
    expect(await write(true, true, 37)).toBe(false);
    expect((await inventory()).get(costco.key)).toMatchObject({
      state: "available", price: null, last_restock: null, checked_at: new Date(start + 37000),
    });
    expect((await pg.query("select listing from pokemon_deliveries")).rows).toEqual([{ listing: costco.key }]);
    await both();
    await retry();
    expect(push).toHaveBeenCalledTimes(1);
    const listed = listedPrice(costco.product.id)!;
    expect(push.mock.calls[0][1]).toMatchObject({
      title: costco.product.title, body: "Costco · Last listed at " + listed + " · Available online", url: "/api/pokemon/go?listing=" + costco.key,
    });
    expect(mail).toHaveBeenCalledTimes(1);
    expect(mail.mock.calls[0][0].text).toContain(costco.url);
    expect(mail.mock.calls[0][0].text).toContain("Available online at Costco.");
    // Costco sends no price. The only amount is the dated listing price, always with its label.
    const sent = mail.mock.calls[0][0].subject + mail.mock.calls[0][0].text + mail.mock.calls[0][0].html;
    expect(mail.mock.calls[0][0].subject).toBe(costco.product.title + " available at Costco · last listed at " + listed);
    expect(sent.split("$").length).toBe(sent.split("isted at " + listed).length);
    expect(sent).toContain("Last listed at " + listed + ". Check the price and availability at checkout.");
    await write(false, false, 42);
    expect(await write(true, true, 51)).toBe(true);
    await both();
    expect(push).toHaveBeenCalledTimes(1);
    expect(mail).toHaveBeenCalledTimes(1);
  });
  it("drops old Costco pricing and requires an uncapped watch both at enqueue and at dispatch", async () => {
    await pg.exec(`update pokemon_watches set product='${costco.product.id}';
      insert into pokemon_stock(listing,checked_at,state,candidate,streak,price,stable_price,price_changed_at)
      values ('${costco.key}',now()-interval '2 minutes','available','available',2,2499,2499,now())`);
    const start = Date.now() - 30000;
    await recordCostcoOnline(costco, false, false, new Date(start));
    expect(await recordCostcoOnline(costco, true, true, new Date(start + 12000))).toBe(false);
    expect((await pg.query("select price,stable_price,price_changed_at from pokemon_stock")).rows)
      .toEqual([{ price: null, stable_price: null, price_changed_at: null }]);
    expect((await pg.query("select * from pokemon_deliveries")).rows).toEqual([]);
    await pg.exec("update pokemon_watches set max_price_cents=null");
    await recordCostcoOnline(costco, false, false, new Date(start + 20000));
    expect(await recordCostcoOnline(costco, true, true, new Date(start + 28000))).toBe(true);
    await pg.exec("update pokemon_watches set max_price_cents=2499");
    await both();
    expect(mail).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
  it("rejects wrong or missing Costco observations without overwriting a known state", async () => {
    const at = new Date();
    await recordCostcoOnline(costco, false, false, at, at.getTime());
    await expect(recordCostcoOnline(wal, true, true, at)).rejects.toThrow();
    await expect(recordCostcoOnline({ ...costco, sku: "other" }, true, true, at)).rejects.toThrow();
    await expect(recordCostcoOnline(costco, undefined as never, false, new Date(+at + 1))).rejects.toThrow();
    expect((await inventory()).get(costco.key)).toMatchObject({ state: "unavailable", checked_at: at });
  });
  const drawing = (now: number) => ({
    listing: wal.key,
    kind: "drawing" as const,
    price: 6997,
    startsAt: now + 60000,
    endsAt: now + 3600000,
    url: drawingUrl,
  });
  async function saveDraw(cap: number | null = 6997) {
    await setPokemonEvents("a", true);
    await pg.exec(`update pokemon_watches set product='${wal.product.id}', max_price_cents=${cap}`);
    const now = Date.now();
    const e = drawing(now);
    await observeEvents("calendar", [wal.key], [e], now - 1000);
    return e;
  }
  it("keeps exclusions across legacy saves and rejects a watch with no enabled retailer", async () => {
    const ids = [listing.product.id];
    const onlyTarget = listings.find((l) => l.store === "target" && l.product.stores.length === 1)!;
    await setPokemonEvents("a", true);
    expect((await membership("a")).excludedRetailers).toEqual([]);
    expect(await saveSelection("a", ids, undefined, ["target", "amazon"])).toBe(true);
    expect(await saveSelection("a", ids)).toBe(true);
    expect(await saveSelection("a", [...ids, onlyTarget.product.id])).toBe(false);
    expect(await saveSelection("a", ids, {}, listing.product.stores)).toBe(false);
    expect(await membership("a")).toMatchObject({
      ids, caps: { [listing.product.id]: 2499 }, emailEnabled: true, eventsEnabled: true, excludedRetailers: ["target", "amazon"],
    });
    expect(await saveSelection("a", [...ids, onlyTarget.product.id], undefined, [])).toBe(true);
    expect((await membership("a")).excludedRetailers).toEqual([]);
  });
  it("schedules the union of enabled SKUs and keeps excluded stores on their public cadence", async () => {
    const ids = [listing.product.id];
    const all = listings.filter((l) => l.product.id === ids[0]);
    const last = new Map(all.map((l) => [l.key, 0]));
    await saveSelection("a", ids, undefined, ["target"]);
    const selected = await paidListingKeys();
    const nonTarget = all.filter((l) => l.store !== "target");
    const target = all.filter((l) => l.store === "target");
    expect(selected).toEqual(new Set(nonTarget.map(l => l.key)));
    const accelerated = nonTarget.filter(l => l.store !== "amazon");
    expect(dueListings(all, selected, last, new Set(), 14_999)).toEqual([]);
    expect(new Set(dueListings(all, selected, last, new Set(), 15_000))).toEqual(new Set(accelerated));
    expect(new Set(dueListings(all, selected, last, new Set(), 60_000))).toEqual(new Set(all));
    expect(dueListings(all, selected, last, new Set(), normalMs)).toEqual(expect.arrayContaining(target));
    await pg.exec(`insert into users values ('b','b@example.com');
      insert into pokemon_subscriptions(id,user_id,customer,status,usd,until_at) values ('sub2','b','cus2','active',5,now()+interval '1 day')`);
    expect(await saveSelection("b", ids)).toBe(true);
    expect(await paidListingKeys()).toEqual(new Set(all.map((l) => l.key)));
    expect(dueListings(all, await paidListingKeys(), last, new Set(), 5_000)).toEqual(target);
    await restock();
    expect((await pg.query("select user_id from pokemon_deliveries")).rows).toEqual([{ user_id: "b" }]);
    await pg.exec("update pokemon_subscriptions set until_at=now() where user_id='b'");
    expect(await paidListingKeys()).toEqual(selected);
  });
  it("honors an excluded Walmart listing until a different active member watches it", async () => {
    await saveSelection("a", [wal.product.id], undefined, ["walmart"]);
    const last = new Map([[wal.key, 0]]);
    const due = async (at: number) => dueListings([wal], await paidListingKeys(), last, new Set(), at);
    expect(await due(29_999)).toEqual([]);
    expect(await due(30_000)).toEqual([wal]);
    await pg.exec(`insert into users values ('b','b@example.com');
      insert into pokemon_subscriptions(id,user_id,customer,status,usd,until_at) values ('sub2','b','cus2','active',5,now()+interval '1 day')`);
    expect(await saveSelection("b", [wal.product.id])).toBe(true);
    expect(await due(14_999)).toEqual([]);
    expect(await due(15_000)).toEqual([wal]);
    await pg.exec("update pokemon_subscriptions set until_at=now() where user_id='b'");
    expect(await due(15_000)).toEqual([]);
    expect(await due(30_000)).toEqual([wal]);
  });
  it("filters a price crossing at enqueue without silencing other retailers", async () => {
    const other = listings.find((l) => l.product.id === listing.product.id && l.store !== listing.store)!;
    await saveSelection("a", [listing.product.id], undefined, [listing.store]);
    const start = Date.now() - 20000;
    for (const [i, price] of [2500, 2500, 2499, 2499].entries())
      await recordBatch([listing, other].map((l) => ({ listing: l, reading: { state: "available", price } })), new Date(start + i * 5000));
    expect((await pg.query("select listing,price_from from pokemon_deliveries")).rows).toEqual([{ listing: other.key, price_from: 2500 }]);
    await both();
    expect(push).toHaveBeenCalledTimes(1);
    expect(mail).toHaveBeenCalledTimes(1);
  });
  it("cancels pending push and email retries even when a retailer is immediately enabled again", async () => {
    mail.mockResolvedValueOnce({ error: { statusCode: 500 } });
    push.mockResolvedValueOnce({ sent: 0 });
    await restock();
    await both();
    await saveSelection("a", [listing.product.id], undefined, ["target"]);
    await saveSelection("a", [listing.product.id], undefined, []);
    await retry();
    expect(mail).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
  });
  it("checks the retailer after claiming a push and before dispatching", async () => {
    await restock();
    devices.mockImplementationOnce(async () => {
      await pg.exec("update pokemon_preferences set excluded_retailers='{target}'");
      return [{ id: 1 }];
    });
    await dispatchPokemon("push");
    expect(devices).toHaveBeenCalledTimes(1);
    await retry();
    expect(devices).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
  });
  it("keeps 30-second high-priced public offers while suppressing both personal delivery channels", async () => {
    const draft = setupState({ add: listing.product.id });
    expect(draft.caps[listing.product.id]).toBe(26999);
    expect(await saveSelection("a", draft.ids, draft.caps, [], [])).toBe(true);
    const start = Date.now() - 92_000;
    for (const [ms, state, price] of [
      [0, "unavailable", null], [30000, "unavailable", null],
      [60000, "available", 39999], [63000, "available", 39999], [90000, "available", 39999],
      [91000, "available", 36999],
    ] as const) {
      await recordBatch([{ listing, reading: { state, price } }], new Date(start + ms), start + ms);
    }
    expect(publicListing(listing, await inventory())).toMatchObject({ state: "available", price: 39999 });
    const { rows } = await (await publicBoard()).json();
    // No delayed publication yet. A regular or accelerated table read must
    // never reach anonymous users, even with a valid stock confirmation.
    expect(rows).toContainEqual({ key: listing.key, state: "unknown", price: null, at: null });
    expect((await pg.query("select price_cents from pokemon_offer_changes where state='available'")).rows)
      .toEqual([{ price_cents: 39999 }]);
    await both();
    expect(mail).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect((await pg.query("select id from pokemon_deliveries")).rows).toHaveLength(0);
  });
  it("blocks regular restocks, price crossings and already-claimed deliveries when shipping is off", async () => {
    const ids = [listing.product.id];
    expect(await saveSelection("a", ids, undefined, [], ["shipping"])).toBe(true);
    expect((await paidListingKeys()).size).toBe(0);
    const start = Date.now() - 40000;
    for (const [i, price] of [null, null, 2199, 2199, 3599, 3599, 2499, 2499].entries()) {
      await recordBatch([{ listing, reading: { state: price ? "available" : "unavailable", price } }], new Date(start + i * 5000));
    }
    expect((await pg.query("select id from pokemon_deliveries")).rows).toHaveLength(0);
    expect(await saveSelection("a", [costco.product.id], {}, [], ["shipping", "queue"])).toBe(false);
    expect((await membership("a")).ids).toEqual(ids);
    await pg.exec("truncate pokemon_stock cascade");
    await saveSelection("a", ids, undefined, [], []);
    await restock();
    devices.mockImplementationOnce(async () => {
      await pg.exec("update pokemon_preferences set excluded_routes='{shipping}'");
      return [{ id: 1 }];
    });
    await dispatchPokemon("push");
    expect(devices).toHaveBeenCalledTimes(1);
    await retry();
    expect(mail).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
  it("retires a shipping retry even if the route is immediately re-enabled", async () => {
    mail.mockResolvedValueOnce({ error: { statusCode: 500 } });
    push.mockResolvedValueOnce({ sent: 0 });
    await restock();
    await both();
    for (const excluded of [["shipping"], []] as AlertRoute[][])
      expect(await saveSelection("a", [listing.product.id], undefined, [], excluded)).toBe(true);
    await retry();
    expect(mail).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
  });
  it.each(["drawing", "queue", "invitation", "preorder"] as const)("independently controls %s on both channels and keeps public events", async (kind) => {
    const now = Date.now();
    const l = kind === "invitation" ? amz : wal;
    const e = kind === "drawing" ? drawing(now) : kind === "queue" ?
      { listing: l.key, kind, url: l.url, price: 2499, startsAt: now + 600000, endsAt: now + 4200000 } :
      { listing: l.key, kind, url: l.url, price: 2499, startsAt: null, endsAt: null };
    if (kind === "drawing" || kind === "queue") await observeEvents("calendar", [l.key], [e], now, kind);
    else {
      const source = kind === "invitation" ? "amazon" : "catalog";
      await observeEvents(source, [l.key], [e], now - 5000);
      await observeEvents(source, [l.key], [e], now);
    }
    expect(await liveEvents()).toEqual([expect.objectContaining(e)]);
    expect(await saveSelection("a", [l.product.id], {}, [], [kind])).toBe(true);
    expect(await enqueueEvents()).toBe(false);
    const excludeOthers = alertRoutes.filter((route) => route !== kind);
    expect(await saveSelection("a", [l.product.id], {}, [], excludeOthers)).toBe(true);
    expect((await membership("a")).excludedRoutes).toEqual(excludeOthers);
    expect(await enqueueEvents()).toBe(true);
    expect(await enqueueEvents()).toBe(false);
    await both();
    expect(mail).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
    expect(await liveEvents()).toEqual([expect.objectContaining(e)]);
  });
  it("rechecks a specific event after enqueue and retires it before re-enabling", async () => {
    await saveDraw();
    expect(await enqueueEvents()).toBe(true);
    const { rows: [job] } = await pg.query<{ id: string }>("select id from pokemon_deliveries");
    await pg.exec("update pokemon_preferences set excluded_routes='{drawing}'");
    expect(await resolveEventJob(job.id, false)).toBeUndefined();
    expect(await resolveEventJob(job.id, true)).toBeUndefined();
    await saveSelection("a", [wal.product.id], undefined, [], ["drawing"]);
    await saveSelection("a", [wal.product.id], undefined, [], []);
    await retry();
    expect(await enqueueEvents()).toBe(false);
    expect(push).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
  });
  it("checks the retailer on release events at enqueue and at delivery without hiding public events", async () => {
    const e = await saveDraw();
    await saveSelection("a", [wal.product.id], undefined, ["walmart"]);
    expect(await liveEvents()).toEqual([expect.objectContaining(e)]);
    expect(await enqueueEvents()).toBe(false);
    await saveSelection("a", [wal.product.id], undefined, []);
    expect(await enqueueEvents()).toBe(true);
    const { rows: [job] } = await pg.query<{ id: string }>("select id from pokemon_deliveries");
    expect(await resolveEventJob(job.id, true)).toBeDefined();
    await pg.exec("update pokemon_preferences set excluded_retailers='{walmart}'");
    expect(await resolveEventJob(job.id, false)).toBeUndefined();
    expect(await resolveEventJob(job.id, true)).toBeUndefined();
    await both();
    expect(devices).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
  });
  it("keeps the public Walmart entry window separate from regular stock and sends one message per stage", async () => {
    const e = await saveDraw();
    expect(await liveEvents()).toEqual([expect.objectContaining(e)]);
    expect(await enqueueEvents()).toBe(true);
    expect(await enqueueEvents()).toBe(false);
    await both();
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][1].body).toContain("$69.97");
    expect(push.mock.calls[0][1].title).toContain("Upcoming drawing");
    expect(mail.mock.calls[0][0].text).toContain(drawingUrl);
    expect(mail.mock.calls[0][0].text).not.toContain("Available online");
    expect(go("listing=" + wal.key + "&drawing=1").headers.get("location")).toBe(drawingUrl);
    expect(go("listing=" + amz.key + "&drawing=1").status).toBe(404);
    await pg.exec("update pokemon_retail_events set starts_at=now()-interval '30 seconds'");
    await observeEvents("calendar", [wal.key], [{ ...e, startsAt: null }]);
    expect(await enqueueEvents()).toBe(true);
    await both();
    expect(push.mock.calls[1][1].title).toContain("Drawing window");
    expect(await enqueueEvents()).toBe(false);
    for (let i = 0; i < 4; i++)
      await recordBatch(
        [{ listing: wal, reading: { state: i < 2 ? "unavailable" : "available", price: 6997 } }],
        new Date(Date.now() - (4 - i) * 5000),
      );
    expect((await pg.query("select state from pokemon_stock")).rows[0]).toMatchObject({ state: "drawing" });
    expect((await pg.query("select id from pokemon_deliveries where event_id is null")).rows).toHaveLength(0);
  });
  describe("Walmart calendar notices", () => {
    // PGlite's now() follows Date.now(). Advance both clocks without changing
    // event IDs, rewriting the calendar, or faking the delivery timers.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const advance = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);
    it("replays the Dec 21 announcement, missed scan, public active badge and close without ever promoting stock", async () => {
      const start = Date.parse("2026-12-21T22:00:00Z");
      const endsAt = start + 3600000;
      const id = "15718673510", key = "walmart-" + id;
      const listing = listings.find((l) => l.key === key)!;
      const previousTime = Date.parse("2026-12-21T21:59:56.844Z");
      vi.setSystemTime(previousTime);
      await saveSelection("a", [listing.product.id]);
      await setPokemonEvents("a", true);
      const event = { ...drawing(start), listing: key, startsAt: start, endsAt };
      await observeEvents("calendar", [key], [event], previousTime);
      expect(await recentRetailEvents()).toEqual([]);
      vi.setSystemTime(Date.parse("2026-12-21T22:04:56.669Z"));
      await observeEvents("calendar", [key], []);
      expect(await liveEvents()).toMatchObject([{ listing: key, scheduledOnly: true, checkedAt: previousTime }]);
      expect(await enqueueEvents()).toBe(false);
      const card = { id, usItemId: id, canonicalUrl: "/ip/" + id, name: "Pokemon TCG Destined Rivals Elite Trainer Box",
        isDE: true, sellerName: "Walmart.com", price: 69.97, showDrawCTA: false, badges: { groups: [
          { name: "draw", members: [{ key: "DRAW_ELIGIBLE", text: "Drawing ends", slaText: "today, 3:00pm PST" }] },
        ] } };
      const modules = [{ type: "PrismItemCarousel", configs: { title: "Active drawings", productsConfig: { products: [card] } } }];
      const html = '<script id="__NEXT_DATA__">' + JSON.stringify({ props: { pageProps: { initialData: { contentLayout: { modules } } } } }) + "</script>";
      const previous = await previousCalendar("drawing");
      const results = parseWalmartDrawings(html, Date.now(), Date.parse("2026-12-18T22:17:13Z"), { previous });
      expect(results).toMatchObject([event]);
      await observeEvents("calendar", [key], results);
      expect((await liveEvents())[0].scheduledOnly).toBeUndefined();
      expect(await enqueueEvents()).toBe(true);
      await both();
      expect(push).toHaveBeenCalledTimes(1);
      expect(push.mock.calls[0][1].title).toContain("Drawing window");
      expect(mail).toHaveBeenCalledTimes(1);
      advance(60);
      await observeEvents("calendar", [key], results);
      expect(await enqueueEvents()).toBe(false);
      vi.setSystemTime(endsAt + 1000);
      expect(await liveEvents()).toEqual([]);
      expect(await enqueueEvents()).toBe(false);
      await pg.exec("delete from pokemon_retail_events");
      expect(await recentRetailEvents()).toMatchObject([event]);
    });
    it("withdraws an explicit close, suppresses early cancellations and never replays historical reminders", async () => {
      const event = await saveDraw();
      advance(10);
      await observeEvents("calendar", [wal.key], []);
      advance(60);
      expect(await previousCalendar("drawing")).toEqual([]);
      expect(await enqueueEvents()).toBe(false);
      const second = await saveDraw();
      advance(65);
      await observeEvents("calendar", [wal.key], [], Date.now(), "drawing", [wal.key]);
      expect(await liveEvents()).toEqual([]);
      expect(await enqueueEvents()).toBe(false);
      vi.setSystemTime(second.endsAt + 1000);
      expect((await recentRetailEvents()).map((e) => e.endsAt)).toEqual([second.endsAt]);
      expect(second.endsAt).not.toBe(event.endsAt);
    });
    const queue = (seconds: number) => {
      const startsAt = Date.now() + seconds * 1000;
      return {
        listing: wal.key, kind: "queue" as const, price: 6997, startsAt,
        endsAt: startsAt + 60 * 60000, url: wal.url,
      };
    };
    const readQueue = (e?: ReturnType<typeof queue>) =>
      observeEvents("calendar", [wal.key], e ? [e] : [], Date.now(), "queue");
    async function watchQueue() {
      expect(await saveSelection("a", [wal.product.id], { [wal.product.id]: 6997 })).toBe(true);
      await setPokemonEvents("a", true);
    }
    async function walmartRestock() {
      let enqueued = false;
      for (const state of ["unavailable", "unavailable", "available", "available"] as const) {
        advance(5);
        const created = await recordBatch([{ listing: wal, reading: { state, price: 6997 } }]);
        enqueued ||= created.notify;
      }
      return enqueued;
    }

    it("keeps independent drawing and queue snapshots for the same Walmart SKU", async () => {
      const draw = await saveDraw();
      await readQueue();
      expect(await liveEvents()).toEqual([expect.objectContaining(draw)]);
      advance(1);
      await observeEvents("calendar", [wal.key], []);
      const e = queue(600);
      await readQueue(e);
      advance(1);
      await observeEvents("calendar", [wal.key], []);
      await expect(observeEvents("calendar", [wal.key], [draw, e], Date.now(), "queue")).rejects.toThrow();
      expect(await liveEvents()).toEqual([expect.objectContaining(e)]);
    });

    it("requires a new drawing observation after the entry window starts", async () => {
      const draw = await saveDraw();
      expect(await enqueueEvents()).toBe(true);
      await both();
      advance(61);
      expect(await enqueueEvents()).toBe(false);
      await observeEvents("calendar", [wal.key], [{ ...draw, startsAt: null }]);
      expect(await enqueueEvents()).toBe(true);
      await both();
      expect(push).toHaveBeenCalledTimes(2);
      expect(push.mock.calls[1][1].title).toContain("Drawing window");
      expect(mail).toHaveBeenCalledTimes(2);
    });

    it("sends one announcement, then one rechecked five-minute reminder, never an opening claim", async () => {
      await watchQueue();
      const e = queue(360);
      await readQueue(e);
      expect(await enqueueEvents()).toBe(true);
      await both();
      advance(59);
      await readQueue(e);
      expect(await enqueueEvents()).toBe(false);
      advance(61); // T-4 minutes, but the last check was still outside the reminder window.
      expect(await enqueueEvents()).toBe(false);
      await readQueue(e);
      expect(await enqueueEvents()).toBe(true);
      await both();
      advance(30);
      await readQueue(e);
      expect(await enqueueEvents()).toBe(false);
      await retry();
      advance(210);
      expect(await enqueueEvents()).toBe(false);
      await both();
      expect((await pg.query("select event_phase from pokemon_deliveries order by id")).rows)
        .toEqual([{ event_phase: "scheduled" }, { event_phase: "open" }]);
      expect(push).toHaveBeenCalledTimes(2);
      expect(mail).toHaveBeenCalledTimes(2);
      expect(push.mock.calls[0][1].title).toContain("Upcoming queue");
      expect(push.mock.calls[1][1].title).toContain("Queue soon");
      for (const [, notice] of push.mock.calls) {
        expect(notice.title + " " + notice.body).not.toMatch(/now open|available online|preorder|drawing/i);
        expect(GET(new Request(new URL(notice.url, "https://restockwire.com"))).headers.get("location")).toBe(wal.url);
      }
      for (const [message] of mail.mock.calls) expect(message.text).toContain(wal.url);
    });

    it("does not send two alerts seconds apart when a queue is first found just before the reminder", async () => {
      await watchQueue();
      const e = queue(310);
      await readQueue(e);
      expect(await enqueueEvents()).toBe(false);
      advance(10);
      await readQueue(e);
      expect(await enqueueEvents()).toBe(true);
      await both();
      expect(push).toHaveBeenCalledTimes(1);
      expect(push.mock.calls[0][1].title).toContain("Queue soon");
      expect(mail).toHaveBeenCalledTimes(1);
    });

    it.each([300, 40])("only creates the reminder at T-%is and drops it on the start boundary", async (seconds) => {
      await watchQueue();
      const e = queue(seconds);
      await readQueue(e);
      expect(await enqueueEvents()).toBe(true);
      expect((await pg.query("select event_phase from pokemon_deliveries")).rows).toEqual([{ event_phase: "open" }]);
      advance(seconds);
      await both();
      expect(push).not.toHaveBeenCalled();
      expect(mail).not.toHaveBeenCalled();
      expect(await enqueueEvents()).toBe(false);
    });

    it("delivers an alternate queue SKU to the regular watch with the right product link and expiration", async () => {
      const regular = listings.find((l) => l.key === "walmart-20843972501")!;
      const sku = "20623912227";
      const e = { ...queue(40), price: 1497, listing: regular.key, url: "https://www.walmart.com/ip/" + sku };
      await saveSelection("a", [regular.product.id]);
      await setPokemonEvents("a", true);
      await observeEvents("calendar", [regular.key], [e], Date.now(), "queue");
      expect(await enqueueEvents()).toBe(true);
      await both();
      expect(push).toHaveBeenCalledTimes(1);
      const [, notice, options] = push.mock.calls[0];
      expect(notice.title).toMatch(/Mini Tin.*random/i);
      expect(options.ttlSec).toBe(40);
      expect(GET(new Request(new URL(notice.url, "https://restockwire.com"))).headers.get("location")).toBe(e.url);
      expect(mail.mock.calls[0][0].text).toContain(e.url);
      expect(go("listing=" + wal.key + "&queue=" + sku).status).toBe(404);
      expect(go("listing=" + regular.key + "&queue=21029102792").status).toBe(404);
      advance(10);
      await observeEvents("calendar", [regular.key], [{ ...e, url: regular.url }], Date.now(), "queue");
      expect(await enqueueEvents()).toBe(false);
    });

    it.each(["cancelled", "rescheduled"])("invalidates both channels when a queue is %s", async (change) => {
      await watchQueue();
      await readQueue(queue(240));
      expect(await enqueueEvents()).toBe(true);
      advance(5);
      const replacement = change === "rescheduled" ? queue(900) : undefined;
      await readQueue(replacement);
      await both();
      expect(push).not.toHaveBeenCalled();
      expect(mail).not.toHaveBeenCalled();
      expect(await enqueueEvents()).toBe(!!replacement);
      if (replacement) {
        expect(await liveEvents()).toEqual([expect.objectContaining(replacement)]);
        await both();
        expect(push).toHaveBeenCalledTimes(1);
        expect(mail).toHaveBeenCalledTimes(1);
        expect(await enqueueEvents()).toBe(false);
      } else {
        expect(await liveEvents()).toEqual([]);
        expect(await walmartRestock()).toBe(true);
      }
    });

    it.each([
      ["expired membership", "update pokemon_subscriptions set until_at=now()"],
      ["muted Walmart", "update pokemon_preferences set excluded_retailers='{walmart}'"],
      ["withdrawn consent", "update pokemon_preferences set events_enabled=false"],
      ["lower price cap", "update pokemon_watches set max_price_cents=6996"],
      ["unwatched product", "delete from pokemon_watches"],
    ])("checks %s at delivery and before the next queue notice", async (_, invalidate) => {
      await watchQueue();
      const e = queue(330);
      await readQueue(e);
      expect(await enqueueEvents()).toBe(true);
      await pg.exec(invalidate);
      await both();
      expect(push).not.toHaveBeenCalled();
      expect(mail).not.toHaveBeenCalled();
      advance(60);
      await readQueue(e);
      expect(await enqueueEvents()).toBe(false);
    });

    it("blocks conflicting Walmart stock and preorder jobs, including ones ready before the queue appeared", async () => {
      await watchQueue();
      expect(await walmartRestock()).toBe(true);
      advance(1);
      const preorder = { listing: wal.key, kind: "preorder" as const, price: 6997, url: wal.url, startsAt: null, endsAt: null };
      await observeEvents("catalog", [wal.key], [preorder], Date.now() - 22000);
      await observeEvents("catalog", [wal.key], [preorder], Date.now() - 2000);
      expect(await enqueueEvents()).toBe(true);
      expect((await pg.query("select id from pokemon_deliveries")).rows).toHaveLength(2);
      advance(1);
      const e = queue(240);
      await readQueue(e);
      expect(await liveEvents()).toEqual([expect.objectContaining(e)]);
      await both();
      expect(push).not.toHaveBeenCalled();
      expect(mail).not.toHaveBeenCalled();
      expect(await walmartRestock()).toBe(false);
      expect((await pg.query("select id from pokemon_deliveries where event_id is null")).rows).toHaveLength(1);
      expect(await enqueueEvents()).toBe(true);
      await both();
      expect(push).toHaveBeenCalledTimes(1);
      expect(mail).toHaveBeenCalledTimes(1);
    });

    it("hides the queue at drop time but guards against false restocks for one hour only", async () => {
      await watchQueue();
      await readQueue(queue(40));
      advance(40);
      await readQueue();
      expect(await liveEvents()).toEqual([]);
      expect(await enqueueEvents()).toBe(false);
      advance(55 * 60);
      expect(await walmartRestock()).toBe(false);
      advance(6 * 60);
      expect(await walmartRestock()).toBe(true);
      await both();
      expect(push).toHaveBeenCalledTimes(1);
      expect(push.mock.calls[0][1].body).toContain("Available online");
      expect(mail).toHaveBeenCalledTimes(1);
    });

    it("does not block a post-drop restock based on an unrefreshed announcement", async () => {
      await watchQueue();
      await readQueue(queue(301));
      advance(302);
      expect(await enqueueEvents()).toBe(false);
      expect(await walmartRestock()).toBe(true);
    });
  });
  it("rejects stale GameStop events and both delivery channels, including previously queued jobs", async () => {
    const retired = "gamestop-449048";
    await setPokemonEvents("a", true);
    await pg.exec(`
      insert into pokemon_retail_events(id,listing,product,kind,source,price,url,checked_at,valid_until,confirmed)
        values ('old','${retired}','${listing.product.id}','preorder','catalog',2499,
          'https://www.gamestop.com/449048.html',now(),now()+interval '60 seconds',true);
      insert into pokemon_stock(listing,state,candidate,streak,price,stable_price,last_restock,checked_at)
        values ('${retired}','available','available',2,2499,2499,now(),now());`);
    expect(await enqueueEvents()).toBe(false);
    expect(await liveEvents()).toEqual([]);
    expect((await inventory(true)).has(retired)).toBe(false);
    await pg.exec(`
      insert into pokemon_deliveries(user_id,listing,appeared,event_id,event_phase,email_attempts)
        values ('a','${retired}',now(),'old','open',0);
      insert into pokemon_deliveries(user_id,listing,appeared,email_attempts)
        select 'a',listing,last_restock,0 from pokemon_stock;`);
    await both();
    expect(push).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
    expect(devices).not.toHaveBeenCalled();
  });
  it("keeps every surviving opt-out if GameStop was the only enabled retailer", async () => {
    await pg.exec("update pokemon_preferences set excluded_retailers='{target,walmart,amazon,costco}'");
    expect(await paidListingKeys()).toEqual(new Set());
    expect(await saveSelection("a", [listing.product.id])).toBe(false);
    await restock();
    await both();
    expect(push).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
    await pg.exec("update pokemon_preferences set excluded_retailers='{target,amazon,gamestop}'");
    expect((await membership("a")).excludedRetailers).toEqual(["target", "amazon"]);
    expect(await saveSelection("a", [listing.product.id])).toBe(true);
    expect((await membership("a")).excludedRetailers).toEqual(["target", "amazon"]);
  });
  it("does not consume a notice before the member enables a device or email", async () => {
    await saveDraw();
    await setPokemonEmail("a", false);
    expect(await enqueueEvents()).toBe(false);
    await pg.exec("insert into push_subscriptions values ('a',now())");
    expect(await enqueueEvents()).toBe(false);
    await pg.exec("update push_subscriptions set disabled_at=null");
    expect(await enqueueEvents()).toBe(true);
    await both();
    expect(push).toHaveBeenCalledTimes(1);
    expect(mail).not.toHaveBeenCalled();
  });
  it("supersedes a preorder with a confirmed drawing, including queued jobs", async () => {
    const p = { listing: wal.key, kind: "preorder" as const, price: 6997, startsAt: null, endsAt: null, url: wal.url };
    await setPokemonEvents("a", true);
    await pg.exec(`update pokemon_watches set product='${wal.product.id}', max_price_cents=6997`);
    await observeEvents("catalog", [wal.key], [p], Date.now() - 22000);
    await observeEvents("catalog", [wal.key], [p], Date.now() - 2000);
    expect(await enqueueEvents()).toBe(true);
    await saveDraw();
    expect((await liveEvents()).map((e) => e.kind)).toEqual(["drawing"]);
    await both();
    expect(push).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
    expect(await enqueueEvents()).toBe(true);
    await both();
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][1].title).toContain("Upcoming drawing");
  });
  it.each([2499, 2498, 2500, null])("checks both sides of an in-stock price crossing for limit %s", async (cap) => {
    await pg.exec(`update pokemon_watches set max_price_cents=${cap}`);
    const start = Date.now() - 37000;
    for (const [i, price] of [2500, 2500, 2499, 2500, 2499, 2499, 2499, 2499].entries()) {
      await recordBatch([{ listing, reading: { state: "available", price } }], new Date(start + i * 5000));
      await both();
      expect(push).toHaveBeenCalledTimes(cap === 2499 && i >= 5 ? 1 : 0);
    }
    expect(mail).toHaveBeenCalledTimes(cap === 2499 ? 1 : 0);
    expect((await pg.query("select last_restock from pokemon_stock")).rows[0]).toEqual({ last_restock: null });
  });
  it("drops a price notice that is no longer eligible at dispatch", async () => {
    const start = Date.now() - 20000;
    for (const [i, price] of [2500, 2500, 2499, 2499].entries())
      await recordBatch([{ listing, reading: { state: "available", price } }], new Date(start + i * 5000));
    expect((await pg.query("select price_from from pokemon_deliveries")).rows).toEqual([{ price_from: 2500 }]);
    await pg.exec("update pokemon_watches set max_price_cents=null");
    await both();
    expect(push).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
  });
  it("honors the exact price cap and checks it again after enqueue", async () => {
    await saveDraw(4999);
    expect(await enqueueEvents()).toBe(false);
    await pg.exec("update pokemon_watches set max_price_cents=6997");
    expect(await enqueueEvents()).toBe(true);
    await pg.exec("update pokemon_watches set max_price_cents=6996");
    await both();
    expect(push).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
  });
  it.each(["off", "expired", "removed", "lapsed", "over", "stale", "unwatched"])(
    "rejects an invalidated drawing (%s)",
    async (scenario) => {
      await saveDraw();
      expect(await enqueueEvents()).toBe(true);
      if (scenario === "off") await setPokemonEvents("a", false);
      if (scenario === "expired") await pg.exec("update pokemon_retail_events set valid_until=now()");
      if (scenario === "removed") await observeEvents("calendar", [wal.key], []);
      if (scenario === "lapsed") await pg.exec("update pokemon_subscriptions set until_at=now()");
      if (scenario === "over") await pg.exec("update pokemon_retail_events set starts_at=now()-interval '1 hour', ends_at=now()");
      if (scenario === "stale") await pg.exec("update pokemon_deliveries set appeared=now()-interval '3 minutes'");
      if (scenario === "unwatched") await pg.exec("delete from pokemon_watches");
      await both();
      expect(push).not.toHaveBeenCalled();
      expect(mail).not.toHaveBeenCalled();
      if (["removed", "expired", "over"].includes(scenario)) expect(await liveEvents()).toHaveLength(0);
    },
  );
  it("requires two matching non-calendar observations, active consent, and a known price for capped alerts", async () => {
    const offer = { listing: amz.key, url: amz.url, kind: "invitation" as const, price: null, startsAt: null, endsAt: null };
    await pg.exec(`update pokemon_watches set product='${amz.product.id}'`);
    await observeEvents("amazon", [amz.key], [offer], Date.now() - 21000);
    expect(await liveEvents()).toHaveLength(0);
    await observeEvents("amazon", [amz.key], [offer]);
    expect(await liveEvents()).toHaveLength(1);
    await setPokemonEvents("a", true);
    expect(await enqueueEvents()).toBe(false);
    await setPokemonEvents("a", false);
    await pg.exec("update pokemon_watches set max_price_cents=null");
    expect(await enqueueEvents()).toBe(false);
    await setPokemonEvents("a", true);
    expect(await enqueueEvents()).toBe(true);
    await both();
    expect(push.mock.calls[0][1].title).toContain("invitation");
    expect(mail.mock.calls[0][0].text).toContain("Price unavailable");
    expect(mail.mock.calls[0][0].text).toContain(amz.url);
  });
  it("ignores forged and stale notices and never alters restock pricing", async () => {
    const now = Date.now();
    await observeEvents("calendar", [wal.key], [{ ...drawing(now), url: "https://other.example/" }, drawing(now - 7200000)]);
    expect(await liveEvents()).toHaveLength(0);
    expect(await enqueueEvents()).toBe(false);
    await restock();
    await both();
    expect(push.mock.calls[0][1].body).toContain("$24.99");
  });
  it.each([
    { enabled: true, price: 2499, expected: [{ email_attempts: 0 }] },
    { enabled: false, price: 2499, expected: [{ email_attempts: 3 }] },
    { enabled: true, price: 2498, expected: [{ email_attempts: 0 }] },
    { enabled: true, price: 2500, expected: [] },
    { enabled: true, price: null, expected: [] },
    { enabled: true, price: 0, expected: [] },
  ])(
    "enqueues only known, eligible prices at restock with email=$enabled and price=$price",
    async ({ enabled, price, expected }) => {
      await setPokemonEmail("a", enabled);
      await restock(price);
      const jobs = await pg.query("select email_attempts from pokemon_deliveries");
      expect(jobs.rows).toEqual(expected);
    },
  );
  it("extends an existing Day watch to Night with one cap and links the exact restocked SKU", async () => {
    const night = listings.find(l => l.key === "target-1012850572")!;
    const watched = await paidListingKeys();
    expect(watched.has(listing.key) && watched.has(night.key)).toBe(true);
    expect((await pg.query("select * from pokemon_watches")).rows).toHaveLength(1);
    await pg.exec("update pokemon_watches set max_price_cents=19799");
    const now = Date.now();
    for (const [i, state] of (["unavailable", "unavailable", "available", "available"] as const).entries()) {
      const t = now - (3 - i) * 3000;
      await recordBatch([
        { listing, reading: { state, price: 24999 } },
        { listing: night, reading: { state, price: 17999 } },
      ], new Date(t), t, watched);
    }
    await both();
    await retry();
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][1]).toMatchObject({
      title: expect.stringContaining("Night"), url: "/api/pokemon/go?listing=" + night.key,
    });
    expect(mail).toHaveBeenCalledTimes(1);
    expect(mail.mock.calls[0][0].text).toContain(night.url);
    expect(mail.mock.calls[0][0].text).not.toContain(listing.url);
  });
  it("keeps a watch active when its cap is cleared", async () => {
    await pg.exec("update pokemon_watches set max_price_cents=null");
    await restock(3200);
    await both();
    expect(push).toHaveBeenCalledTimes(1);
    expect(mail).toHaveBeenCalledTimes(1);
  });
  it("sends both once at the exact cap with the exact edition, SKU, price and opt-out link", async () => {
    await restock();
    await Promise.all([both(), both()]);
    await retry();
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][1]).toMatchObject({
      title: expect.stringContaining(listing.product.title),
      body: expect.stringContaining("$24.99"),
      url: "/api/pokemon/go?listing=" + listing.key,
    });
    expect(mail).toHaveBeenCalledTimes(1);
    const sent = mail.mock.calls[0][0];
    expect(sent.to).toBe(inbox);
    expect(sent.subject).toContain(listing.product.title);
    expect(sent.text).toContain(listing.url);
    expect(sent.html).toContain("/account/pokemon#pokemon-notifications");
    expect(sent.html).toContain("$24.99");
    const jobs = await pg.query(
      "select * from pokemon_deliveries where sent_at is not null and push_sent_at is not null and email_sent_at is not null",
    );
    expect(jobs.rows).toHaveLength(1);
  });
  it("allows opted-in mail without a push device", async () => {
    devices.mockResolvedValue([]);
    await restock();
    await both();
    expect(push).not.toHaveBeenCalled();
    expect(mail).toHaveBeenCalledTimes(1);
  });
  it("defaults email on for a first retailer edit and respects a later opt-out across edits", async () => {
    await pg.exec("delete from pokemon_preferences");
    const picks = [listing.product.id];
    expect(await saveSelection("a", picks, {}, ["amazon"])).toBe(true);
    expect((await membership("a")).emailEnabled).toBe(true);
    await restock();
    await both();
    expect(mail).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
    await setPokemonEmail("a", false);
    await setPokemonEvents("a", true);
    expect(await saveSelection("a", picks, {}, [], [])).toBe(true);
    expect((await membership("a")).emailEnabled).toBe(false);
  });
  it("does not retroactively email a restock after opting in", async () => {
    await pg.exec("delete from pokemon_preferences");
    await restock();
    await pg.exec("insert into pokemon_preferences values ('a',true)");
    await both();
    expect(push).toHaveBeenCalledTimes(1);
    expect(mail).not.toHaveBeenCalled();
  });
  it("checks current consent even if the job remains queued", async () => {
    await restock();
    await pg.exec("update pokemon_preferences set email_enabled=false");
    await both();
    expect(mail).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledTimes(1);
  });
  it("cancels an outstanding retry even after immediately opting back in", async () => {
    mail.mockResolvedValueOnce({ error: { statusCode: 500 } });
    await restock();
    await both();
    await setPokemonEmail("a", false);
    await setPokemonEmail("a", true);
    await retry();
    expect(mail).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
  });
  it("retries mail independently with a stable idempotency key and a three-attempt ceiling", async () => {
    mail.mockResolvedValue({ error: { statusCode: 503 } });
    await restock();
    await both();
    await both();
    expect(mail).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i++) await retry();
    expect(mail).toHaveBeenCalledTimes(3);
    expect(new Set(mail.mock.calls.map((c) => c[1].idempotencyKey)).size).toBe(1);
    expect(push).toHaveBeenCalledTimes(1);
  });
  it("does not repeat successful mail when push recovers", async () => {
    push.mockResolvedValueOnce({ sent: 0 });
    await restock();
    await both();
    await retry();
    await retry();
    expect(push).toHaveBeenCalledTimes(2);
    expect(push.mock.calls[0][1].tag).toBe(push.mock.calls[1][1].tag);
    expect(mail).toHaveBeenCalledTimes(1);
  });
  it("never enqueues over-cap restocks, even if the price falls while already in stock", async () => {
    await restock(2500);
    await recordBatch([{ listing, reading: { state: "available", price: 2400 } }], new Date(Date.now() + 500));
    expect((await pg.query("select * from pokemon_deliveries")).rows).toHaveLength(0);
  });
  it.each([
    "update pokemon_watches set max_price_cents=2498",
    "update pokemon_stock set price=2500",
    "update pokemon_stock set price=null",
    "update pokemon_stock set checked_at=now()-interval '21 seconds'",
    "update pokemon_stock set streak=1",
    "update pokemon_stock set last_restock=now()-interval '30 seconds'",
    "update pokemon_stock set candidate='unavailable'",
    "update pokemon_subscriptions set status='canceled'",
    "delete from pokemon_watches",
    "update pokemon_deliveries set appeared=now()-interval '3 minutes'",
    "update pokemon_deliveries set listing='retired'",
  ])("checks freshness and eligibility on each attempt after %s", async (change) => {
    await restock();
    await pg.exec(change);
    await both();
    expect(push).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
  });
  it("requires two matching prices after any replay, failed check or long interruption", async () => {
    const t = Date.now() - 65000;
    const write = (ms: number, price: number | null) =>
      recordBatch([{ listing, reading: { state: price ? "available" : "unavailable", price } }], new Date(t + ms), t + ms, new Set([listing.key]));
    await write(0, null);
    await write(5000, null);
    await write(10000, 2499);
    await write(10500, 2499);
    await write(16000, 2399);
    await write(48000, 2399);
    await interruptBatch([listing], t + 49000);
    await write(53000, 2399);
    await interruptBatch([listing], t + 48000); // failed result predating the new candidate
    expect((await pg.query("select candidate, streak from pokemon_stock")).rows).toEqual([{candidate:"available",streak:1}]);
    expect((await pg.query("select * from pokemon_deliveries")).rows).toHaveLength(0);
    await write(58000, 2399);
    await both();
    expect(push).toHaveBeenCalledTimes(1);
    expect(mail).toHaveBeenCalledTimes(1);
  });

  it("cannot push an interrupted stock check or an unconfirmed replacement price", async () => {
    await restock();
    await interruptBatch([listing], Date.now() + 1);
    await both();
    expect(push).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
    await pg.exec("update pokemon_stock set candidate='available',streak=2,price=2399");
    await both();
    expect(push).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
  });

  it.each([
    [1, 29, false], [1, 31, true], [2, 60, true], [3, 60, false], [3, 24 * 60 + 1, true],
  ] as const)("applies the per-user limit across %i accepted jobs starting %i minutes ago", async (count, minutes, allowed) => {
    for (let i = 0; i < count; i++) {
      await pg.exec(`insert into pokemon_deliveries(user_id,listing,appeared,push_sent_at,email_sent_at,sent_at)
        select 'a','${listing.key}',t,t,t,t from (select now()-interval '${minutes + i*60} minutes' as t) data`);
    }
    await restock();
    await both();
    expect(push).toHaveBeenCalledTimes(allowed ? 1 : 0);
    expect(mail).toHaveBeenCalledTimes(allowed ? 1 : 0);
  });

  it("ignores skipped jobs, separate SKUs, other members and release notices in the stock limit", async () => {
    await pg.exec(`insert into users values ('b','b@example.com');
      insert into pokemon_deliveries(user_id,listing,appeared,sent_at,push_sent_at)
      values ('a','${listing.key}',now()-interval '2 minutes',now(),null),
             ('b','${listing.key}',now()-interval '3 minutes',now(),now()),
             ('a','${wal.key}',now()-interval '4 minutes',now(),now())`);
    await restock();
    await both();
    expect(push).toHaveBeenCalledTimes(1);
    expect(mail).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][2].ttlSec).toBeLessThanOrEqual(30);
  });
  it("does not repeat a restock after rapid on/off oscillation, including a price crossing", async () => {
    const at = Date.now() - 25000;
    for (const [i,price] of [0,0,2499,2499,0,0,2499,2499,2600,2600,2399,2399].entries()) {
      await recordBatch([{listing, reading:{state:price?"available":"unavailable",price:price||null}}],new Date(at+i*2100));
      await both();
    }
    expect((await pg.query("select * from pokemon_deliveries")).rows).toHaveLength(3);
    expect(push).toHaveBeenCalledTimes(1);
    expect(mail).toHaveBeenCalledTimes(1);
  });

  it("backs off when Resend is rate-limited without blocking push", async () => {
    const clock = vi.spyOn(Date, "now");
    try {
      mail.mockResolvedValueOnce({ error: { statusCode: 429 }, headers: { "retry-after": "40" } });
      await restock();
      await dispatchPokemon("email");
      await retry();
      expect(mail).toHaveBeenCalledTimes(1);
      expect(push).toHaveBeenCalledTimes(1);
      clock.mockReturnValue(Date.now() + 41000);
      // Polling continued during the email backoff, with a fresh price match.
      await pg.exec("update pokemon_stock set checked_at=now()");
      await retry();
      expect(mail).toHaveBeenCalledTimes(2);
      expect(push).toHaveBeenCalledTimes(1);
    } finally {
      clock.mockRestore();
    }
  });
});
