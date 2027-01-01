// Database cases use the same optional in-memory Postgres setup as account-delete.test.ts.
// No external payment requests, users, credentials or production database are involved.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type Stripe from "stripe";
import { setupState } from "@/lib/pokemon/setup";

import { products, listings } from "@/lib/pokemon/catalog";
import { afterSignInPath } from "@/lib/signInRoute";

interface Lite {
  exec(query: string): Promise<unknown>;
  query<T>(query: string): Promise<{ rows: T[] }>;
}
const PGLITE = "@electric-sql/pglite";
const lite = await import(/* @vite-ignore */ PGLITE).then(
  (m: { PGlite: new () => Lite }) => new m.PGlite(),
  () => null,
);
const pg = lite as Lite;
const pdb = lite ? (await import("drizzle-orm/pglite")).drizzle(lite as never) : null;
const sessions = { create: vi.fn(), retrieve: vi.fn(), expire: vi.fn() };
const subscriptions = { retrieve: vi.fn(), update: vi.fn() };
const user = { id: "a", email: "test@example.com" };
const ensureUser = vi.fn(async (): Promise<typeof user | null> => user);
vi.mock("@/lib/stripe", () => ({ stripe: () => ({ checkout: { sessions }, subscriptions }) }));
vi.mock("@/lib/db", () => ({ db: () => pdb, hasDatabase: () => true }));
vi.mock("@/lib/auth", () => ({ ensureUser: () => ensureUser() }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => true }));
const { checkout, confirmCheckout, selectionError, pokemonApp, syncPokemon, updatePlan, pokemonWebhook } =
  await import("@/lib/pokemon/billing");
const { membership, saveSelection, covered, inventory, recordBatch, setPokemonEvents, setPokemonEmail } = await import("@/lib/pokemon/store");
const { POST } = await import("@/app/api/pokemon/route");
const { readPokemonDraft, savePokemonDraft } = await import("@/lib/pokemon/draftStore");

const ids = products.map((p) => p.id);
const now = Math.floor(Date.now() / 1000);
const end = now + 86400;
function sub(usd = 5, extra: object = {}) {
  return {
    id: "sub_pk",
    metadata: { app: pokemonApp, userId: "a" },
    customer: "cus_pk",
    status: "active",
    cancel_at_period_end: false,
    items: {
      data: [
        {
          id: "si_pk",
          quantity: 1,
          current_period_end: end,
          price: {
            id: "price_" + usd,
            product: "prod_pk",
            unit_amount: usd * 100,
            currency: "usd",
            recurring: { interval: "month", interval_count: 1 },
          },
        },
      ],
    },
    ...extra,
  } as unknown as Stripe.Subscription;
}
function session(product = ids[0]) {
  return {
    id: "cs_pk",
    url: "https://checkout.example.com/cs_pk",
    mode: "subscription",
    allow_promotion_codes: true,
    payment_method_collection: "if_required",
    status: "open",
    expires_at: end,
    customer: "cus_pk",
    metadata: { app: pokemonApp, userId: "a", product, setup_limit: "5" },
    client_reference_id: "a",
  };
}
function request(data: object, origin = "https://restockwire.com") {
  return POST(
    new Request("https://restockwire.com/api/pokemon", {
      method: "POST",
      headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
  );
}
describe("Pokémon subscription safeguards", () => {
  it("keeps both product and plan across sign-in, including users without an iPhone membership", () => {
    const next = "/account/pokemon?plan=10&add=" + ids[0];
    for (const paid of [false, true]) expect(afterSignInPath({ next, paid, home: "/" })).toBe(next);
  });
  it("checks the plan and the picks against the catalogue only, never against a stock reading", () => {
    expect(selectionError(5)).toBeNull();
    expect(selectionError(10)).toBeNull();
    expect(selectionError(5, ids[0])).toBeNull();
    expect(selectionError(5, ids.slice(0, 5))).toBeNull();
    expect(selectionError(5, ids.slice(0, 6))).toBeTruthy();
    expect(selectionError(5, "not-a-product")).toBeTruthy();
    expect(selectionError(7, ids[0])).toBeTruthy();
  });
  it("requires an enabled retailer for every pick but allows unused slots", () => {
    const excluded = products[0].stores.filter((store) => store !== "target");
    expect(selectionError(5, [ids[0]], excluded)).toBeNull();
    expect(selectionError(5, [ids[0]])).toBeNull();
    expect(selectionError(5, [ids[0]], [...products[0].stores])).toContain(products[0].title);
  });
  it("rejects cross-site, anonymous and malformed requests before any payment", async () => {
    expect((await request({ action: "cancel" }, "https://unrelated.example.com")).status).toBe(403);
    ensureUser.mockResolvedValueOnce(null);
    expect((await request({ action: "confirm" })).status).toBe(401);
    expect((await request({ action: "checkout", usd: 0 })).status).toBe(400);
    expect((await request({ action: "checkout", usd: 30, ids: [ids[0]] })).status).toBe(400);
    expect((await request({ action: "change", usd: 30, from: { usd: 20, next: null, until: end * 1000 } })).status).toBe(400);
    expect(sessions.create).not.toHaveBeenCalled();
  });
});
describe.skipIf(!lite)("Pokémon checkout, payment and saved alerts", () => {
  beforeAll(async () => {
    await pg.exec("create table users(id text primary key, email text, stripe_customer_id text)");
    await pg.exec("create table poller_state(key text primary key,value jsonb)");
    await pg.exec(readFileSync(new URL("../drizzle/0030_pokemon.sql", import.meta.url), "utf8"));
    await pg.exec(readFileSync(new URL("../drizzle/0031_pokemon_public_sample.sql", import.meta.url), "utf8"));
    await pg.exec(readFileSync(new URL("../drizzle/0032_pokemon_alert_options.sql", import.meta.url), "utf8"));
    await pg.exec(readFileSync(new URL("../drizzle/0033_pokemon_retail_events.sql", import.meta.url), "utf8"));
    await pg.exec(readFileSync(new URL("../drizzle/0034_pokemon_retailer_filter.sql", import.meta.url), "utf8"));
    await pg.exec(readFileSync(new URL("../drizzle/0037_pokemon_setup_drafts.sql", import.meta.url), "utf8"));
    await pg.exec(readFileSync(new URL("../drizzle/0040_pokemon_alert_routes.sql", import.meta.url), "utf8"));
    await pg.exec("begin;" + readFileSync("drizzle/0041_pokemon_nearby.sql", "utf8") + "commit;");
    await pg.exec("begin;" + readFileSync("drizzle/0042_pokemon_email_default.sql", "utf8") + "commit;");
  }, 15000);
  beforeEach(async () => {
    vi.clearAllMocks();
    await pg.exec(
      "truncate users cascade; insert into users values ('a','test@example.com','cus_iphone'), ('b','b@example.com',null)",
    );
    sessions.create.mockResolvedValue(session());
    sessions.retrieve.mockResolvedValue(session());
  });
  it("initializes only missing active preferences, preserving opt-outs and past deliveries", async () => {
    await pg.exec(`
      insert into users(id) values ('expired'), ('incomplete');
      insert into pokemon_subscriptions(id,user_id,customer,status,usd,until_at) values
        ('sub_a','a','cus_a','active',5,now()+interval '1 day'),
        ('sub_b','b','cus_b','active',5,now()+interval '1 day'),
        ('sub_c','expired','cus_c','active',5,now()-interval '1 day'),
        ('sub_d','incomplete','cus_d','incomplete',5,now()+interval '1 day');
      insert into pokemon_preferences(user_id,email_enabled,events_enabled) values ('b',false,true);
      insert into pokemon_deliveries(user_id,listing,appeared,email_attempts) values ('a','old',now(),3);
    `);
    await pg.exec("begin;" + readFileSync("drizzle/0042_pokemon_email_default.sql", "utf8") + "commit;");
    expect((await pg.query("select user_id,email_enabled,events_enabled from pokemon_preferences order by user_id")).rows).toEqual([
      { user_id: "a", email_enabled: true, events_enabled: false },
      { user_id: "b", email_enabled: false, events_enabled: true },
    ]);
    expect((await pg.query("select email_attempts from pokemon_deliveries")).rows).toEqual([{ email_attempts: 3 }]);
  });
  it("keeps retired retailers’ historical data out of current inventory", async () => {
    await pg.exec("truncate pokemon_stock");
    await pg.exec(`insert into pokemon_stock(listing,state,checked_at,candidate,streak,public_sample)
      values ('samsclub-19170800669','available',now(),'available',2,
        jsonb_build_object('listing','samsclub-19170800669','state','available','checked_at',now())),
        ('macys-28158882','available',now(),'available',2,
        jsonb_build_object('listing','macys-28158882','state','available','checked_at',now()))`);
    expect((await inventory()).size).toBe(0);
    expect((await pg.query("select listing from pokemon_stock")).rows).toHaveLength(2);
  });
  it("separates paid confirmations, prices and push jobs from 30-second public samples", async () => {
    await pg.exec("truncate pokemon_stock");
    await syncPokemon(sub(5), now);
    const listing = listings[0];
    expect(await saveSelection(user.id, [listing.product.id])).toBe(true);
    const start = Date.now() - 140_000;
    const check = async (seconds: number, price: number | null, delay = 50) => {
      const at = start + seconds * 1000;
      await recordBatch([{ listing, reading: { state: price ? "available" : "unavailable", price } }], new Date(at + delay), at, new Set([listing.key]));
      return (await inventory()).get(listing.key)!;
    };
    for (let second = 0; second < 30; second += 3) await check(second, null);
    const baseline = await check(30, null, 1200);
    expect(baseline.state).toBe("unavailable");
    expect(await check(33, 5999)).toEqual(baseline);
    expect(await check(36, 5999)).toEqual(baseline);
    expect(await check(39, 6099)).toEqual(baseline);
    expect((await pg.query("select state, price from pokemon_stock")).rows).toEqual([{ state: "available", price: 6099 }]);
    expect((await pg.query("select listing from pokemon_deliveries")).rows).toEqual([{ listing: listing.key }]);
    expect(await check(60, 6299)).toMatchObject({
      checked_at: new Date(start + 60_050),
      state: "unavailable",
      candidate: "available",
      streak: 1,
      last_restock: null,
    });
    expect(await check(90, 6399)).toMatchObject({
      state: "unavailable", candidate: "available", streak: 1, last_restock: null,
    });
    const confirmed = await check(120, 6399);
    expect(confirmed).toMatchObject({ state: "available", price: 6399, last_restock: new Date(start + 120_050) });
    expect((await pg.query("select listing from pokemon_deliveries")).rows).toHaveLength(1);
    await pg.exec("update pokemon_stock set public_sample = null");
    expect((await inventory()).size).toBe(0);
  });
  it.each([["target", 3], ["amazon", 5]] as const)(
    "keeps a short-lived %s price and restock out of the public sample and its history mask",
    async (store, seconds) => {
      await pg.exec("truncate pokemon_stock");
      await syncPokemon(sub(5), now);
      const [fast, normal] = listings.filter(l => l.store === store);
      expect(await saveSelection(user.id, [fast.product.id])).toBe(true);
      const start = Date.now() - 68_000;
      const monitored = new Set([fast.key]);
      const write = (elapsed: number, price: number | null, includeNormal = false) => {
        const t = start + elapsed * 1000;
        return recordBatch((includeNormal ? [fast, normal] : [fast]).map((listing) => ({
          listing, reading: { state: price ? "available" : "unavailable", price },
        })), new Date(t + 100), t, monitored);
      };
      await write(0, null);
      await write(seconds, null);
      await write(30, null);
      const before = (await inventory()).get(fast.key);
      // A mixed supplier response can move one public listing, but not its neighbor.
      const first = await write(30 + seconds, 2499, true);
      expect([...first.published]).toEqual([normal.key]);
      const confirmed = await write(30 + 2 * seconds, 2499);
      expect(confirmed.notify).toBe(true);
      expect(confirmed.published.size).toBe(0);
      expect((await inventory()).get(fast.key)).toEqual(before);
      await write(30 + 3 * seconds, null);
      await write(30 + 4 * seconds, null);
      expect([...(await write(60, null, true)).published]).toEqual([fast.key]);
      expect((await inventory()).get(fast.key)).toMatchObject({
        state: "unavailable", price: null, last_restock: null, checked_at: new Date(start + 60_100),
      });
      expect((await pg.query("select listing from pokemon_deliveries")).rows).toEqual([{ listing: fast.key }]);
    },
  );
  it("keeps the 15s Walmart watch private between 30s samples and alerts once after confirmation", async () => {
    await pg.exec("truncate pokemon_stock");
    await syncPokemon(sub(5), now);
    const listing = listings.find((l) => l.store === "walmart")!;
    expect(await saveSelection(user.id, [listing.product.id])).toBe(true);
    const start = Date.now() - 110_000;
    const watched = new Set([listing.key]);
    async function check(seconds: number, available: boolean, delay = 50) {
      const at = start + seconds * 1000;
      await recordBatch([{ listing, reading: available ? { state: "available", price: 4999 }
        : { state: "unavailable", price: null } }], new Date(at + delay), at, watched);
      return (await inventory()).get(listing.key)!;
    }
    const jobs = async () => (await pg.query("select listing from pokemon_deliveries")).rows;
    const first = await check(0, false);
    expect(await check(15, false)).toEqual(first);
    const baseline = await check(30, false, 1250);
    expect(baseline.state).toBe("unavailable");
    expect(await check(45, true)).toEqual(baseline);
    expect(await jobs()).toHaveLength(0);
    const firstPublic = await check(60, true);
    expect(firstPublic).toMatchObject({ state: "unavailable", candidate: "available", streak: 1 });
    expect(await jobs()).toEqual([{ listing: listing.key }]);
    expect(await check(75, true)).toEqual(firstPublic);
    expect(await check(90, true)).toMatchObject({ state: "available", price: 4999, streak: 2 });
    expect(await jobs()).toHaveLength(1);
  });
  it("allows ordinary 30s checks across retailers to absorb jitter without extending the paid confirmation window", async () => {
    const [ordinary, watched, delayed] = listings.filter((l) => l.store === "walmart");
    const target = listings.find((l) => l.store === "target")!;
    const keys = new Set([watched.key]);
    const at = Date.now() - 70_000;
    await pg.exec("truncate pokemon_stock");
    const batch = [ordinary, watched, delayed, target].map((listing) => ({ listing,
      reading: { state: "unavailable" as const, price: null } }));
    await recordBatch(batch, new Date(at), at, keys);
    await recordBatch(batch.filter((b) => b.listing !== delayed), new Date(at + 31_200), at + 30_000, keys);
    await recordBatch([batch[2]], new Date(at + 45_001), at + 45_000, keys);
    const rows = await pg.query<{ listing: string; streak: number }>("select listing,streak from pokemon_stock");
    expect(Object.fromEntries(rows.rows.map((r) => [r.listing, r.streak]))).toEqual({
      [ordinary.key]: 2, [watched.key]: 1, [delayed.key]: 1, [target.key]: 2,
    });
  });
  describe("three-step setup", () => {
    beforeEach(async () => {
      await pg.exec("truncate pokemon_stock");
      // Keep all retail and billing calls local; model Stripe echoing its specified expiry and metadata.
      sessions.create.mockImplementation(async (params: Stripe.Checkout.SessionCreateParams) => {
        const id = "cs_setup_" + sessions.create.mock.calls.length;
        return {
          ...session(),
          id,
          url: "https://checkout.example.com/" + id,
          expires_at: params.expires_at,
          cancel_url: params.cancel_url,
          allow_promotion_codes: params.allow_promotion_codes,
          payment_method_collection: params.payment_method_collection,
          metadata: params.metadata,
        };
      });
    });
    async function setup(usd: number, picks: string[], options?: Parameters<typeof checkout>[3]) {
      const url = await checkout(user, usd, picks, options);
      const params = sessions.create.mock.calls.at(-1)![0] as Stripe.Checkout.SessionCreateParams;
      const metadata = params.subscription_data!.metadata as Stripe.Metadata;
      const opened = await sessions.create.mock.results.at(-1)!.value;
      return { url, params, metadata, opened, subscription: sub(usd, { metadata }) };
    }
    it("checks the ZIP range on the real checkout and editor handlers, with no warehouse or shipping reading", async () => {
      const { localProduct } = await import("@/lib/pokemon/local");
      const { alertRoutes } = await import("@/lib/pokemon/alertRoutes");
      const nearby = { zip: "98134", miles: 25 };
      const payload = { action: "checkout", usd: 5, ids: [localProduct], nearby, excludedRoutes: [...alertRoutes] };
      expect((await request({ ...payload, nearby: { ...nearby, warehouses: ["454"] } })).status).toBe(400);
      expect(sessions.create).not.toHaveBeenCalled();
      // The readings below never decide who can buy: warehouse 6 reports nothing and 8 is 40 minutes old.
      for (const [id, status, age] of [["1", "NOSTOCK", 0], ["454", "INSTOCK", 0], ["6", "UNKNOWN", 0], ["8", "LOWSTOCK", 40]] as const) {
        const data = { warehouse: id, sku: "2007495", status, checkedAt: new Date(Date.now() - age * 60_000).toISOString() };
        await pg.exec(`insert into poller_state values ('pokemon:costco:warehouse:2007495:${id}','${JSON.stringify(data)}')`);
      }
      for (const target of products.filter(p => !p.stores.includes("costco")).slice(0, 5)) {
        const item = listings.find(l => l.product.id === target.id)!;
        const batch = [{ listing:item, reading: { state:"unavailable" as const, price:null } }];
        await recordBatch(batch, new Date(Date.now()-30000));
        await recordBatch(batch, new Date());
      }
      expect((await request({ ...payload, nearby: { ...nearby, miles: 50 } })).status).toBe(400);
      expect(sessions.create).not.toHaveBeenCalled();
      expect((await request(payload)).status).toBe(200);
      const params = sessions.create.mock.calls[0][0] as Stripe.Checkout.SessionCreateParams;
      expect(JSON.stringify(params)).not.toContain("98134");
      const metadata = params.subscription_data!.metadata as Stripe.Metadata;
      expect(metadata.setup_routes).toBe("in-store");
      await syncPokemon(sub(5, { metadata }), now);
      const stored = async () => (await pg.query<{ nearby: unknown }>("select nearby from pokemon_preferences where user_id='a'")).rows[0].nearby;
      // Every warehouse in range is saved, with or without a current report.
      const { verifyArea } = await import("@/lib/pokemon/nearby");
      const inRange = (await verifyArea(nearby as never))!.warehouses;
      expect(inRange).toContain("1");
      expect(inRange).not.toContain("454");
      expect(inRange.length).toBeGreaterThan(1);
      expect(await stored()).toEqual({ ...nearby, warehouses: inRange });
      // Ticked stores are saved only where they are in range.
      const ticked = { action:"save", ids:[localProduct], nearby: { ...nearby, stores:["1"] } };
      expect((await request({ ...ticked, nearby: { ...nearby, stores:["454"] } })).status).toBe(400);
      expect((await request({ ...ticked, nearby: { ...nearby, stores:["1","2","3","4","5","7"] } })).status).toBe(400);
      expect((await request({ ...ticked, nearby: { ...nearby, stores:["1","454"] } })).status).toBe(200);
      expect(await stored()).toEqual({ ...nearby, stores:["1"], warehouses:["1"] });
      const edit = { action:"save", ids:[localProduct], nearby: { zip:"92618", miles:10 } };
      expect((await request(edit)).status).toBe(200);
      expect((await request({ ...edit, nearby: { ...edit.nearby, miles: 50 } })).status).toBe(400);
      const moved = (await verifyArea(edit.nearby as never))!.warehouses;
      expect(moved).toContain("454");
      expect(await stored()).toEqual({ ...edit.nearby, warehouses: moved });
      expect((await request({ ...edit, nearby:null })).status).toBe(403);
      expect((await request({ ...edit, nearby:null, excludedRoutes:[] })).status).toBe(200);
      expect(await stored()).toBeNull();
      await pg.exec("truncate poller_state");
    });
    it("links the private ZIP only to its matching checkout and never sends it to Stripe", async () => {
      const { localProduct } = await import("@/lib/pokemon/local");
      const { alertRoutes } = await import("@/lib/pokemon/alertRoutes");
      const { selectionUrl, resumeSelection } = await import("@/lib/pokemon/draft");
      const nearby = { zip: "98134", miles: 25 as const, warehouses: ["1"] };
      const options = { caps: {}, emailEnabled: true, excludedRoutes: [...alertRoutes], nearby };
      const draft = { ...setupState({ picks: localProduct, step: "3" }), ...options };
      const legacy = { ...nearby, miles: 50 } as unknown as typeof nearby;
      expect(await savePokemonDraft("a", { ...draft, nearby: legacy })).toBe(false);
      await expect(checkout(user, 5, [localProduct], { ...options, nearby: legacy })).rejects.toThrow("Invalid local selection");
      expect(sessions.create).not.toHaveBeenCalled();
      const url = selectionUrl(draft);
      expect(url).toContain("near=1");
      expect(url).not.toContain("98134");
      expect(await savePokemonDraft("a", draft)).toBe(true);
      const saved = await readPokemonDraft("a");
      expect(saved?.nearby).toEqual({ zip: "98134", miles: 25 });
      expect(resumeSelection(Object.fromEntries(new URL(url, "https://restockwire.com").searchParams), saved)?.nearby?.zip).toBe("98134");
      const first = await setup(5, [localProduct], options);
      expect(first.metadata.setup_routes).toBe("in-store");
      expect(JSON.stringify(first.params)).not.toContain("98134");
      sessions.retrieve.mockResolvedValueOnce(first.opened);
      const next = await setup(5, [localProduct], { ...options, nearby: { zip: "92618", miles: 10, warehouses: ["454"] } });
      expect(sessions.expire).toHaveBeenCalledWith(first.opened.id);
      expect(JSON.stringify(next.params)).not.toContain("92618");
      await syncPokemon(first.subscription, now);
      expect((await membership("a")).limit).toBe(0);
      await syncPokemon(next.subscription, now + 1);
      expect(await saveSelection("a", [localProduct], {}, undefined, [], legacy)).toBe(false);
      expect(await membership("a")).toMatchObject({ ids: [localProduct], excludedRoutes: alertRoutes, nearby: { zip: "92618", miles: 10 } });
      expect(await readPokemonDraft("a")).toBeUndefined();
      expect(await saveSelection("a", [localProduct], {}, undefined, [], null)).toBe(true);
      await syncPokemon(next.subscription, now + 2);
      expect((await membership("a")).nearby).toBeNull();
    });
    function invoice(metadata: Stripe.Metadata, created = now + 10, until = end) {
      return {
        type: "invoice.paid",
        created,
        data: {
          object: {
            parent: { subscription_details: { subscription: "sub_pk", metadata } },
            lines: {
              data: [
                { period: { end: until }, parent: { subscription_item_details: { subscription: "sub_pk", proration: false } } },
              ],
            },
          },
        },
      } as unknown as Stripe.Event;
    }
    it("validates every ID and quota in the checkout API and never waits for a stock check", async () => {
      for (const input of [
        { ids: [] },
        { ids: [ids[0]], caps: { [ids[1]]: 100 } },
        { ids: [ids[0]], caps: { [ids[0]]: 0 } },
        { ids: [ids[0]], caps: { [ids[0]]: 10.99 } },
        { ids: [ids[0]], caps: { [ids[0]]: 1000000 } },
        { ids: [ids[0]], emailEnabled: "false" },
        { ids: [ids[0]], eventsEnabled: "false" },
        { ids: [ids[0]], limits: "10.0", caps: { [ids[0]]: 100 } },
        { ids: [ids[0]], excludedRoutes: "queue" },
        { ids: [ids[0]], excludedRoutes: ["queue", "queue"] },
        { ids: [ids[0]], excludedRoutes: ["pickup"] },
        { ids: [ids[0]], excludedRoutes: ["shipping", "preorder", "drawing", "queue", "invitation"] },
        { ids: [ids[0]], excludedRoutes: ["shipping", "preorder", "invitation"], excludedRetailers: ["walmart"] },
        { add: ids[0], excludedRoutes: [] },
        { ids: [ids[0]], excludedRetailers: "target" },
        { ids: [ids[0]], excludedRetailers: null },
        { ids: [ids[0]], excludedRetailers: ["macys"] },
        { ids: [ids[0]], excludedRetailers: ["amazon", "amazon"] },
        { ids: [ids[0]], excludedRetailers: products[0].stores },
        { add: ids[0], excludedRetailers: ["amazon"] },
        { add: ids[0], eventsEnabled: true },
        { add: ids[0], emailEnabled: true },
        { ids: [ids[0], ids[0]] },
        { ids: ids.slice(0, 6) },
        { ids: [ids[0], "bogus"] },
        { ids: [ids[1]], add: ids[0] },
        { usd: 10, ids: ids.slice(0, 11) },
        { usd: 20, ids: ids.slice(0, 21) },
      ]) {
        expect((await request({ action: "checkout", usd: 5, ...input })).status).toBe(400);
      }
      for (const [i, id] of ids.slice(0, 6).entries()) {
        const listing = listings.find((l) => l.product.id === id)!;
        const batch = [{ listing, reading: { state: "unavailable" as const, price: null } }];
        const when = Date.now() - (i === 2 ? 120_000 : 0);
        await recordBatch(batch, new Date(when - 30_000));
        await recordBatch(batch, new Date(when));
      }
      expect(sessions.create).not.toHaveBeenCalled();
      expect(
        (await request({ action: "checkout", usd: 5, ids: [ids[1], ids[0]], caps: { [ids[1]]: 5999 },
          emailEnabled: true, eventsEnabled: true, excludedRetailers: ["amazon"] })).status,
      ).toBe(200);
      expect(sessions.create.mock.calls[0][0].metadata).toMatchObject({
        pick_0: ids[1],
        pick_1: ids[0],
        setup_caps: "5999.0",
        setup_email: "1",
        setup_events: "1",
        setup_excluded: "amazon",
      });
      // ids[2] was last read two minutes ago and ids[7] has never been read. Neither holds up a checkout.
      expect((await request({ action: "checkout", usd: 5, ids: [ids[2], ids[7]] })).status).toBe(200);
      expect(sessions.create).toHaveBeenCalledTimes(2);
    });
    it("saves a private draft without sending alerts and activates default email only after payment", async () => {
      const state = setupState({ picks: ids.slice(0, 2).join(","), step: "3", caps: "3999.0", exclude: "amazon", events: "1", plan: "5" });
      expect(await savePokemonDraft("a", state)).toBe(true);
      expect(await readPokemonDraft("a")).toMatchObject({ ids: state.ids, caps: state.caps, excludedRetailers: ["amazon"], step: 3, usd: 0, eventsEnabled: false });
      expect(await readPokemonDraft("b")).toBeUndefined();
      expect(sessions.create).not.toHaveBeenCalled();
      const { metadata, subscription } = await setup(5, state.ids);
      expect(metadata).toMatchObject({ setup_email: "1", setup_events: "0" });
      expect(await membership("a")).toMatchObject({ ids: [], emailEnabled: false, eventsEnabled: false });
      await syncPokemon({ ...subscription, status: "incomplete" }, now);
      expect(await readPokemonDraft("a")).toBeDefined();
      expect((await membership("a")).emailEnabled).toBe(false);
      await syncPokemon(subscription, now + 1);
      expect(await membership("a")).toMatchObject({ ids: state.ids, emailEnabled: true, eventsEnabled: false });
      expect(await readPokemonDraft("a")).toBeUndefined();
      expect(await savePokemonDraft("a", state)).toBe(false);
      expect(await readPokemonDraft("a")).toBeUndefined();
      await pg.exec("update pokemon_preferences set email_enabled=false where user_id='a'");
      await syncPokemon(subscription, now + 2);
      expect((await membership("a")).emailEnabled).toBe(false);
    });
    it("defaults plan-only activations to email whether the invoice or subscription arrives first", async () => {
      await syncPokemon(sub(5, { status: "incomplete" }), now);
      expect((await membership("a")).emailEnabled).toBe(false);
      await pokemonWebhook(invoice({ app: pokemonApp, userId: "a" }, now + 1));
      expect((await membership("a")).emailEnabled).toBe(true);
      await setPokemonEmail("a", false);
      await syncPokemon(sub(), now + 2);
      await pokemonWebhook(invoice({ app: pokemonApp, userId: "a" }, now + 3));
      expect((await membership("a")).emailEnabled).toBe(false);
      await syncPokemon(sub(5, { id: "sub_b", metadata: { app: pokemonApp, userId: "b" } }), now);
      expect((await membership("b")).emailEnabled).toBe(true);
    });
    it.each([true, false])("restores missing preferences on reactivation without replaying watches (email=%s)", async (enabled) => {
      const { metadata, subscription } = await setup(5, [ids[0]], { caps: {}, emailEnabled: enabled });
      await syncPokemon(subscription, now);
      await saveSelection("a", []);
      await syncPokemon({ ...subscription, status: "past_due" }, now + 1);
      await pg.exec("delete from pokemon_preferences where user_id='a'");
      await pokemonWebhook(invoice(metadata, now + 2));
      expect(await membership("a")).toMatchObject({ ids: [], limit: 5, emailEnabled: enabled });
      await setPokemonEmail("a", !enabled);
      await syncPokemon(subscription, now + 3);
      expect((await membership("a")).emailEnabled).toBe(!enabled);
    });
    it("preserves type, store and price choices across drafts, cancellation, activation, legacy updates and renewal", async () => {
      const state = setupState({ add: ids[0] });
      const options: NonNullable<Parameters<typeof checkout>[3]> & { limits: string } = {
        caps: state.caps, limits: "50.0", emailEnabled: true, excludedRoutes: ["queue", "invitation"], excludedRetailers: ["amazon"],
      };
      expect(await savePokemonDraft("a", { ...state, ...options })).toBe(true);
      expect(await readPokemonDraft("a")).toMatchObject({ excludedRoutes: options.excludedRoutes, caps: state.caps, priceRule: state.priceRule });
      const first = await setup(5, state.ids, options);
      expect(first.metadata).toMatchObject({ setup_routes: "shipping,preorder,drawing", setup_events: "1" });
      const cancel = setupState(Object.fromEntries(new URL(first.params.cancel_url!).searchParams));
      expect(cancel).toMatchObject({
        excludedRoutes: options.excludedRoutes, excludedRetailers: ["amazon"], priceRule: state.priceRule, caps: state.caps, step: 3,
      });
      sessions.retrieve.mockResolvedValueOnce(first.opened);
      const reused = await setup(5, state.ids, options);
      expect(reused.url).toBe(first.url);
      sessions.retrieve.mockResolvedValueOnce(first.opened);
      const next = await setup(5, state.ids, { ...options, excludedRoutes: [] });
      expect(next.url).not.toBe(first.url);
      expect(next.metadata).toMatchObject({ setup_routes: "shipping,preorder,drawing,queue,invitation", setup_events: "1" });
      await syncPokemon(next.subscription, now);
      expect(await membership("a")).toMatchObject({
        emailEnabled: true, eventsEnabled: true, excludedRoutes: [], excludedRetailers: ["amazon"], caps: state.caps,
      });
      expect((await request({ action: "save", ids: state.ids, excludedRoutes: ["shipping", "invitation"] })).status).toBe(200);
      expect((await request({ action: "save", ids: state.ids })).status).toBe(200);
      await syncPokemon(next.subscription, now + 3);
      expect(await membership("a")).toMatchObject({
        emailEnabled: true, eventsEnabled: true, excludedRoutes: ["shipping", "invitation"], excludedRetailers: ["amazon"], caps: state.caps,
      });
      expect(await saveSelection("a", state.ids, {}, ["walmart", "amazon"])).toBe(false);
      expect((await membership("a")).caps).toEqual(state.caps);
    });
    it("honors a shipping-only choice with no legacy opt-in and restores all only on explicit change", async () => {
      const eventTypes = ["preorder", "drawing", "queue", "invitation"] as const;
      const first = await setup(5, [ids[0]], { caps: {}, emailEnabled: true, excludedRoutes: [...eventTypes] });
      expect(first.metadata).toMatchObject({ setup_events: "0", setup_routes: "shipping" });
      await syncPokemon(first.subscription, now);
      expect(await membership("a")).toMatchObject({ eventsEnabled: false, excludedRoutes: eventTypes });
      expect(await saveSelection("a", [ids[0]], {}, [], [])).toBe(true);
      expect(await membership("a")).toMatchObject({ eventsEnabled: true, excludedRoutes: [] });
      await setPokemonEvents("a", false);
      expect(await membership("a")).toMatchObject({ eventsEnabled: false, excludedRoutes: eventTypes });
    });
    it("keeps existing delivery preferences even across a stale Stripe confirmation", async () => {
      await pg.exec("insert into pokemon_preferences(user_id,email_enabled,events_enabled) values ('a',false,true)");
      const { metadata, subscription } = await setup(5, [ids[0]], { caps: {}, emailEnabled: true, eventsEnabled: false, excludedRetailers: ["amazon"] });
      expect(metadata).toMatchObject({ setup_email: "0", setup_events: "1" });
      await pg.exec("update pokemon_preferences set events_enabled=false where user_id='a'");
      await syncPokemon(subscription, now);
      expect(await membership("a")).toMatchObject({ emailEnabled: false, eventsEnabled: false, excludedRetailers: ["amazon"] });
    });
    it.each([5, 10, 20])("keeps Stripe, the paid quota and the worker in sync at $%i", async (usd) => {
      const selected = ids.slice(0, usd);
      const { params, subscription } = await setup(usd, selected);
      expect(params).toMatchObject({ allow_promotion_codes: true, payment_method_collection: "if_required" });
      expect(params.discounts).toBeUndefined();
      expect(params.line_items).toMatchObject([{ quantity: 1, price_data: {
        unit_amount: usd * 100, currency: "usd", recurring: { interval: "month" },
        product_data: { description: expect.stringContaining(usd + " products") },
      } }]);
      await syncPokemon(subscription, now);
      expect(await membership("a")).toMatchObject({ ids: selected, limit: usd });
      expect((await pdb!.execute(covered)).rows).toMatchObject(selected.map((product) => ({ product })));
      expect(await saveSelection("a", ids.slice(0, usd + 1))).toBe(false);
    });
    it.each([5, 10, 20])("confirms an active, fully discounted $%i subscription with its original quota", async (usd) => {
      const picks = ids.slice(0, usd);
      const { opened, subscription, metadata } = await setup(usd, picks);
      const free = {
        ...opened, status: "complete", payment_status: "no_payment_required", subscription,
        currency: "usd", amount_subtotal: usd * 100, amount_total: 0, total_details: { amount_discount: usd * 100 },
      };
      for (const patch of [
        { payment_status: "unpaid" }, { status: "open" }, { allow_promotion_codes: false },
        { currency: "eur" }, { amount_subtotal: 0 }, { amount_total: 100 },
        { total_details: null }, { total_details: { amount_discount: 100 } },
        { customer: "other" }, { subscription: { ...subscription, status: "trialing" } },
      ]) {
        sessions.retrieve.mockResolvedValueOnce({ ...free, ...patch });
        expect(await confirmCheckout("a")).toBe(false);
      }
      expect((await membership("a")).limit).toBe(0);
      // A promotion already applied by Stripe may leave the code entry flag unset.
      sessions.retrieve.mockResolvedValueOnce(usd === 10
        ? { ...free, allow_promotion_codes: null, discounts: [{ promotion_code: "promo_test" }] }
        : free);
      expect(await confirmCheckout("a")).toBe(true);
      expect(await membership("a")).toMatchObject({ ids: picks, limit: usd, emailEnabled: true });
      expect(await confirmCheckout("a")).toBe(false);
      const renewal = invoice(metadata, now + 100, end + 30 * 86400);
      Object.assign(renewal.data.object, { amount_paid: 0, amount_due: 0, total: 0 });
      await pokemonWebhook(renewal);
      const renewed = await membership("a");
      expect(renewed).toMatchObject({ ids: picks, limit: usd });
      expect(renewed.sub?.until_at.getTime()).toBe((end + 30 * 86400) * 1000);
    });
    it.each([{ allow_promotion_codes: null }, { payment_method_collection: "always" }])(
      "replaces an outdated hosted checkout once for %o", async (oldSettings) => {
        const picks = [ids[0]];
        const first = await setup(5, picks);
        sessions.retrieve.mockResolvedValueOnce({ ...first.opened, ...oldSettings });
        const next = await setup(5, picks);
        expect(sessions.expire).toHaveBeenCalledWith(first.opened.id);
        expect(next.url).not.toBe(first.url);
        sessions.retrieve.mockResolvedValueOnce(next.opened);
        expect(await checkout(user, 5, picks)).toBe(next.url);
        expect(sessions.create).toHaveBeenCalledTimes(2);
      },
    );
    it("replaces an open Stripe page that advertised the old limit even when price and picks match", async () => {
      const first = await setup(5, ids.slice(0, 2));
      delete first.metadata.setup_limit;
      sessions.retrieve.mockResolvedValueOnce(first.opened);
      const updated = await setup(5, ids.slice(0, 2));
      expect(sessions.expire).toHaveBeenCalledWith(first.opened.id);
      expect(updated.metadata.setup_limit).toBe("5");
      expect(updated.url).not.toBe(first.url);
    });
    it("honors a signed payment from an already-issued $30 checkout without selling it again", async () => {
      const picks = ids.slice(0, 20);
      await expect(checkout(user, 30, picks)).rejects.toThrow("Invalid selection");
      expect(sessions.create).not.toHaveBeenCalled();
      await pg.exec(`insert into pokemon_checkouts(user_id,session_id,url,expires_at,usd)
        values('a','cs_old','https://checkout.example.com/cs_old',to_timestamp(${end}),30)`);
      const metadata = {
        app: pokemonApp, userId: "a", setup_count: "20", setup_expires: String(end),
        ...Object.fromEntries(picks.map((id, i) => ["pick_" + i, id])),
      };
      await syncPokemon(sub(30, { metadata }), now);
      expect(await membership("a")).toMatchObject({ limit: 20, ids: picks });
    });
    it("resumes only an identical ordered list and restores the plan and picks on cancellation", async () => {
      const order = [ids[5], ids[0], "chaos-rising-booster-bundle"];
      const first = await setup(10, order);
      expect(first.params.metadata).toEqual(first.metadata);
      expect(new URL(first.params.success_url!).pathname + new URL(first.params.success_url!).search).toBe(
        "/account/pokemon?paid=1",
      );
      const cancel = new URL(first.params.cancel_url!);
      expect(cancel.pathname).toBe("/pokemon/setup");
      expect(Object.fromEntries(cancel.searchParams)).toEqual({ cancelled: "1", plan: "10", picks: order.join(",") });
      sessions.retrieve.mockResolvedValueOnce(first.opened);
      expect(await checkout(user, 10, order)).toBe(first.url);
      expect(sessions.create).toHaveBeenCalledTimes(1);
      sessions.retrieve.mockResolvedValueOnce(first.opened);
      const second = await setup(10, order.toReversed());
      expect(sessions.expire).toHaveBeenCalledWith(first.opened.id);
      expect(second.url).not.toBe(first.url);
      expect(second.metadata.setup_expires).not.toBe(first.metadata.setup_expires);
      sessions.retrieve.mockResolvedValueOnce(second.opened);
      await setup(20, order.toReversed());
      expect(sessions.expire).toHaveBeenCalledWith(second.opened.id);
      expect(sessions.create).toHaveBeenCalledTimes(3);
    });
    it("replaces checkout when limits or delivery change and applies paid options only once", async () => {
      const picks = [ids[0], ids[1]];
      const first = await setup(5, picks);
      sessions.retrieve.mockResolvedValueOnce(first.opened);
      const caps = { [ids[1]]: 3499 };
      const second = await setup(5, picks, { caps, emailEnabled: false });
      expect(sessions.expire).toHaveBeenCalledWith(first.opened.id);
      sessions.retrieve.mockResolvedValueOnce(second.opened);
      const third = await setup(5, picks, { caps, emailEnabled: true });
      expect(sessions.expire).toHaveBeenCalledWith(second.opened.id);
      expect(third.params.metadata).toEqual(third.metadata);
      const cancelled = setupState(Object.fromEntries(new URL(third.params.cancel_url!).searchParams));
      expect(cancelled).toMatchObject({ ids: picks, step: 3, usd: 5, emailEnabled: true, caps });
      sessions.retrieve.mockResolvedValueOnce(third.opened);
      expect(await checkout(user, 5, picks, { caps, emailEnabled: true })).toBe(third.url);
      expect(sessions.create).toHaveBeenCalledTimes(3);
      expect(await membership("a")).toMatchObject({ ids: [], caps: {}, emailEnabled: false });
      for (const mismatch of [{ setup_email: "0" }, { setup_caps: "100.3499" }, { setup_caps: "3499" }]) {
        const subscription = sub(5, { metadata: { ...third.metadata, ...mismatch } });
        sessions.retrieve.mockResolvedValueOnce({ ...third.opened, status: "complete", payment_status: "paid", subscription });
        expect(await confirmCheckout("a")).toBe(false);
      }
      await syncPokemon(third.subscription, now);
      expect(await membership("a")).toMatchObject({ ids: picks, caps, emailEnabled: true });
      const updated = { [ids[0]]: 1, [ids[1]]: 999999 };
      expect((await request({ action: "save", ids: picks, caps: updated })).status).toBe(200);
      await pg.exec("update pokemon_preferences set email_enabled=false where user_id='a'");
      await syncPokemon(third.subscription, now + 1);
      await pokemonWebhook(invoice(third.metadata, now + 2, end + 86400));
      expect(await membership("a")).toMatchObject({ ids: picks, caps: updated, emailEnabled: false });
      for (const bad of [{ [ids[2]]: 1 }, { [ids[0]]: -1 }, { [ids[0]]: 1000000 }, { [ids[0]]: "100" }]) {
        expect((await request({ action: "save", ids: picks, caps: bad })).status).toBe(400);
      }
      expect((await request({ action: "save", ids: picks })).status).toBe(200);
      expect((await membership("a")).caps).toEqual(updated);
      expect((await request({ action: "save", ids: picks, caps: {} })).status).toBe(200);
      expect((await membership("a")).caps).toEqual({});
    });
    it("keeps active opt-outs when an old Stripe session excluded a retired store", async () => {
      const picks = [ids[0]];
      const { metadata } = await setup(5, picks, { caps: {}, emailEnabled: true, eventsEnabled: true, excludedRetailers: ["target"] });
      await syncPokemon(sub(5, { metadata: { ...metadata, setup_excluded: "target,gamestop" } }), now);
      expect(await membership("a")).toMatchObject({ ids: picks, excludedRetailers: ["target"] });
    });
    it("saves the retailer filter only on payment and respects later account edits on renewal", async () => {
      const picks = ids.slice(0, 2);
      const options = { caps: { [ids[0]]: 3999 }, emailEnabled: true, eventsEnabled: true };
      const first = await setup(5, picks, options);
      sessions.retrieve.mockResolvedValueOnce(first.opened);
      const next = await setup(5, picks, { ...options, excludedRetailers: ["amazon", "target"] });
      expect(sessions.expire).toHaveBeenCalledWith(first.opened.id);
      expect(next.metadata.setup_excluded).toBe("target,amazon");
      expect(next.params.metadata).toEqual(next.metadata);
      expect(next.params.line_items![0].price_data!.product_data!.description).toContain("Selected US retailers");
      const filters = { excludedRetailers: ["target", "amazon"] };
      const cancelled = setupState(Object.fromEntries(new URL(next.params.cancel_url!).searchParams));
      expect(cancelled).toMatchObject({ ids: picks, step: 3, ...options, ...filters });
      sessions.retrieve.mockResolvedValueOnce(next.opened);
      expect(await checkout(user, 5, picks, { ...options, excludedRetailers: ["target", "amazon"] })).toBe(next.url);
      expect(sessions.create).toHaveBeenCalledTimes(2);
      const subscription = sub(5, { metadata: { ...next.metadata, setup_excluded: "target" } });
      sessions.retrieve.mockResolvedValueOnce({ ...next.opened, status: "complete", payment_status: "paid", subscription });
      expect(await confirmCheckout("a")).toBe(false);
      expect((await membership("a")).excludedRetailers).toEqual([]);
      await syncPokemon(next.subscription, now);
      expect(await membership("a")).toMatchObject({ ids: picks, ...options, ...filters });
      expect((await request({ action: "save", ids: picks, excludedRetailers: products[0].stores })).status).toBe(400);
      expect((await request({ action: "save", ids: picks })).status).toBe(200);
      expect(await membership("a")).toMatchObject(filters);
      expect((await request({ action: "save", ids: picks, excludedRetailers: ["walmart"] })).status).toBe(200);
      await syncPokemon(next.subscription, now + 1);
      await pokemonWebhook(invoice(next.metadata, now + 2, end + 86400));
      expect(await membership("a")).toMatchObject({ ...options, excludedRetailers: ["walmart"] });
      expect((await request({ action: "save", ids: picks, excludedRetailers: [] })).status).toBe(200);
      expect(await membership("a")).toMatchObject({ ...options, excludedRetailers: [] });
    });
    it("applies event consent only after matching payment and never restores revoked consent on renewal", async () => {
      const picks = [ids[0]];
      const options = { caps: {}, emailEnabled: true };
      const first = await setup(5, picks, options);
      expect(first.metadata.setup_events).toBe("0");
      sessions.retrieve.mockResolvedValueOnce(first.opened);
      const next = await setup(5, picks, { ...options, eventsEnabled: true });
      expect(sessions.expire).toHaveBeenCalledWith(first.opened.id);
      expect(next.metadata.setup_events).toBe("1");
      const cancelled = setupState(Object.fromEntries(new URL(next.params.cancel_url!).searchParams));
      expect(cancelled).toMatchObject({ emailEnabled: true, eventsEnabled: true });
      const subscription = sub(5, { metadata: { ...next.metadata, setup_events: "0" } });
      sessions.retrieve.mockResolvedValueOnce({ ...next.opened, status: "complete", payment_status: "paid", subscription });
      expect(await confirmCheckout("a")).toBe(false);
      expect((await membership("a")).eventsEnabled).toBe(false);
      await syncPokemon(next.subscription, now);
      expect(await membership("a")).toMatchObject({ eventsEnabled: true, emailEnabled: true });
      await setPokemonEvents("a", false);
      await syncPokemon(next.subscription, now + 1);
      await pokemonWebhook(invoice(next.metadata, now + 2, end + 86400));
      expect(await membership("a")).toMatchObject({ eventsEnabled: false, emailEnabled: true });
    });
    it("accepts checkout sessions with email and caps from before event alerts", async () => {
      const caps = { [ids[0]]: 5999 };
      const { metadata } = await setup(5, [ids[0]], { caps, emailEnabled: true });
      delete metadata.setup_events;
      await syncPokemon(sub(5, { metadata }), now);
      expect(await membership("a")).toMatchObject({ eventsEnabled: false, emailEnabled: true, caps });
    });
    it("accepts pre-options Stripe sessions but rejects partial or invalid alert metadata", async () => {
      const { metadata } = await setup(5, [ids[0]]);
      for (const bad of [
        { setup_events: "yes" }, { setup_email: "yes" }, { setup_caps: "1000000" }, { setup_caps: "0.0" }, { setup_email: undefined },
        { setup_excluded: "unknown" }, { setup_excluded: "amazon,amazon" }, { setup_excluded: products[0].stores.join(",") },
        { setup_excluded: "amazon", setup_events: undefined },
      ]) {
        await expect(syncPokemon(sub(5, { metadata: { ...metadata, ...bad } }), now)).rejects.toThrow("Invalid checkout selection");
      }
      expect((await membership("a")).limit).toBe(0);
      delete metadata.setup_caps;
      delete metadata.setup_email;
      delete metadata.setup_events;
      await syncPokemon(sub(5, { metadata }), now + 1);
      expect(await membership("a")).toMatchObject({ ids: [ids[0]], emailEnabled: true, caps: {} });
    });
    it("ignores the superseded checkout even when a stale event arrives before the valid subscription", async () => {
      const stale = await setup(5, [ids[0]]);
      sessions.retrieve.mockResolvedValueOnce(stale.opened);
      const replacement = await setup(5, [ids[3], ids[2]]);
      const old = sub(5, { id: "sub_superseded", metadata: stale.metadata });
      await syncPokemon(old, now);
      expect(await membership("a")).toMatchObject({ ids: [], limit: 0 });
      expect((await pg.query("select session_id from pokemon_checkouts")).rows).toEqual([{ session_id: replacement.opened.id }]);
      await syncPokemon(replacement.subscription, now + 1);
      expect((await membership("a")).ids).toEqual([ids[3], ids[2]]);
      await saveSelection("a", [ids[10]]);
      await syncPokemon(old, now + 2);
      expect((await membership("a")).ids).toEqual([ids[10]]);
    });
    it("activates all 20 slots in selection order from a signed webhook, even if the browser never returns", async () => {
      const order = ids.slice(-20).reverse();
      const { metadata, subscription } = await setup(20, order);
      expect(Object.keys(metadata).length).toBeLessThanOrEqual(50);
      expect(Object.entries(metadata).every(([k, v]) => k.length <= 40 && v.length <= 500)).toBe(true);
      await pg.exec("insert into pokemon_watches(user_id,product) values ('a','" + ids[0] + "')");
      const event = {
        type: "customer.subscription.created",
        created: now,
        data: { object: subscription },
      } as unknown as Stripe.Event;
      await pokemonWebhook(event);
      expect(await membership("a")).toMatchObject({ limit: 20, ids: order });
      expect(await saveSelection("a", [ids[3]])).toBe(true);
      await pokemonWebhook(event);
      await syncPokemon(sub(20, { metadata, cancel_at_period_end: true }), now + 1);
      await syncPokemon(subscription, now + 2);
      expect((await membership("a")).ids).toEqual([ids[3]]);
      await saveSelection("a", []);
      await syncPokemon(sub(5, { metadata: { ...metadata, paid_usd: "20", paid_until: String(end) } }), now + 3);
      await pokemonWebhook(invoice(metadata, now + 10, end + 86400));
      await syncPokemon(subscription, now - 1);
      expect(await membership("a")).toMatchObject({ limit: 5, ids: [] });
    });
    it("confirms matching metadata via Stripe if the checkout return races the webhook", async () => {
      const order = [ids[7], ids[3]];
      const { opened, subscription, metadata } = await setup(5, order);
      const complete = { ...opened, status: "complete", payment_status: "paid", subscription };
      sessions.retrieve.mockResolvedValueOnce({ ...complete, subscription: sub(5, { metadata: { ...metadata, pick_0: ids[1] } }) });
      expect(await confirmCheckout("a")).toBe(false);
      expect((await membership("a")).limit).toBe(0);
      sessions.retrieve.mockResolvedValueOnce(complete);
      expect(await confirmCheckout("a")).toBe(true);
      expect((await membership("a")).ids).toEqual(order);
      await saveSelection("a", [ids[1]]);
      await syncPokemon(subscription, now + 2);
      expect(await confirmCheckout("a")).toBe(false);
      expect((await membership("a")).ids).toEqual([ids[1]]);
    });
    it("commits the first paid invoice with its watches and ignores same-second incomplete events", async () => {
      const order = [ids[4], ids[2]];
      const { metadata } = await setup(5, order);
      const incomplete = sub(5, { metadata, status: "incomplete" });
      await syncPokemon(incomplete, now);
      expect(await membership("a")).toMatchObject({ ids: [], limit: 0 });
      await pokemonWebhook(invoice(metadata, now + 1));
      await syncPokemon(incomplete, now + 1);
      expect(await membership("a")).toMatchObject({ ids: order, limit: 5 });
      await saveSelection("a", []);
      await pokemonWebhook(invoice(metadata, now + 1));
      expect((await membership("a")).ids).toEqual([]);
    });
    it("rolls back the whole activation if one saved product fails, allowing a clean retry", async () => {
      const order = [ids[0], ids[2]];
      const { subscription } = await setup(5, order);
      await pg.exec("alter table pokemon_watches add constraint simulate_failure check (product <> '" + ids[2] + "')");
      try {
        await expect(syncPokemon(subscription, now)).rejects.toThrow();
        expect(await membership("a")).toMatchObject({ ids: [], limit: 0 });
        expect((await pg.query("select * from pokemon_checkouts")).rows).toHaveLength(1);
      } finally {
        await pg.exec("alter table pokemon_watches drop constraint simulate_failure");
      }
      await syncPokemon(subscription, now);
      expect(await membership("a")).toMatchObject({ ids: order, limit: 5 });
    });
  });
  it("does not grant alerts through a URL, a pending session or an unpaid order", async () => {
    expect(await confirmCheckout("a")).toBe(false);
    await checkout(user, 5, ids[0]);
    expect(await confirmCheckout("b")).toBe(false);
    expect(await confirmCheckout("a")).toBe(false);
    const paid = { ...session(), status: "complete", payment_status: "paid", subscription: sub() };
    for (const change of [
      { payment_status: "unpaid" },
      { client_reference_id: "b" },
      { customer: "cus_iphone" },
      { subscription: sub(10) },
      { subscription: sub(5, { metadata: { app: "restockwire", userId: "a" } }) },
    ]) {
      sessions.retrieve.mockResolvedValueOnce({ ...paid, ...change });
      expect(await confirmCheckout("a")).toBe(false);
    }
    expect((await membership("a")).limit).toBe(0);
    sessions.retrieve.mockResolvedValueOnce(paid);
    expect((await (await request({ action: "confirm" })).json()).active).toBe(true);
    expect((await membership("a")).limit).toBe(5);
    expect(await checkout(user, 10)).toBeNull();
    expect((await pg.query("select stripe_customer_id from users where id='a'")).rows).toEqual([
      { stripe_customer_id: "cus_iphone" },
    ]);
  });
  it("reuses only the same product and plan, retaining product intent when returning from Stripe", async () => {
    const url = await checkout(user, 5, ids[0]);
    expect(await checkout(user, 5, ids[0])).toBe(url);
    expect(sessions.create).toHaveBeenCalledTimes(1);
    await checkout(user, 5, ids[1]);
    expect(sessions.expire).toHaveBeenCalledWith("cs_pk");
    expect(sessions.create).toHaveBeenCalledTimes(2);
    const data = sessions.create.mock.calls[1][0];
    expect(data).not.toHaveProperty("customer");
    expect(data.subscription_data.metadata).toEqual({ app: pokemonApp, userId: "a", setup_limit: "5", setup_default_email: "1" });
    expect(new URL(data.success_url).searchParams.get("add")).toBe(ids[1]);
    expect(new URL(data.cancel_url).searchParams.get("plan")).toBe("5");
    expect(new URL(data.cancel_url).searchParams.get("add")).toBe(ids[1]);
    sessions.retrieve.mockResolvedValueOnce({ ...session(ids[1]), status: "complete" });
    expect(await checkout(user, 5, ids[1])).toContain("?paid=1&add=" + ids[1]);
    expect(sessions.create).toHaveBeenCalledTimes(2);
  });
  it("enforces quota and preserves the previous save when invalid input is submitted", async () => {
    expect(await saveSelection("a", ids.slice(0, 1))).toBe(false);
    await syncPokemon(sub(), now);
    expect((await request({ action: "save", ids: ids.slice(0, 5) })).status).toBe(200);
    for (const bad of [[ids[0], ids[0]], ids.slice(0, 6), ["nonexistent"]]) {
      expect((await request({ action: "save", ids: bad })).status).toBe(403);
      expect((await membership("a")).ids).toEqual(ids.slice(0, 5));
    }
    expect((await membership("b")).ids).toEqual([]);
    expect(await saveSelection("a", [])).toBe(true);
    expect(await membership("a")).toMatchObject({ ids: [], limit: 5 });
  });
  it("ends renewal, resumes it and blocks any late event from resurrecting a canceled plan", async () => {
    await syncPokemon(sub(), now);
    const ending = sub(5, { cancel_at_period_end: true });
    subscriptions.update.mockResolvedValueOnce(ending);
    expect((await request({ action: "cancel" })).status).toBe(200);
    expect((await membership("a")).sub?.canceling).toBe(true);
    expect(await saveSelection("a", [ids[0]])).toBe(true);
    subscriptions.retrieve.mockResolvedValueOnce(ending);
    subscriptions.update.mockResolvedValueOnce(sub());
    expect((await request({ action: "resume" })).status).toBe(200);
    expect((await membership("a")).sub?.canceling).toBe(false);
    await syncPokemon(sub(5, { status: "canceled" }), now + 60);
    await syncPokemon(sub(), now + 61);
    expect((await membership("a")).limit).toBe(0);
    expect(await saveSelection("a", [ids[0]])).toBe(false);
  });
  it("keeps all 20 slots and requests no credits when a scheduled downgrade is followed by cancellation", async () => {
    await syncPokemon(sub(20), now);
    const metadata = { app: pokemonApp, userId: "a", paid_usd: "20", paid_until: String(end) };
    subscriptions.retrieve.mockResolvedValueOnce(sub(20));
    subscriptions.update.mockResolvedValueOnce(sub(5, { metadata }));
    expect((await request({ action: "change", usd: 5, from: { usd: 20, next: null, until: end * 1000 } })).status).toBe(200);
    expect(await membership("a")).toMatchObject({ limit: 20, sub: { usd: 20, next_usd: 5 } });
    subscriptions.update.mockResolvedValueOnce(sub(5, { metadata, cancel_at_period_end: true }));
    expect((await request({ action: "cancel" })).status).toBe(200);
    expect(subscriptions.update.mock.calls.map((c) => c[1].proration_behavior)).toEqual(["none", "none"]);
    expect(subscriptions.update.mock.calls[1][1]).toEqual({ cancel_at_period_end: true, proration_behavior: "none" });
    expect(await membership("a")).toMatchObject({ limit: 20, sub: { usd: 20, canceling: true } });
    expect(await saveSelection("a", ids.slice(0, 20))).toBe(true);
    await syncPokemon(sub(5, { metadata, status: "canceled" }), end);
    expect((await membership("a")).limit).toBe(0);
  });
  it("applies the first saved products at renewal and protects a pending downgrade from a failed upgrade", async () => {
    await syncPokemon(sub(10), now);
    const saved = [ids[3], ids[0], ids[1], ids[4], ids[5], ids[6]];
    await saveSelection("a", saved);
    const lower = sub(5, { metadata: { app: pokemonApp, userId: "a", paid_usd: "10", paid_until: String(end) } });
    subscriptions.retrieve.mockResolvedValueOnce(sub(10));
    subscriptions.update.mockResolvedValueOnce(lower);
    expect((await request({ action: "change", usd: 5, from: { usd: 10, next: null, until: end * 1000 } })).status).toBe(200);
    expect(subscriptions.update.mock.calls[0][1].proration_behavior).toBe("none");
    const active = await membership("a");
    expect(active).toMatchObject({ limit: 10, sub: { next_usd: 5 } });
    subscriptions.retrieve.mockResolvedValueOnce(lower);
    await expect(updatePlan("a", active.sub!, "change", 20)).rejects.toThrow("Scheduled downgrade");
    expect(subscriptions.update).toHaveBeenCalledTimes(1);
    await pokemonWebhook({
      type: "invoice.paid",
      created: now + 60,
      data: {
        object: {
          parent: { subscription_details: { subscription: "sub_pk" } },
          lines: {
            data: [
              { period: { end: end + 86400 }, parent: { subscription_item_details: { subscription: "sub_pk", proration: false } } },
            ],
          },
        },
      },
    } as unknown as Stripe.Event);
    expect(await membership("a")).toMatchObject({ limit: 5, sub: { next_usd: null, usd: 5 } });
    const alerts = await pdb!.execute(covered);
    expect(alerts.rows.map((r: Record<string, unknown>) => r.product)).toEqual(saved.slice(0, 5));
  });
  it("preserves legacy $30 coverage and allows switching to the $20 plan next month", async () => {
    await syncPokemon(sub(30), now);
    const chosen = ids.slice(-20);
    expect(await saveSelection("a", chosen)).toBe(true);
    expect(await saveSelection("a", [...chosen, ids[0]])).toBe(false);
    expect((await membership("a")).ids).toEqual(chosen);
    const watched = await pdb!.execute(covered);
    expect(watched.rows.map((r: Record<string, unknown>) => r.product)).toEqual(chosen);
    subscriptions.retrieve.mockResolvedValueOnce(sub(30));
    subscriptions.update.mockResolvedValueOnce(sub(20, { metadata: { app: pokemonApp, userId: "a", paid_usd: "30", paid_until: String(end) } }));
    expect((await request({ action: "change", usd: 20, from: { usd: 30, next: null, until: end * 1000 } })).status).toBe(200);
    expect(await membership("a")).toMatchObject({ limit: 20, sub: { usd: 30, next_usd: 20 }, ids: chosen });
  });
  it("will not turn an old no-charge selection into a paid upgrade in a stale tab", async () => {
    await syncPokemon(sub(), now);
    for (const from of [
      { usd: 20, next: null, until: end * 1000 },
      { usd: 5, next: null, until: (end - 86400) * 1000 },
    ]) {
      const response = await request({ action: "change", usd: 10, from });
      expect(response.status).toBe(409);
    }
    expect(subscriptions.update).not.toHaveBeenCalled();
    expect((await membership("a")).limit).toBe(5);
  });
  it("upgrades with immediate proration, ignoring an unsuccessful prorated invoice", async () => {
    await syncPokemon(sub(), now);
    subscriptions.retrieve.mockResolvedValueOnce(sub());
    subscriptions.update.mockResolvedValueOnce(sub(10));
    await updatePlan("a", (await membership("a")).sub!, "change", 10);
    expect(subscriptions.update.mock.calls[0][1]).toMatchObject({
      payment_behavior: "error_if_incomplete",
      proration_behavior: "always_invoice",
    });
    expect((await membership("a")).limit).toBe(10);
    await pokemonWebhook({
      type: "invoice.payment_failed",
      created: now + 60,
      data: {
        object: {
          parent: { subscription_details: { subscription: "sub_pk" } },
          lines: {
            data: [{ period: { end }, parent: { subscription_item_details: { subscription: "sub_pk", proration: true } } }],
          },
        },
      },
    } as unknown as Stripe.Event);
    expect((await membership("a")).limit).toBe(10);
  });
});
