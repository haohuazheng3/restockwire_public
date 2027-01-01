import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { listings, type Listing } from "@/lib/pokemon/catalog";
import type { State } from "@/lib/pokemon/signals";

interface Lite {
  exec(query: string): Promise<unknown>;
  query(query: string): Promise<{ rows: unknown[] }>;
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
const { recordBatch, recordCostcoOnline, interruptBatch } = await import("@/lib/pokemon/store");
const { pack, snapshotKey, publicSnapshot } = await import("@/lib/pokemon/publicSnapshot");
const { offerTimeline } = await import("@/lib/pokemon/publicRead");
const { GET: changes } = await import("@/app/api/pokemon/changes/route");
const amazon = listings.find(l => l.store === "amazon")!;
const target = listings.find(l => l.store === "target")!;
const costco = listings.find(l => l.store === "costco")!;
const start = Date.now() - 1000000;
const at = (seconds: number) => new Date(start + seconds * 1000);
const write = (listing: Listing, seconds: number, state: State, price = 4999, fast = false, paid = true) =>
  recordBatch([{ listing, reading: { state, price: state === "available" ? price : null } }],
    at(seconds), at(seconds).getTime(), new Set(paid ? [listing.key] : []), fast);
const rows = async (query: string) => (await pg.query(query)).rows;
const seconds = (column: string) => `extract(epoch from (${column}-'${at(0).toISOString()}'::timestamptz))::int`;
const returns = () => rows(`select ${seconds("confirmed_at")} as confirmed, price_cents, outcome,
    ${seconds("last_positive")} as positive, ${seconds("first_negative")} as negative
    from pokemon_online_returns where listing<>'target-888' order by confirmed_at`);
const offers = () => rows(`select ${seconds("checked_at")} as checked, state, price_cents
    from pokemon_offer_changes where listing<>'target-888' order by checked_at`);

describe.skipIf(!lite)("confirmed Pokémon history migration on local PostgreSQL", () => {
  beforeAll(async () => {
    await pg.exec("create table poller_state(key text primary key,value jsonb,updated_at timestamptz); create table users(id text primary key,email text not null)");
    const migrate = (name: string) => pg.exec("begin;" + readFileSync("drizzle/" + name, "utf8") + "commit;");
    for (const file of readdirSync("drizzle").filter(name => /^00(3\d|4[012])_pokemon.*\.sql$/.test(name)).sort())
      await migrate(file);
    await pg.exec(`
      insert into pokemon_online_returns(listing,confirmed_at,outcome) values ('target-888',now(),'prior');
      insert into pokemon_offer_changes values ('target-888',now(),'available',2399);`);
    await migrate("0046_pokemon_confirmed_history.sql");
  }, 30000);
  it("returns only the sealed snapshot and never the latest check via store clocks, history cursors or a newer slot", async () => {
    const stamp = Date.now() - 310000;
    const iso = (time: number) => new Date(time).toISOString();
    const key = target.key;
    const fixture = (at: number, price: number) => pack({
      revisions: { at, until: at + 30000, listings: { [key]: [String(price), at] }, stores: { "454": ["1", at] } },
      stock: new Map([[key, { listing: key, price, checked_at: new Date(at), last_restock: null,
        state: "available", candidate: "available", streak: 2 }]]),
      history: { events: [], local: [], since: at-100000, asOf: at },
      timeline: new Map(), local: new Map(), past: [], notices: [],
      market: { checks: new Map(), items: new Map() },
    });
    await pg.exec(`
      insert into poller_state(key,value,updated_at) values
        ('${snapshotKey(stamp)}','{"payload":"${fixture(stamp, 4999)}"}','${iso(stamp)}'),
        ('${snapshotKey(stamp+60000)}','{"payload":"${fixture(stamp+60000, 9999)}"}',now()),
        ('pokemon:public:v1','{"payload":"${fixture(stamp+2000, 7999)}"}','${iso(stamp+2000)}');
      insert into pokemon_listing_history(listing,track,route,state,merchant,cents,first_at,last_at) values
        ('${key}','listing','shipping','listed','direct',4999,'${iso(stamp-5000)}',now()),
        ('${key}','listing','shipping','listed','direct',9999,now(),now());`);
    const data = await publicSnapshot();
    expect(data?.stock.get(key)?.price).toBe(4999);
    const feed = await (await changes(new Request("https://restockwire.com/api/pokemon/changes?stores=1"))).json();
    expect(feed.stores["454"]).toEqual(["1", stamp]);
    expect(feed.listings[key]).toEqual(["4999", stamp]);
    const older = await offerTimeline([target], stamp - 1000);
    expect(older?.rows).toMatchObject([{ first: stamp - 5000, last: stamp - 5000, cents: 4999 }]);
    expect((await offerTimeline([target], Date.now()))?.rows).toEqual([]);
  });
  afterAll(async () => { await lite?.close(); });
  beforeEach(async () => {
    await pg.exec(`
      truncate pokemon_stock;
      delete from pokemon_online_returns where listing<>'target-888';
      delete from pokemon_offer_changes where listing<>'target-888';`);
  });

  it("preserves existing records and ignores unrelated keys and sample-only updates", async () => {
    await pg.exec(`
      insert into pokemon_stock(listing,checked_at,state,candidate,streak,price) values
        ('ps5-123',now(),'available','available',2,9999),
        ('target-555',now(),'unknown','unknown',0,null);
      update pokemon_stock set public_sample=jsonb_build_object('listing',listing,'checked_at',now(),
        'state','available','candidate','available','streak',2,'price',2000);`);
    expect(await rows("select listing,outcome from pokemon_online_returns"))
      .toEqual([{ listing: "target-888", outcome: "prior" }]);
    expect(await rows("select listing,price_cents from pokemon_offer_changes"))
      .toEqual([{ listing: "target-888", price_cents: 2399 }]);
  });

  it("archives a five-second Amazon confirmation once and bounds a minute-cadence sellout", async () => {
    await write(amazon, 0, "no_offer");
    await write(amazon, 60, "no_offer");
    await write(amazon, 120, "available");
    expect(await returns()).toEqual([]);
    await write(amazon, 125, "available", 4999, true);
    expect(await rows("select public_sample->>'streak' as streak from pokemon_stock")).toEqual([{ streak: "1" }]);
    expect(await returns()).toMatchObject([{ confirmed: 125, price_cents: 4999, outcome: "watching" }]);
    await write(amazon, 180, "available");
    await write(amazon, 240, "unavailable");
    expect(await returns()).toMatchObject([{ outcome: "watching" }]);
    await write(amazon, 300, "unavailable");
    expect(await returns()).toEqual([{ confirmed: 125, price_cents: 4999, positive: 180, negative: 240, outcome: "out" }]);
    expect(await offers()).toEqual([
      { checked: 60, state: "no_offer", price_cents: null },
      { checked: 125, state: "available", price_cents: 4999 },
      { checked: 300, state: "unavailable", price_cents: null },
    ]);
  });

  it.each([90, 120])("keeps normal Amazon checks together but breaks a %is gap", async gap => {
    for (const sec of [0, 60, 120, 180])
      await write(amazon, sec, sec < 120 ? "unavailable" : "available", 4999, false, false);
    expect(await returns()).toMatchObject([{ confirmed: 180, outcome: "watching" }]);
    await write(amazon, 180 + gap, "unavailable");
    await write(amazon, 240 + gap, "unavailable");
    expect(await returns()).toMatchObject([{ confirmed: 180, outcome: "interrupted", negative: null }]);
  });

  it("does not join separate two-minute Amazon discovery readings or infer a first restock", async () => {
    await write(amazon, 0, "unavailable");
    await write(amazon, 60, "unavailable");
    await write(amazon, 120, "available");
    await write(amazon, 240, "available");
    expect(await offers()).toMatchObject([{ state: "unavailable" }]);
    await write(amazon, 245, "available", 4999, true);
    expect(await offers()).toMatchObject([{ state: "unavailable" }, { state: "available", checked: 245 }]);
    expect(await returns()).toEqual([]);
  });

  it("records paid Target changes without duplicates, and interrupts even when a failure leaves checked_at unchanged", async () => {
    for (const sec of [0, 3, 6, 9]) await write(target, sec, sec < 6 ? "unavailable" : "available");
    await write(target, 12, "available", 2999);
    await write(target, 15, "available", 3999);
    await write(target, 18, "available", 3999);
    await write(target, 21, "available", 3999);
    expect(await offers()).toEqual([
      { checked: 3, state: "unavailable", price_cents: null },
      { checked: 9, state: "available", price_cents: 4999 },
      { checked: 18, state: "available", price_cents: 3999 },
    ]);
    await interruptBatch([target], at(22).getTime());
    expect(await returns()).toMatchObject([{ confirmed: 9, outcome: "interrupted" }]);
  });

  it.each(["marketplace", "no_offer", "unverified", "invitation"] as const)("does not call %s a sellout", async state => {
    for (const sec of [0, 60, 120, 180]) await write(amazon, sec, sec < 120 ? "unavailable" : "available");
    await write(amazon, 240, state);
    await write(amazon, 300, state);
    expect(await returns()).toMatchObject([{ outcome: "interrupted", negative: null }]);
  });

  it("keeps the non-Amazon 45s limit and requires two matching negatives", async () => {
    for (const sec of [0, 30, 60, 90, 136, 166, 196, 226, 256, 286])
      await write(target, sec, [60, 90, 196, 226, 286].includes(sec) ? "available" : "unavailable", 4999, false, false);
    expect(await returns()).toMatchObject([
      { confirmed: 90, outcome: "interrupted", negative: null },
      { confirmed: 226, outcome: "interrupted", negative: 256 },
    ]);
  });

  it("uses Costco's existing confirmation and never invents a price or requires a setup sample", async () => {
    await recordCostcoOnline(costco, false, false, at(0));
    await recordCostcoOnline(costco, true, true, at(15));
    await recordCostcoOnline(costco, true, false, at(30));
    await recordCostcoOnline(costco, false, false, at(45));
    expect(await returns()).toEqual([{ confirmed: 15, price_cents: null, outcome: "out", positive: 30, negative: 45 }]);
    expect(await offers()).toEqual([
      { checked: 0, state: "unavailable", price_cents: null },
      { checked: 15, state: "available", price_cents: null },
      { checked: 45, state: "unavailable", price_cents: null },
    ]);
  });
});
