import { describe, expect, it } from "vitest";
import { byId, listings } from "@/lib/pokemon/catalog";
import { dueListings, watchedMs } from "@/lib/pokemon/cadence";
import { retailerListing } from "@/lib/pokemon/destination";
import { empty, matchesListingTitle, vendor } from "@/lib/pokemon/signals";

const binder = "30th-celebration-binder-collection";
const flames = "phantasmal-flames-booster-bundle";
const white = "white-flare-elite-trainer-box";
const poster = "ascended-heroes-premium-poster-collection";
const at = Date.parse("2026-12-21T10:02:22Z");
const row = {
  status: "ok",
  fetchedAt: new Date(at).toISOString(),
  availability: { inStock: true },
  price: { currency: "USD", amount: 54.99 },
};

describe("US binder, bundle, White Flare and poster listings", () => {
  it("tracks four products across three retailers, with independent checks for both Target poster SKUs", () => {
    for (const id of [binder, flames, white, poster]) {
      const product = byId.get(id)!;
      expect(product.stores).toEqual(["target", "walmart", "amazon"]);
      const items = listings.filter((l) => l.product === product);
      expect(items).toHaveLength(id === poster ? 4 : 3);
      expect(new Set(items.map((l) => l.path)).size).toBe(3);
    }
    const variants = listings.filter((l) => l.product.id === poster && l.store === "target");
    expect(variants.map((l) => [l.sku, l.variant])).toEqual([
      ["95093981", "Mega Lucario"],
      ["95093982", "Mega Gardevoir"],
    ]);
    const paid = new Set(variants.map((l) => l.key));
    const last = new Map(listings.map((l) => [l.key, 0]));
    expect(dueListings(listings, paid, last, new Set(), watchedMs)).toEqual(variants);
    for (const l of variants) {
      expect(retailerListing(l.key)?.url).toBe("https://www.target.com/p/-/A-" + l.sku);
      const title = "Pokémon Trading Card Game: Mega Evolution Ascended Heroes Premium Poster Collection ";
      const offer = { ...row, id: l.sku, target: { tcin: l.sku, shipping: { status: "IN_STOCK" } } };
      for (const design of ["", "Mega Lucario and Mega Gardevoir", "Mega Gardevoir", "Mega Lucario"]) {
        const reading = vendor(l, { ...offer, title: title + design }, at, at);
        expect(reading).toEqual(design === l.variant ? { state: "available", price: 5499 } : empty);
      }
    }
  });

  it("accepts Walmart's typo only for the matching random poster SKU and still rejects resellers", () => {
    const w = retailerListing("walmart-19009204107")!;
    const title = "Pokemon Trading Card Games Mega Evolution 2.5 Ascended Heroes Premium Poster Collcetion - Randomly Selected";
    const offer = { ...row, id: w.sku, title, walmart: { thirdPartySeller: false } };
    expect(vendor(w, offer, at, at)).toEqual({ state: "available", price: 5499 });
    expect(vendor(w, { ...offer, title: title.replace("Collcetion", "Collection") }, at, at).state).toBe("available");
    expect(vendor(w, { ...offer, walmart: { thirdPartySeller: true } }, at, at).state).toBe("marketplace");
    expect(matchesListingTitle({ ...w, sku: "other" }, title)).toBe(false);
    expect(matchesListingTitle(retailerListing("amazon-B0G4XJPN8Q")!, title)).toBe(false);
    expect(matchesListingTitle(w, title.replace("Ascended Heroes", "Prismatic Evolutions"))).toBe(false);
  });

  it("accepts six-pack and standard ETB titles while excluding displays, pairs and exclusive editions", () => {
    const bundle = retailerListing("amazon-B0FPLLR939")!;
    const etb = retailerListing("amazon-B0F6Q92F5H")!;
    expect(matchesListingTitle(bundle, "Pokémon TCG: Mega Evolution—Phantasmal Flames Booster Pack (6) | Booster Bundle")).toBe(true);
    expect(matchesListingTitle(etb, "Pokemon TCG Scarlet & Violet 10.5 White Flare Elite Trainer Box | 9 Booster Packs")).toBe(true);
    for (const title of ["Japanese Phantasmal Flames Booster Bundle", "Phantasmal Flames Booster Bundle Display"])
      expect(matchesListingTitle(bundle, title)).toBe(false);
    for (const prefix of ["Pokémon Center", "Black Bolt and", "Case of 4"])
      expect(matchesListingTitle(etb, prefix + " White Flare Elite Trainer Box")).toBe(false);
  });

  it("retains the binder edition without a retired retailer destination", () => {
    expect(retailerListing("gamestop-448589")).toBeUndefined();
    expect(byId.get(binder)?.stores).toEqual(["target", "walmart", "amazon"]);
  });
});
