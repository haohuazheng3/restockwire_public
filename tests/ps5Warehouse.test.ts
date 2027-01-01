import { it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { CostcoJournal } from "../poller/costcoJournal";
import { projectWarehouses, psWarehouseIds } from "../poller/ps5Warehouse";
import { type Observation } from "../src/lib/ps5/store";
import { warehouseRequest, parseWarehouse } from "../poller/costcoProtocol";
it("shares one warehouse request but isolates the PS5 confirmations and Pokémon outbox", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ps5-wh-"));
  const j = new CostcoJournal(dir);
  try {
    const skus = ["2007495", ...psWarehouseIds, "1511996"];
    const req = warehouseRequest("1", skus, "store");
    expect(JSON.parse(String(req.init.body)).itemNumbers).toEqual(skus);
    expect(
      parseWarehouse(
        JSON.stringify([
          { itemNumber: "1793150", programTypes: { siteControlledInventory: { availability: "INSTOCK" } } },
        ]),
        "1",
        skus,
      ).get("1793150"),
    ).toBe("unknown");
    j.set("stores", JSON.stringify([{ id: "1" }]));
    const now = Date.now();
    const recorded: Observation[] = [];
    const project = projectWarehouses(j, async (readings) => {
      recorded.push(...readings);
    });
    const check = {
      lane: "warehouse" as const,
      sku: "1793150",
      warehouse: "1",
      body: "[]",
      result: "available" as const,
      detail: "INSTOCK",
    };
    j.observe({ ...check, result: "unavailable", detail: "NOSTOCK", at: now - 1200000 });
    await project();
    expect(recorded[0].reading.state).toBe("sold-out");
    expect(j.observe({ ...check, at: now - 2000 })).toBe("verify");
    await project();
    expect(recorded).toHaveLength(1);
    expect(j.observe({ ...check, at: now }, true)).toBe("restocked");
    await project();
    expect(recorded[1]).toMatchObject({
      reading: { key: "costco:1793150", route: "in-store", store: "1", price: null, state: "available" },
      confirmed: true,
    });
    expect(j.db.prepare("select * from warehouse_outbox").all()).toHaveLength(0);
    expect(j.db.prepare("select * from operator_mail").all()).toHaveLength(0);
    j.stop("warehouse", "manual");
    await project();
    expect(recorded[2].reading.state).toBe("unknown");
  } finally {
    j.db.close();
    rmSync(dir, { recursive: true });
  }
});
