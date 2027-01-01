import { describe, expect, it } from "vitest";
import { uniqueOffers } from "../poller/pokemonEvidence";
import { byId, listings, monitoredShops, products } from "@/lib/pokemon/catalog";

describe("stock evidence isolation", () => {
  it("invalidates conflicting batch entries for the entire SKU while retaining unrelated records", () => {
    const row = { id: "123", status: "ok", availability: { inStock: true } };
    const other = { ...row, id: "456" };
    const results = uniqueOffers([row, other, { ...row, status: "not_found" }, row]);
    expect(results.get("123")).toBeUndefined();
    expect(results.get("456")).toEqual(other);
  });
  it("excludes all retired listings and retains every product with a working retailer destination", () => {
    expect(monitoredShops).toEqual(["target", "walmart", "amazon", "costco"]);
    expect(products).toHaveLength(44);
    expect(listings).toHaveLength(120);
    expect(listings.some(l => l.key.startsWith("gamestop-"))).toBe(false);
    expect(JSON.stringify(products)).not.toMatch(/gamestop/i);
    for (const product of products) {
      expect(product.stores.length).toBeGreaterThan(0);
      expect(listings.some(l => l.product === byId.get(product.id))).toBe(true);
    }
  });
});
