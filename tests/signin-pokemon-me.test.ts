import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { afterSignInPath } from "@/lib/signInRoute";
import type { Me } from "@/lib/me";

// As in pokemon-membership.test.ts, run SQL against the optional in-memory test database only.
const PGLITE = "@electric-sql/pglite";
const pg = await import(/* @vite-ignore */ PGLITE).then((m) => new m.PGlite(), () => null);
const database = pg ? (await import("drizzle-orm/pglite")).drizzle(pg) : null;
let userId: string | null;
let duo: boolean;
vi.mock("@/lib/db", async () => ({ db: () => database, schema: await import("@/lib/db/schema") }));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId }) }));
vi.mock("@/lib/i18n/server", () => ({ cookieLang: async () => "ja" }));
vi.mock("@/lib/devices", () => ({ deviceSummary: async () => ({ active: 1, label: "iPhone" }) }));
vi.mock("@/lib/billing", () => ({
  userPlan: async () => ({ plan: duo ? { key: "plus", limit: 10 } : { key: "free", limit: 0 } }),
}));
const { GET } = await import("@/app/api/me/route");

describe.skipIf(!pg)("generic sign-in by membership, through /api/me", () => {
  beforeAll(async () => {
    await pg.exec(`create table users(id text primary key, locale text);
      create table subscriptions(user_id text);
      create table watches(user_id text, active boolean, model text);
      insert into users values ('a','ja-jp'),('b','en');`);
    await pg.exec(readFileSync(new URL("../drizzle/0030_pokemon.sql", import.meta.url), "utf8"));
    await pg.exec(readFileSync(new URL("../drizzle/0031_pokemon_public_sample.sql", import.meta.url), "utf8"));
    await pg.exec(readFileSync(new URL("../drizzle/0032_pokemon_alert_options.sql", import.meta.url), "utf8"));
    await pg.exec(readFileSync(new URL("../drizzle/0033_pokemon_retail_events.sql", import.meta.url), "utf8"));
  }, 15000);
  afterAll(async () => { await pg.close(); });
  beforeEach(async () => {
    userId = "a";
    duo = false;
    await pg.exec(`truncate pokemon_subscriptions, subscriptions, watches;
      insert into pokemon_subscriptions(id, user_id, customer, usd, status, until_at, canceling)
      values ('sub', 'a', 'pokemon_customer', 10, 'active', now() + interval '1 day', true);`);
  });

  async function profile() {
    const response = await GET();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const me: Me = await response.json();
    const to = afterSignInPath({ home: "/ja-jp", paid: Boolean(me.everPaid || (me.plan && me.plan.key !== "free")), pokemonOnly: me.pokemonOnly });
    return { me, to };
  }
  it("leaves Apple data untouched while a non-renewing Pokémon plan is still active", async () => {
    const { me, to } = await profile();
    expect(me).toMatchObject({
      pokemonOnly: true, everPaid: false, locale: "ja-jp", plan: { key: "free", limit: 0, used: 0 },
      devices: { active: 1, label: "iPhone" },
    });
    expect(to).toBe("/account/pokemon");
    await pg.exec("insert into subscriptions values ('a')");
    expect(await profile()).toMatchObject({ me: { everPaid: true, pokemonOnly: true }, to: "/account/pokemon" });
  });
  it("keeps active Duo members on their existing dashboard when both memberships are active", async () => {
    duo = true;
    await pg.exec("insert into subscriptions values ('a'); insert into watches values ('a',true,'duo'),('a',false,'duo'),('a',true,'18-pro-max')");
    expect(await profile()).toMatchObject({
      me: { pokemonOnly: false, everPaid: true, plan: { key: "plus", limit: 10, used: 1 } }, to: "/account",
    });
  });
  it("ignores other users, inactive and expired Pokémon subscriptions", async () => {
    userId = "b";
    expect((await profile()).to).toBe("/account/pokemon");
    userId = "a";
    await pg.exec("update pokemon_subscriptions set status='past_due'");
    expect((await profile()).to).toBe("/account/pokemon");
    await pg.exec("update pokemon_subscriptions set status='active', until_at=now() - interval '1 day'");
    expect((await profile()).to).toBe("/account/pokemon");
    userId = null;
    expect((await profile()).me).toEqual({ signedIn: false });
  });
  it("preserves existing sign-in when the optional Pokémon lookup fails", async () => {
    await pg.exec("alter table pokemon_subscriptions rename to offline_subscriptions");
    try {
      expect((await profile()).to).toBe("/account/pokemon");
      duo = true;
      expect((await profile()).to).toBe("/account");
    } finally {
      await pg.exec("alter table offline_subscriptions rename to pokemon_subscriptions");
    }
  });
});
