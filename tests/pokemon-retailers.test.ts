import { describe, expect, it } from "vitest";
import { getRedirectUrl, unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import nextConfig from "../next.config";
import { listings, products, shops } from "@/lib/pokemon/catalog";
import { dueListings } from "@/lib/pokemon/cadence";
import { retailerListing } from "@/lib/pokemon/destination";
import { setupFocus } from "@/lib/pokemon/entry";
import { compare, multiSets, pageMap, planUrl, seriesUrl, stores } from "@/lib/pokemon/pages";

describe("Retired Pokémon routes and offers", () => {
  it("schedules only the active catalog for regular and paid checks", () => {
    const last = new Map(listings.map((l) => [l.key, 0]));
    const paid = new Set(listings.map((l) => l.key));
    expect(products.every((p) => p.stores.length > 0)).toBe(true);
    expect(JSON.stringify(products)).not.toMatch(/macys|gamestop/i);
    const regular = dueListings(listings, new Set(), last, new Set(), 30_000);
    const accelerated = dueListings(listings, paid, last, new Set(), 15_000);
    expect(regular).toHaveLength(listings.filter(l => l.store !== "amazon").length);
    expect(dueListings(listings, paid, last, new Set(), 60_000)).toHaveLength(listings.length);
    expect(accelerated.map(l => l.key).sort()).toEqual(regular.map(l => l.key).sort());
    expect(listings.some((l) => /^(macys|gamestop)-/.test(l.key))).toBe(false);
    for (const key of ["macys-29029624", "macys-29029625", "gamestop-449048", "gamestop-452105"])
      expect(retailerListing(key)).toBeUndefined();
    for (const store of ["macys", "gamestop"]) {
      for (const focus of [store, "target-vs-" + store, store + "-vs-costco", "30th-celebration/" + store])
        expect(setupFocus(focus)).toBeUndefined();
    }
  });

  it("redirects the old retailer, comparison, series, product and plan pages to active destinations", async () => {
    const prior = [
      ...["macys", "gamestop"].flatMap((store) => [
        [stores + "/" + store, stores],
        ...shops.map((k) => [compare + "/" + k + "-vs-" + store, compare]),
        ...multiSets.map((series) => [seriesUrl(series) + "/" + store, seriesUrl(series)]),
        ...products.map((p) => [p.path + "/" + store, p.path]),
      ]),
      ...[...shops, "macys"].map((k) => [compare + "/gamestop-vs-" + k, compare]),
      [planUrl(2), planUrl(5)],
      [planUrl(12), planUrl(20)],
    ];
    expect(prior).toHaveLength(123);
    for (const [old, target] of prior) {
      expect(pageMap.has(old), old).toBe(false);
      expect(pageMap.has(target), target).toBe(true);
      const url = "https://restockwire.com" + old + "?utm_source=guide";
      const response = await unstable_getResponseFromNextConfig({ url, nextConfig });
      expect(response.status, old).toBe(308);
      expect(getRedirectUrl(response)).toBe("https://restockwire.com" + target + "?utm_source=guide");
    }
  });
});
