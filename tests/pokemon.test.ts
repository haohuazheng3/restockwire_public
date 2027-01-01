import { paths } from "../src/lib/pokemon/pages";
import { describe, it, expect } from "vitest";
import type Stripe from "stripe";
import { products, plans, listings, sets, shops } from "../src/lib/pokemon/catalog";
import { empty, live, transition, vendor, type Stock } from "../src/lib/pokemon/signals";
import { allowance } from "../src/lib/pokemon/store";
import { pokemonApp, subFields, validSelection } from "../src/lib/pokemon/billing";
import { afterSignInPath } from "../src/lib/signInRoute";

describe("US Pokémon catalog", () => {
  it("binds each Target UPC to its own design, TCIN and shipping status", () => {
    const designs = listings.filter(l => l.store === "target" && l.product.id === "30th-celebration-ultra-premium-collection");
    expect(designs.map(l => [l.sku, l.variant])).toEqual([["1012850570", "Day"], ["1012850572", "Night"]]);
    const at = Date.now();
    for (const item of designs) {
      const other = designs.find(l => l !== item)!;
      const prefix = "Pokémon Trading Card Game: 30th Celebration Ultra-Premium Collection- ";
      const offer = {
        id: item.sku, title: prefix + item.variant, url: item.url, status: "ok", fetchedAt: new Date(at).toISOString(),
        price: { currency: "USD", amount: 249.99 }, availability: { inStock: true },
        target: { tcin: item.sku, shipping: { status: "IN_STOCK" } },
      };
      expect(vendor(item, offer, at, at)).toEqual({ state: "available", price: 24999 });
      for (const mismatch of ["", other.variant, "Day and Night", "Day or Night", item.variant + " 2-Pack"]) {
        expect(vendor(item, { ...offer, title: prefix + mismatch }, at, at)).toEqual(empty);
      }
      expect(vendor(item, { ...offer, url: other.url }, at, at)).toEqual(empty);
      expect(vendor(item, { ...offer, target: { ...offer.target, tcin: "1014811357" } }, at, at)).toEqual(empty);
      expect(vendor(item, { ...offer, seller: { name: "BlueProton" } }, at, at).state).toBe("marketplace");
      expect(vendor(item, { ...offer, availability: { inStock: false }, target: {
        tcin: item.sku, shipping: { status: "OUT_OF_STOCK" },
      } }, at, at)).toEqual({ state: "unavailable", price: 24999 });
    }
  });
  it("only exposes distinct verified product routes and retailers", () => {
    expect(shops).toEqual(["target", "walmart", "amazon", "costco"]);
    expect(new Set(products.map((p) => p.id)).size).toBe(products.length);
    expect(new Set(listings.map((l) => l.key)).size).toBe(listings.length);
    expect(new Set(paths).size).toBe(paths.length);
    for (const l of listings) {
      expect(paths).toContain(l.path);
      expect(new URL(l.url).hostname).toBe("www." + l.store + ".com");
      expect(l.sku).toMatch(/^[A-Z0-9]+$/);
    }
    expect(products[0].stores).toHaveLength(3);
    expect(products.filter((p) => p.stores.includes("costco")).every((p) => p.stores.length === 1)).toBe(true);
  });
  it("keeps the product catalog and five featured picks independent of the 20-slot cap", () => {
    const picks = products.filter((p) => p.pick);
    expect(products).toHaveLength(44);
    expect(new Set(sets)).toEqual(new Set([
      "30th Celebration", "Ascended Heroes", "Prismatic Evolutions", "Destined Rivals", "Chaos Rising", "151", "Phantasmal Flames", "White Flare", "Perfect Order",
      "Delta Reign", "Pitch Black", "Black Bolt", "Mega Charizard X ex", "Unova Heavy Hitters", "First Partner",
    ]));
    expect(new Set(picks.map((p) => p.id))).toEqual(new Set([
      "chaos-rising-booster-bundle", "chaos-rising-elite-trainer-box", "prismatic-evolutions-booster-bundle",
      "151-booster-bundle", "phantasmal-flames-elite-trainer-box",
    ]));
    expect(listings).toHaveLength(120);
    expect(Object.fromEntries(shops.map((store) => [store, listings.filter((l) => l.store === store).length]))).toEqual({
      target: 45, walmart: 35, amazon: 35, costco: 5,
    });
    expect(picks.every((p) => ["target", "walmart", "amazon"].every((k) => p.stores.some((s) => s === k)))).toBe(true);
    expect(plans.at(-1)).toEqual({ usd: 20, limit: 20 });
    const ids = products.map((p) => p.id);
    for (const { usd, limit } of plans) {
      expect(validSelection(usd, ids.slice(0, limit))).toBe(true);
      expect(validSelection(usd, ids.slice(0, limit + 1))).toBe(false);
    }
    expect(validSelection(30, ids.slice(-20))).toBe(false);
  });
  it("returns to the product even for a new sign-in", () => {
    const next = "/account/pokemon?add=" + products[0].id;
    expect(afterSignInPath({ next, paid: false, home: "/" })).toBe(next);
  });
});
describe("paid Pokémon quotas", () => {
  const until = Math.floor(Date.now() / 1000) + 86400;
  const sub = {
    id: "test",
    customer: "cus",
    usd: 5,
    status: "active",
    canceling: false,
    until_at: new Date(until * 1000),
    next_usd: null,
  };
  it("does not grant free, overdue or expired coverage", () => {
    expect(allowance()).toBe(0);
    expect(allowance({ ...sub, status: "past_due" })).toBe(0);
    expect(allowance({ ...sub, until_at: new Date(0) })).toBe(0);
    expect(plans.map(({ usd }) => [usd, allowance({ ...sub, usd, canceling: true })])).toEqual([
      [5, 5],
      [10, 10],
      [20, 20],
    ]);
    expect(allowance({ ...sub, usd: 30 })).toBe(20);
  });
  it("rejects unrelated subscriptions and honors the full paid term", () => {
    const stripeSub = (app: string, end = until, amount = 500) =>
      ({
        metadata: { app, userId: "u", paid_until: String(until), paid_usd: "20" },
        customer: "c",
        items: {
          data: [
            {
              current_period_end: end,
              quantity: 1,
              price: { unit_amount: amount, currency: "usd", recurring: { interval: "month", interval_count: 1 } },
            },
          ],
        },
      }) as unknown as Stripe.Subscription;
    expect(subFields(stripeSub("restockwire"))).toBeNull();
    expect(subFields(stripeSub(pokemonApp, until, 0))).toBeNull();
    expect(subFields(stripeSub(pokemonApp))).toMatchObject({ usd: 20, next: 5 });
    expect(subFields(stripeSub(pokemonApp, until + 1000))).toMatchObject({ usd: 5, next: null });
  });
});
describe("stock evidence", () => {
  const at = new Date();
  const previous: Stock = {
    listing: "x",
    state: "unavailable",
    candidate: "unavailable",
    streak: 2,
    checked_at: at,
    price: null,
    last_restock: null,
  };
  const offer = { state: "available", price: 2000 } as const;
  it("requires a change, two consecutive reads and a recent baseline", () => {
    expect(transition(undefined, offer, at).alert).toBe(false);
    expect(transition(previous, offer, at).alert).toBe(false);
    const candidate = { ...previous, candidate: "available", streak: 1 } as const;
    expect(live(candidate)).toEqual(empty);
    expect(transition(candidate, offer, at).alert).toBe(true);
    expect(transition(candidate, offer, new Date(+at + 91000)).alert).toBe(false);
    expect(live(previous, +at + 91000)).toEqual(empty);
    expect(transition({ ...candidate, state: "available" }, offer, at).alert).toBe(false);
  });
  it("only recognizes the Target S3.5 alias on the verified 151 bundle item", () => {
    const t = listings.find((l) => l.sku === "88897904")!;
    const alias = "Pokémon Scarlet Violet S3.5 Booster Bundle Box";
    const row = {
      id: t.sku,
      title: alias,
      status: "ok",
      fetchedAt: at.toISOString(),
      price: { currency: "USD", amount: 27.99 },
      availability: { inStock: true },
      target: { tcin: t.sku, shipping: { status: "IN_STOCK" } },
    };
    expect(vendor(t, row, +at, +at).state).toBe("available");
    for (const title of [
      "Scarlet Violet S3.5 Booster Pack",
      "151 Booster Bundle Display",
      "Japanese 151 Booster Bundle",
      "Prismatic Evolutions Booster Bundle",
    ])
      expect(vendor(t, { ...row, title }, +at, +at)).toEqual(empty);
    expect(vendor(t, { ...row, target: { ...row.target, tcin: "other" } }, +at, +at)).toEqual(empty);
    const w = listings.find((l) => l.sku === "1160437186")!;
    expect(vendor(w, { ...row, id: w.sku, walmart: { thirdPartySeller: false } }, +at, +at)).toEqual(empty);
    expect(
      vendor(w, { ...row, id: w.sku, title: "Scarlet & Violet 3.5 151 Booster Bundle", walmart: { thirdPartySeller: true } }, +at, +at)
        .state,
    ).toBe("marketplace");
  });
  it("excludes stale offers, cross-product matches, marketplace and pickup-only offers", () => {
    const t = listings.find((l) => l.store === "target")!;
    const a = listings.find((l) => l.store === "amazon")!;
    const w = listings.find((l) => l.store === "walmart")!;
    const row = {
      id: t.sku,
      status: "ok",
      title: t.product.title,
      fetchedAt: at.toISOString(),
      price: { amount: 49, currency: "USD" },
      availability: { inStock: true },
      target: { tcin: t.sku, shipping: { status: "IN_STOCK" } },
      seller: { name: "Target" },
    };
    const amz = { ...row, asin: a.sku, id: a.sku, buybox: { condition: "NEW", inStock: true }, seller: { name: "Amazon.com" } };
    expect(vendor(a, amz, +at, +at).state).toBe("available");
    expect(vendor(a, { ...amz, seller: { name: "Marketplace" } }, +at, +at).state).toBe("marketplace");
    expect(vendor(a, { ...amz, seller: undefined }, +at, +at).state).toBe("unverified");
    expect(vendor(a, { ...amz, asin: "other" }, +at, +at)).toEqual(empty);
    expect(vendor(t, row, +at, +at)).toEqual({ price: 4900, state: "available" });
    expect(vendor(t, row, +at, +at + 30000)).toEqual(empty);
    expect(vendor(t, { ...row, title: "Mini Tin" }, +at, +at)).toEqual(empty);
    expect(vendor(t, { ...row, seller: { name: "Marketplace" } }, +at, +at).state).toBe("marketplace");
    expect(vendor(t, { ...row, target: { tcin: t.sku, shipping: { status: "OUT_OF_STOCK" } } }, +at, +at).state).toBe("unavailable");
    expect(vendor(w, { ...row, id: w.sku, walmart: { thirdPartySeller: true } }, +at, +at).state).toBe("marketplace");
  });
});

import { dueListings } from "../src/lib/pokemon/cadence";
describe("shared stock cadence", () => {
  it("keeps different deadlines for the same product at different retailers and never overlaps a SKU", () => {
    const last = new Map(listings.map((l) => [l.key, 1000]));
    const fast = listings.filter((l) => l.product.id === products[0].id);
    const paid = new Set(fast.map((l) => l.key));
    expect(dueListings(listings, paid, last, new Set(), 5999)).toHaveLength(0);
    expect(dueListings(listings, paid, last, new Set(), 6000)).toEqual(fast.filter(l => l.store === "target"));
    const first = fast.filter((l) => l.store === "target");
    expect(dueListings(listings, paid, last, new Set(), 8000)).toEqual(first);
    expect(dueListings(listings, paid, last, new Set([first[0].key]), 8000)).toEqual(first.slice(1));
    expect(dueListings(listings, paid, last, new Set(), 15999)).toEqual(first);
    const fixed = listings.filter(l => l.store === "costco");
    expect(dueListings(listings, paid, last, new Set(), 16000)).toEqual([...first, ...fast.filter((l) => l.store === "walmart"), ...fixed]);
    paid.clear();
    expect(dueListings(listings, paid, last, new Set(), 20999)).toEqual(fixed);
    expect(dueListings(listings, paid, last, new Set(), 30999)).toEqual(fixed);
    expect(dueListings(listings, paid, last, new Set(), 31000)).toHaveLength(listings.filter(l => l.store !== "amazon").length);
    expect(dueListings(listings, paid, last, new Set(), 61000)).toHaveLength(listings.length);
  });
});
