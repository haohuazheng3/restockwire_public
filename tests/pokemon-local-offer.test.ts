import { describe, expect, it } from "vitest";
import { listings, plans, products } from "@/lib/pokemon/catalog";
import { allowsLocal, localProduct } from "@/lib/pokemon/local";
import { lendsLocal } from "@/lib/pokemon/localOffer";
import { togglePick, setupState } from "@/lib/pokemon/setup";

const costco = [...new Set(listings.filter((l) => l.store === "costco").map((l) => l.product.id))];
const other = costco.find((id) => id !== localProduct)!;
const elsewhere = products.find((p) => !p.stores.includes("costco"))!.id;

describe("the Costco ZIP box in setup", () => {
  it("is offered for a Costco pick that stores do not report", () => {
    expect(other).toBeTruthy();
    expect(lendsLocal([other])).toBe(true);
    expect(lendsLocal([elsewhere, other])).toBe(true);
  });
  it("is not lent when the reported item is already picked", () => {
    expect(lendsLocal([localProduct])).toBe(false);
    expect(lendsLocal([other, localProduct])).toBe(false);
    expect(allowsLocal([other, localProduct])).toBe(true);
  });
  it("stays away without a Costco pick or with Costco switched off", () => {
    expect(lendsLocal([])).toBe(false);
    expect(lendsLocal([elsewhere])).toBe(false);
    expect(lendsLocal([other], ["costco"])).toBe(false);
  });
  it("never moves a selection to a larger plan", () => {
    const rest = products.map((p) => p.id).filter((id) => id !== localProduct && id !== other);
    for (const plan of plans) {
      const full = [other, ...rest].slice(0, plan.limit);
      expect(full).toHaveLength(plan.limit);
      expect(lendsLocal(full)).toBe(false);
      expect(lendsLocal(full.slice(0, -1))).toBe(plan.limit > 1);
    }
  });
  it("adds the reported item as an ordinary pick and takes it back", () => {
    const start = setupState({ picks: other });
    const lent = togglePick(start, localProduct);
    expect(lent.ids).toEqual([other, localProduct]);
    expect(allowsLocal(lent.ids)).toBe(true);
    expect(togglePick(lent, localProduct).ids).toEqual([other]);
  });
});
