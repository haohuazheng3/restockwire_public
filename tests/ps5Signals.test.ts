import { describe, it, expect } from "vitest";
import { item, offers, models, sellers, label, targetKey } from "../src/lib/ps5/catalog";
import {
  type ProductRow,
  provider,
  reading,
  gameStop,
  warehouse,
  playstation,
  priceCeiling,
} from "../src/lib/ps5/signals";
import { decodeRows } from "../poller/ps5Source";
import { confirmedReadings, interested, updateClock } from "../poller/ps5";
import { defaults, matches, matchesPlan, standardOnly } from "../src/lib/ps5/rules";
import { selectionError } from "../src/lib/ps5/selection";
import { changedFor } from "../src/lib/ps5/store";
import { notice } from "../src/lib/ps5/delivery";
const now = Date.UTC(2026, 11, 25, 4);
const tv = item("target", "pro"),
  bb = item("best-buy", "pro"),
  wm = item("walmart", "pro"),
  am = item("amazon", "pro");
function row(o = tv): ProductRow {
  return {
    id: o.sku,
    status: "ok",
    fetchedAt: new Date(now).toISOString(),
    url: o.url,
    price: { amount: 899.99, currency: "USD" },
    title: "PlayStation 5 Pro Console",
    availability: { inStock: true },
    target: {
      tcin: o.sku,
      itemType: "Video Game Consoles",
      shipping: { status: "OUT_OF_STOCK" },
      pickup: { storeId: "3412", status: "IN_STOCK", quantity: 2 },
    },
  };
}
describe("PlayStation console checks", () => {
  it("has distinct listings for all editions at all seven retailers", () => {
    expect(new Set(offers.map((o) => o.key)).size).toBe(offers.length);
    for (const shop of sellers) for (const model of models) expect(item(shop, model).url).toMatch(/^https:/);
  });
  it("ignores pickup flags for shipping and rejects adjacent store matches", () => {
    const r = row();
    expect(provider(tv, r, now, now).state).toBe("sold-out");
    expect(provider(tv, r, now, now, "pickup", "3412").state).toBe("available");
    expect(provider(tv, { ...r, target: { ...r.target, soldOut: true } }, now, now, "pickup", "3412").state).toBe(
      "unknown",
    );
    expect(provider(tv, r, now, now, "pickup", "3277").state).toBe("unknown");
    const g = { shop: "target" as const, goods: [tv], zip: "10001", store: "3277", key: "test", localOnly: true };
    expect(decodeRows(g, [r], now, now)).toMatchObject([{ state: "unknown", store: "3277" }]);
    expect(decodeRows({ ...g, store: "3412" }, [r, r], now, now)[0].state).toBe("unknown");
    expect(
      provider(
        tv,
        { ...r, target: { ...r.target, pickup: { ...r.target?.pickup, status: "UNAVAILABLE" } } },
        now,
        now,
        "pickup",
        "3412",
      ).state,
    ).toBe("unavailable");
  });
  it("never maps a stale, invalid, wrong-edition or failed request to stock", () => {
    for (const bad of [
      { title: "PS5 Pro console replacement cover" },
      { title: "PS5 Slim console" },
      { status: "not_found" },
      { status: "unavailable" },
      { id: bb.sku },
      { url: wm.url },
      { fetchedAt: new Date(now - 20001).toISOString() },
    ])
      expect(provider(tv, { ...row(), ...bad }, now, now).state).toBe("unknown");
  });
  it("does not let the platform fulfiller qualify a reseller", () => {
    const third = {
      ...row(wm),
      seller: { name: "Marketplace" },
      walmart: { thirdPartySeller: true, onlineAvailable: true, condition: "New" },
    };
    expect(provider(wm, third, now, now).state).toBe("marketplace");
    const direct = {
      ...third,
      seller: { name: "Walmart.com" },
      walmart: { ...third.walmart, thirdPartySeller: false },
    };
    expect(provider(wm, direct, now, now).state).toBe("available");
    for (const f of [{ onlineAvailable: false }, { condition: "Used" }, { preOrder: true }, { showDrawCTA: true }])
      expect(provider(wm, { ...direct, walmart: { ...direct.walmart, ...f } }, now, now).state).toBe("unknown");
    const box = { ...row(am), asin: am.sku, buybox: { inStock: true, condition: "NEW", availabilityType: "IN_STOCK" } };
    expect(provider(am, box, now, now).state).toBe("unknown");
    expect(provider(am, { ...box, seller: { name: "Amazon.com" } }, now, now).state).toBe("available");
    expect(provider(am, { ...box, seller: { name: "Reseller" } }, now, now).state).toBe("marketplace");
    const few = (availabilityType: string, availabilityMessage = "Only 5 left in stock - order soon.") => ({
      ...box,
      seller: { name: "Amazon.com" },
      buybox: { ...box.buybox, availabilityType, availabilityMessage },
    });
    expect(provider(am, few("IN_STOCK_SCARCE"), now, now).state).toBe("low");
    expect(provider(am, few("IN_STOCK_SCARCE"), now, now).price).toBe(provider(am, few("IN_STOCK"), now, now).price);
    expect(provider(am, few("IN_STOCK"), now, now).state).toBe("available");
    expect(provider(am, few("AVAILABLE_DATE", ""), now, now).state).toBe("available");
    expect(provider(am, few("AVAILABLE_DATE", ""), now, now).price).toBe(provider(am, few("IN_STOCK"), now, now).price);
    expect(provider(am, few("BACK_ORDER", ""), now, now).state).toBe("unknown");
    expect(provider(am, few("IN_STOCK_SCARCE", "Available by invitation"), now, now).state).toBe("unknown");
    expect(provider(am, { ...few("IN_STOCK_SCARCE"), seller: { name: "Reseller" } }, now, now).state).toBe(
      "marketplace",
    );
  });
  it("treats Best Buy queue as a distinct route, never a shipping signal", () => {
    const r = {
      ...row(bb),
      availability: { inStock: false },
      bestbuy: {
        sku: bb.sku,
        condition: "new",
        brand: "Sony",
        state: "queue",
        purchasable: false,
        seller: { type: "1P", id: "bby", name: "Best Buy" },
      },
    };
    expect(provider(bb, r, now, now, "queue").state).toBe("open");
    expect(provider(bb, r, now, now).state).toBe("unavailable");
    expect(provider(bb, { ...r, bestbuy: { ...r.bestbuy, seller: undefined } }, now, now, "queue").state).toBe(
      "unknown",
    );
  });
  it("requires a healthy Sony control, valid product code and positive allowed order size", () => {
    const goods = offers.filter((o) => o.shop === "playstation-direct");
    const products = [
      ...goods.map((o) => ({
        name: label(o.model).replace("PS5", "PS5 Console"),
        code: o.sku,
        validProductCode: true,
        maxOrderQuantity: 1,
        purchasable: true,
        price: { currencyIso: "USD", value: 899 },
        stock: { stockLevelStatus: "inStock" },
      })),
      {
        code: "3005837",
        validProductCode: true,
        maxOrderQuantity: 1,
        purchasable: true,
        stock: { stockLevelStatus: "inStock" },
      },
    ];
    const get = () => playstation(JSON.stringify({ products }), now).map((x) => x.state);
    expect(get()).toEqual(["available", "available", "available"]);
    expect(priceCeiling(goods[2], 89900)).toBe(89999);
    products[0].maxOrderQuantity = 0;
    expect(get()[0]).toBe("unknown");
    products[3].validProductCode = false;
    expect(get()).toEqual(["unknown", "unknown", "unknown"]);
  });
  it("compares the new GameStop SKU and buyability, never the pre-owned offer", () => {
    const o = item("gamestop", "pro");
    const make = (flag: boolean) =>
      '<script type="application/ld+json">' +
      JSON.stringify({
        name: "Sony PS5 Pro Console",
        offers: [
          { sku: "different", itemCondition: "/UsedCondition", seller: { name: "GameStop" }, availability: "/InStock" },
          {
            sku: o.sku,
            itemCondition: "/NewCondition",
            seller: { name: "GameStop" },
            availability: "/OutOfStock",
            price: "899.99",
            priceCurrency: "USD",
          },
        ],
      }) +
      "</script>" +
      JSON.stringify({ sku: o.sku, available: flag, storeAvailability: false, buyable: flag });
    expect(gameStop(o, make(false), now).state).toBe("sold-out");
    expect(gameStop(o, make(true), now).state).toBe("unknown");
  });
});
describe("PS5 alert eligibility", () => {
  const r = defaults(["pro"]);
  const sold = reading(tv, "shipping", now, "sold-out", 89999, "Target"),
    inStock = { ...sold, state: "available" as const, observed: now + 10000 };
  it("requires two consistent readings and never replays initial, stale or member-only observations", () => {
    const before = new Map([[targetKey(tv, "shipping"), sold]]);
    const repeat = { ...inStock, observed: now + 11500 };
    expect(confirmedReadings([inStock], before, [], true)[0].reading.state).toBe("unknown");
    expect(confirmedReadings([inStock], before, [{ ...repeat, price: 90123 }], false)[0].confirmed).toBe(false);
    expect(confirmedReadings([inStock], before, [repeat], false)[0]).toEqual({
      reading: repeat,
      confirmed: true,
      publish: false,
    });
    expect(changedFor(r, 5, repeat, undefined)).toBe(false);
    expect(changedFor(r, 5, repeat, inStock)).toBe(false);
    expect(changedFor(r, 5, repeat, { ...sold, observed: now - 200000 })).toBe(false);
    expect(changedFor(r, 5, repeat, sold)).toBe(true);
    expect(changedFor(r, 5, repeat, { ...inStock, price: 90100 })).toBe(true);
    expect(matches(r, 5, { ...inStock, price: 90000 })).toBe(false);
  });
  it("only speeds up selected models and keeps the public timer unchanged", () => {
    expect(interested([{ usd: 5, rules: r }], tv)).toBe(true);
    expect(interested([{ usd: 5, rules: r }], item("target", "disc"))).toBe(false);
    const c = { normal: now + 30000, fast: now + 10000, next: now, errors: 0, regular: 30000, paid: 10000 };
    updateClock(c, now + 10000, false, true, {
      readings: [],
      ok: true,
      status: 200,
      credits: 0,
      delay: 0,
      blocked: false,
    });
    expect(c.normal).toBe(now + 30000);
    expect(c.fast).toBe(now + 20000);
  });
  it("opens Plus without a local reading, and explicitly selects exact local stores", () => {
    const rules = { ...r, zip: "98134", stores: ["costco-1"], routes: [...r.routes, "in-store" as const] };
    const local = warehouse(item("costco", "pro"), "1", "INSTOCK", now);
    expect(matchesPlan(rules, 5)).toBe(false);
    expect(matchesPlan(standardOnly(rules), 5)).toBe(true);
    expect(selectionError(rules, 8)).toBeNull();
    expect(matches(rules, 5, local)).toBe(false);
    expect(matches(rules, 8, { ...local, store: "2" })).toBe(false);
    expect(matches(rules, 8, local)).toBe(true);
    expect(notice(local).body).toContain("Call");
  });
});
