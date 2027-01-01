import { publicNow } from "@/lib/pokemon/publicCycle";
import { beforeEach, expect, describe, it, vi } from "vitest";
import { GET } from "@/app/api/pokemon/live/route";
import { listings, products } from "@/lib/pokemon/catalog";
import { boardRows, type PublicBoard } from "@/lib/pokemon/liveBoard";
import type { Stock } from "@/lib/pokemon/signals";

const mocks = vi.hoisted(() => ({ inventory: vi.fn(), events: vi.fn() }));
vi.mock("@/lib/pokemon/publicRead", () => ({
  inventory: mocks.inventory, liveEvents: mocks.events, publication: async () => null,
}));

const shop = listings.find((r) => r.store === "target")!;
const second = listings.find((r) => r.product.id === shop.product.id && r.store !== "target")!;
const costco = listings.find((r) => r.store === "costco")!;
const row = (key: string, values: Partial<Stock> = {}): Stock => ({
  listing: key, state: "available", candidate: "available", price: 4999,
  checked_at: new Date(publicNow() - 2000), last_restock: null, streak: 2, ...values,
});
async function read(): Promise<PublicBoard> {
  const response = await GET();
  expect(response.ok).toBe(true);
  expect(response.headers.get("Vercel-CDN-Cache-Control")).toBe("no-store");
  return response.json();
}
beforeEach(() => {
  mocks.inventory.mockResolvedValue(new Map());
  mocks.events.mockResolvedValue([]);
});
describe("inline Pokémon Live", () => {
  it("shows every current product once and projects only public fields, even with inactive SKUs", async () => {
    mocks.inventory.mockResolvedValue(new Map<string, Stock & { endpoint?: string }>([
      [shop.key, { ...row(shop.key), endpoint: "private" }],
      [second.key, row(second.key, { price: 3800 })],
      ["retired", row("retired")],
    ]));
    const data = await read();
    expect(data.now).toBeLessThanOrEqual(Date.now() - 300_000);
    expect(data.rows.map((r) => r.key)).toEqual(listings.map((l) => l.key));
    for (const item of data.rows) expect(Object.keys(item).sort()).toEqual(["at", "key", "price", "state"]);
    const rows = boardRows(data, "", data.now);
    expect(rows.length).toEqual(products.length);
    expect(rows[0].product.id).toBe(shop.product.id);
    expect(rows[0].best.price).toBe(3800);
    const target = boardRows(data, "target", data.now);
    expect(target[0].best.price).toBe(4999);
    expect(target.every((r) => r.offers.every((o) => o.store === "target"))).toBe(true);
    expect(boardRows(data, "costco", data.now)).toHaveLength(products.filter((p) => p.stores.includes("costco")).length);
    expect(boardRows(data, "", data.now + 91000).some((r) => r.available.length)).toBe(false);
  });
  it("filters stale, single-read, third-party and unpriced offers, with the Costco price exception", async () => {
    const cases: Partial<Stock>[] = [
      { checked_at: new Date(publicNow() - 100000) }, { streak: 1 }, { price: null }, { candidate: "unavailable" },
      { state: "marketplace", candidate: "marketplace" },
    ];
    for (const change of cases) {
      mocks.inventory.mockResolvedValue(new Map([[shop.key, row(shop.key, change)], [costco.key, row(costco.key)]]));
      const data = await read();
      expect(data.rows.find((r) => r.key === shop.key)).toMatchObject({ price: null });
      expect(boardRows(data, "", data.now).flatMap((r) => r.available.map((o) => o.key))).toEqual([costco.key]);
      expect(data.rows.find((r) => r.key === costco.key)?.price).toBeNull();
    }
  });
  it("suppresses purchases during restricted events, and never claims stock on data failure", async () => {
    mocks.inventory.mockResolvedValue(new Map([[shop.key, row(shop.key)]]));
    mocks.events.mockResolvedValue([{ listing: shop.key }]);
    expect((await read()).rows.find((r) => r.key === shop.key)).toMatchObject({ price: null, state: "unknown" });
    mocks.events.mockRejectedValueOnce(new Error("private monitor message: HTTP 429"));
    const unavailable = await GET();
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get("cache-control")).toBe("no-store");
    expect(await unavailable.json()).toEqual({ error: "Try again" });
    expect(boardRows(null, "", publicNow()).every((r) => r.state === "unknown")).toBe(true);
  });
});
