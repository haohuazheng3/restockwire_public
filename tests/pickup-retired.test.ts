/** Exercise an old saved rule against the same SQL migration and handlers as production. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { STORES, catalogFor } from "@/lib/apple/catalog";
import { buildPhoneCatalog } from "@/components/alerts/catalog";
import { isPickupPart } from "@/lib/apple/pickupParts";
import { ALL_CODES } from "@/lib/apple/countries";

interface Lite {
  exec(sql: string): Promise<unknown>;
  query<T>(sql: string): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}
const PGLITE = "@electric-sql/pglite";
const lite = await import(/* @vite-ignore */ PGLITE).then((m: { PGlite: new () => Lite }) => new m.PGlite(), () => null);
const pg = lite as Lite;
const database = lite ? (await import("drizzle-orm/pglite")).drizzle(lite as never) : null;
vi.mock("@/lib/db", async () => ({ db: () => database, schema: await import("@/lib/db/schema") }));
vi.mock("@/lib/auth", () => ({ ensureUser: async () => ({ id: "member" }) }));
vi.mock("@/lib/billing", () => ({ userPlan: async () => ({ plan: { key: "pro", limit: 20 } }) }));
vi.mock("@/lib/i18n/server", () => ({ cookieLang: async () => "en" }));
vi.mock("@/lib/devices", () => ({ deviceSummary: async () => ({ active: 1 }) }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => true, clientIp: () => "" }));
const { GET, PATCH, POST, PUT } = await import("@/app/api/watches/route");
const req = (method: string, data: unknown) => new Request("http://localhost/api/watches", { method, body: JSON.stringify(data) });
const retired = ["18-pro", "18-pro-max"] as const;

it("only sends Duo configurations to the member editor in every country", () => {
  for (const cc of ALL_CODES) {
    const { configs } = buildPhoneCatalog(cc);
    expect(Object.keys(configs)).toEqual(["duo"]);
    expect(configs.duo).toHaveLength(catalogFor("duo", cc).length);
    expect(configs.duo.every((c) => isPickupPart(c.partNumber))).toBe(true);
    for (const model of retired) expect(catalogFor(model, cc).some((c) => isPickupPart(c.partNumber))).toBe(false);
  }
});

it("blocks retired phones in both single and bulk requests including mixed selections", async () => {
  const storeNumber = STORES[0].storeNumber;
  const duo = { model: "duo", storage: "512GB", color: "Night Sky" };
  for (const model of retired) {
    const { storage, color } = catalogFor(model)[0];
    const phone = { model, storage, color };
    expect((await POST(req("POST", { ...phone, storeNumber }))).status).toBe(400);
    expect((await POST(req("POST", { items: [duo, phone], storeNumber }))).status).toBe(400);
    expect((await PUT(req("PUT", { phones: [duo, phone], stores: [storeNumber] }))).status).toBe(400);
  }
});

describe.skipIf(!lite)("retiring unsold pickup models on an existing database", () => {
  beforeAll(async () => {
    const dir = new URL("../drizzle/", import.meta.url);
    const migration = "0043_retire_unused_pickup_models.sql";
    const sql = (file: string) => readFileSync(new URL(file, dir), "utf8").replaceAll("--> statement-breakpoint", "");
    for (const file of readdirSync(dir).filter((x) => x.endsWith(".sql") && x < migration).sort()) await pg.exec(sql(file));
    await pg.exec(`
      insert into skus (part_number,sku,model,model_name,storage,color) values
        ('p1','p1','18-pro','retired','512GB','Silver'),
        ('p2','p2','18-pro-max','retired','512GB','Silver'),
        ('p3','p3','duo','iPhone Duo','512GB','Night Sky'),
        ('p4','p4','mac-studio','existing','512GB','Silver');
      insert into users (id,email) values ('member','member@example.com'),('draft','draft@example.com');
      insert into subscriptions (id,user_id,plan,alert_limit,status) values ('s1','member','pro',20,'active');
      insert into watches (id,user_id,model,storages,colors,store_numbers,active,paused) values
        ('a','member','duo','["512GB"]','["Night Sky"]','["R041"]',true,false),
        ('b','member','18-pro','["512GB"]','["Night Sky"]','["R041"]',true,false),
        ('c','draft','18-pro-max','["512GB"]','["Night Sky"]','["R041"]',true,false),
        ('d','draft','duo','["512GB"]','["Night Sky"]','["R041"]',true,false);
    `);
    for (const file of [migration, "0044_retire_pickup_skus.sql"]) {
      for (let i = 0; i < 2; i++) await pg.exec("begin; " + sql(file) + " commit;");
    }
  }, 30000);
  afterAll(async () => { await pg.close(); });
  it("keeps historical part references without marking them for use", async () => {
    const all = await pg.query("select part_number,active from skus where part_number in ('p1','p2','p3','p4') order by part_number");
    expect((await pg.query("select part_number from skus where not active and model not in ('18-pro','18-pro-max')")).rows).toEqual([]);
    expect(all.rows).toEqual([
      { part_number: "p1", active: false }, { part_number: "p2", active: false },
      { part_number: "p3", active: true }, { part_number: "p4", active: true },
    ]);
  });
  it("archives only abandoned drafts, preserving the unrelated Pro billing tier and Duo", async () => {
    const result = await pg.query("select id, active, deactivated_reason as reason from watches order by id");
    expect(result.rows).toEqual([
      { id: "a", active: true, reason: null }, { id: "b", active: true, reason: null },
      { id: "c", active: false, reason: "model_retired" }, { id: "d", active: true, reason: null },
    ]);
    const data = await (await GET()).json();
    expect(data.plan).toMatchObject({ key: "pro", used: 1 });
    expect(data.watches).toMatchObject([{ id: "a", model: "duo", covered: true }]);
  });
  it("denies a member's stale model id while allowing edits to Duo", async () => {
    expect((await PATCH(req("PATCH", { id: "b", active: true }))).status).toBe(404);
    expect((await PATCH(req("PATCH", { id: "a", paused: true }))).status).toBe(200);
    expect((await PATCH(req("PATCH", { id: "a", paused: false }))).status).toBe(200);
  });
});
