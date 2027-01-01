import { describe, expect, it } from "vitest";
import { listings } from "@/lib/pokemon/catalog";
import { empty, matchesListingTitle, vendor, type VendorRow } from "@/lib/pokemon/signals";
import { upcoming } from "@/lib/pokemon/upcoming";
import { dueListings } from "@/lib/pokemon/cadence";

// US online item numbers, website parents and the actual catalog titles.
// A warehouse single or a component of a bundle is a different listing.
const packs = [
  ["2007497", "4201053980", "Pokémon TCG: 30th Celebration Elite Trainer Box and Booster Bundle, 2-pack", 12599],
  ["2007501", "4201063569", "Pokémon TCG: 30th Celebration Ultra-Premium Collection, 2-pack (Day & Night Bundle)", 28799],
  ["2007493", "4201042378", "Pokémon TCG: Elite Trainer Box + Booster Bundle: Mega Evolution - Perfect Order, 2 Pack", 12499],
  ["2007495", "4201046749", "Pokemon 5 Mini Tins + 5 Promo Cards - Ascended Heroes, 2-pack", 8699],
  ["2007498", "4201057705", "Pokemon TCG: 2-Pack Figure Collection - 30th Celebration", 5099],
] as const;
const costco = listings.filter(l => l.store === "costco");
const now = Date.parse("2026-12-21T23:55:42.784Z");

describe("Costco US online bundles", () => {
  it.each(packs)("checks the item, parent, packaging and shipping offer for %s", (id, parent, title, cents) => {
    const l = costco.find(l => l.sku === id)!;
    const data = { itemNumber: id, parent, buyable: true, programTypes: ["InWarehouse", "ShipIt"] };
    const row: VendorRow = {
      id, status: "ok", title, fetchedAt: new Date(now).toISOString(), costco: data,
      price: { amount: cents / 100, currency: "USD" }, availability: { inStock: true, message: "In stock" },
    };
    const read = (fields: Partial<VendorRow>) => vendor(l, { ...row, ...fields }, now, now + 500);
    expect(read({})).toEqual({ state: "available", price: cents });
    expect(read({ availability: { inStock: false, message: "Out of stock" } })).toEqual({ state: "unavailable", price: cents });
    for (const other of costco.filter(other => other !== l)) expect(matchesListingTitle(other, title)).toBe(false);
    expect(read({ title: title.replace(/2[ -]pack/i, "12-pack") })).toEqual(empty);
    expect(read({ costco: { ...data, itemNumber: "2007496" } })).toEqual(empty);
    expect(read({ costco: { ...data, parent: "4200000000" } })).toEqual(empty);
    expect(read({ costco: { ...data, buyable: false } })).toEqual(empty);
    expect(read({ costco: { ...data, programTypes: ["InWarehouse"] } })).toEqual(empty);
    expect(read({ availability: {} })).toEqual(empty);
    expect(read({ status: "not_found" })).toEqual(empty);
    for (const message of ["Out of stock", "Pre-order", "Queue", "Waiting room", "Queue cancelled", "Check warehouse", ""]) {
      const availability = { inStock: true, message };
      expect(read({ availability }).state).toBe("unverified");
      expect(upcoming(l, { ...row, availability }, now, now)).toBeUndefined();
    }
  });

  it("keeps the same Costco 15s deadline with zero, some or all items watched and after cancellation", () => {
    const last = new Map(listings.map(l => [l.key, now]));
    expect(costco).toHaveLength(5);
    let time = now;
    for (const count of [0, 2, 5, 0]) {
      const paid = new Set(costco.slice(0, count).map(l => l.key));
      time += 15000;
      expect(dueListings(costco, paid, last, new Set(), time - 1)).toEqual([]);
      expect(dueListings(costco, paid, last, new Set(), time)).toEqual(costco);
      for (const item of costco) last.set(item.key, time);
    }
  });
});
