import { describe, expect, it } from "vitest";
import { listings, type Listing } from "@/lib/pokemon/catalog";
import { empty, vendor, type VendorRow } from "@/lib/pokemon/signals";
import { upcoming } from "@/lib/pokemon/upcoming";

const now = Date.UTC(2026, 11, 22, 15);
const target = listings.find((l) => l.sku === "1010892076")!;
const walmart = listings.find((l) => l.sku === "20640569221")!;
const amazon = listings.find((l) => l.sku === "B0H78BB9TY")!;

function offer(l: Listing): VendorRow {
  const row = {
    id: l.sku,
    title: l.product.title,
    url: l.url,
    status: "ok",
    fetchedAt: new Date(now).toISOString(),
    price: { amount: 59.99, currency: "USD" },
    availability: { inStock: true, message: "In stock" },
  };
  if (l.store === "walmart")
    return {
      ...row,
      walmart: { usItemId: Number(l.sku), preOrder: false, thirdPartySeller: false, onlineAvailable: true, condition: "New" },
      seller: { name: "Walmart.com" },
    };
  if (l.store === "amazon")
    return {
      ...row,
      asin: l.sku,
      buybox: { inStock: true, condition: "NEW", availabilityType: "IN_STOCK", availabilityMessage: "In Stock." },
      seller: { name: "Amazon.com" },
    };
  return {
    ...row,
    target: { tcin: l.sku, shipping: { status: "LIMITED_STOCK" } },
  };
}
function read(l: Listing, patch: Partial<VendorRow>) {
  return vendor(l, { ...offer(l), ...patch }, now, now + 450);
}

describe.each([target, amazon, walmart])("US vendor evidence · $store", (l) => {
  it("requires the retailer URL, if supplied, to identify the exact item regardless of query strings", () => {
    const actual = l.url.replace("/dp/", "/cards/dp/").replace("/ip/", "/ip/cards/").replace("/p/-/", "/p/cards/-/");
    expect(read(l, { url: actual + "/?ref=tracking" })).toEqual({ state: "available", price: 5999 });
    expect(read(l, { url: l.url.replace(l.sku, "other") + "?sku=" + l.sku })).toEqual(empty);
    expect(read(l, { url: l.url.replace(".com/", ".com.example.org/") })).toEqual(empty);
    expect(read(l, { url: l.url.replace("https://", "https://someone@") })).toEqual(empty);
    expect(read(l, { id: [l.sku] as unknown as string })).toEqual(empty);
    expect(read(l, { fetchedAt: new Date(now - 5000).toISOString() })).toEqual(empty);
    expect(read(l, { fetchedAt: new Date(now + 5000).toISOString() })).toEqual(empty);
  });
  it("does not turn a different edition or packaging into a single-box alert", () => {
    for (const text of ["Pokémon Center", "Japanese", "2-Pack", "+ Booster Bundle", "Empty Box"]) {
      expect(read(l, { title: l.product.title + " " + text })).toEqual(empty);
    }
    expect(read(l, { title: l.product.title + " with 9 Booster Packs" }).state).toBe("available");
  });
  it("rejects contradictory availability even when every boolean says in stock", () => {
    for (const message of [
      "Currently unavailable", "OUT_OF_STOCK", "Not available for shipping", "Sold out", "In stores only",
      "Pre-order", "BACK_ORDER", "Pickup only", "Coming soon", "Waiting room", "Invitation only", "Drawing",
    ]) {
      expect(read(l, { availability: { inStock: true, message } }).state, message).toBe("unverified");
    }
    expect(read(l, { availability: { inStock: true, message: ["In stock"] as unknown as string } }).state).toBe("unverified");
    expect(read(l, { seller: { name: [l.store] as unknown as string } }).state).toBe("unverified");
  });
});

describe("retailer-specific ordering restrictions", () => {
  it("checks the Walmart seller name, purchase channel, condition and drawing flags independently", () => {
    const data = offer(walmart).walmart!;
    expect(read(walmart, { seller: { name: "Reseller" } }).state).toBe("marketplace");
    for (const detail of [
      { onlineAvailable: false }, { condition: "Used" }, { preOrder: true }, { isDE: true }, { showDrawCTA: true },
    ])
      expect(read(walmart, { walmart: { ...data, ...detail } }).state).toBe("unverified");
    expect(read(walmart, { walmart: { ...data, usItemId: "other" } })).toEqual(empty);
    expect(read(walmart, { availability: { inStock: false } }).state).toBe("unverified");
    expect(read(walmart, { availability: { inStock: false }, walmart: { ...data, onlineAvailable: false } }).state).toBe("unavailable");
  });
  it("ignores the generic in-stock flag for an unsupported Amazon offer type or conflicting Buy Box", () => {
    const box = offer(amazon).buybox!;
    for (const availabilityType of ["AVAILABLE_DATE", "OUT_OF_STOCK", "PRE_ORDER", "INVITATION", "BACK_ORDER", "UNKNOWN"])
      expect(read(amazon, { buybox: { ...box, availabilityType } }).state).toBe("unverified");
    expect(read(amazon, { buybox: { ...box, availabilityMessage: "Sold out" } }).state).toBe("unverified");
    expect(read(amazon, { buybox: { ...box, availabilityType: undefined } }).state).toBe("available");
  });
  it("recognizes scarce new Amazon stock without admitting invitations, resellers or unavailable offers", () => {
    const buybox = { ...offer(amazon).buybox!, availabilityType: "IN_STOCK_SCARCE", availabilityMessage: "Only 1 left in stock - order soon." };
    expect(read(amazon, { buybox })).toEqual({ state: "available", price: 5999 });
    expect(read(amazon, { buybox, seller: { name: "Marketplace" } }).state).toBe("marketplace");
    for (const patch of [
      { condition: "USED" }, { inStock: false }, { availabilityMessage: "Sold out" },
      { availabilityMessage: "Available by invitation", condition: "HIGH_DEMAND_PRODUCTS" },
      { availabilityMessage: "Pre-order now" },
    ]) expect(read(amazon, { buybox: { ...buybox, ...patch } }).state).not.toBe("available");
  });
  it("blocks contradictory preorders as well as ordinary restocks", () => {
    for (const l of [amazon, walmart]) {
      const row = offer(l);
      if (l === amazon) row.buybox!.availabilityType = "PRE_ORDER";
      else row.walmart!.preOrder = true;
      expect(upcoming(l, row, now, now)?.kind).toBe("preorder");
      for (const message of ["Preorders closed", "SOLD_OUT", "Pickup only", "BACKORDERED", "Drawing only"]) {
        row.availability!.message = message;
        expect(upcoming(l, row, now, now), message).toBeUndefined();
        expect(vendor(l, row, now, now).state, message).not.toBe("available");
      }
    }
  });
});
