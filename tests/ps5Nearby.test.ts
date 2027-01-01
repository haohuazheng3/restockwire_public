import { describe, it, expect } from "vitest";
import { localStores, verifyStores } from "../src/lib/ps5/nearby";
import { models } from "../src/lib/ps5/catalog";
import { defaults, type Rules } from "../src/lib/ps5/rules";

// No database is configured here. The store list and the ticked-store check
// read the directory and the catalogue only, never a stock reading.
describe("PS5 nearby stores", () => {
  it("lists every store in range with the consoles it can alert on", async () => {
    const stores = (await localStores("98134", 25))!;
    expect(stores.length).toBeGreaterThan(1);
    const warehouses = stores.filter((s) => s.shop === "costco");
    expect(warehouses.length).toBeGreaterThan(0);
    for (const s of warehouses) expect(s.models).toEqual([...models]);
    for (const s of stores.filter((x) => x.shop === "target"))
      expect(s.models.length === 0 || s.models.length === models.length).toBe(true);
    expect(await localStores("98134", 50 as never)).toBeNull();
    expect(await localStores("00000", 25)).toBeNull();
  });
  it("accepts ticked stores in range and rejects one outside it", async () => {
    const [near] = (await localStores("98134", 25))!.filter((s) => s.shop === "costco");
    const rules: Rules = {
      ...defaults([...models]),
      routes: ["in-store"],
      shops: ["costco"],
      zip: "98134",
      stores: [near.key],
    };
    expect(await verifyStores(rules)).toBe(true);
    const far = (await localStores("33101", 25))!.find((s) => s.shop === "costco")!;
    expect(await verifyStores({ ...rules, stores: [far.key] })).toBe(false);
    expect(await verifyStores({ ...rules, stores: [], zip: "" })).toBe(true);
  });
});
