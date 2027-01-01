import { describe, expect, it } from "vitest";
import { allowance, calls, perCall, shape, spent, targetAnswer, targetRow } from "@/lib/backup/target";
import { listings } from "@/lib/pokemon/catalog";

const product = (over: Record<string, unknown> = {}) => ({
  requested_tcin: "85978609",
  tcin: "85978609",
  title: "A product",
  pricing: { price: 199.99, regular_price: 249.99, currency: "USD" },
  shipping: { status: "in_stock", is_available: true, services: [{ method: "standard" }] },
  store: null,
  is_sold_out: false,
  ...over,
});

describe("Target backup answers", () => {
  it("cuts one read into calls of at most thirty listings", () => {
    const tcins = Array.from({ length: 45 }, (_, i) => String(90000000 + i));
    const groups = calls(tcins);
    expect(groups.map((g) => g.length)).toEqual([perCall, 15]);
    expect(groups.flat()).toEqual(tcins);
    expect(calls([])).toEqual([]);
  });

  it("reads the online state and the price of one product", () => {
    expect(targetRow(product())).toEqual({
      tcin: "85978609",
      stock: "in",
      status: "in_stock",
      price: 199.99,
      soldOut: false,
    });
    const out = targetRow(product({ shipping: { status: "out_of_stock", is_available: false }, is_sold_out: true }));
    expect(out).toMatchObject({ stock: "out", status: "out_of_stock", soldOut: true });
  });

  it("keeps the asked number when the answer is about another one", () => {
    expect(targetRow(product({ requested_tcin: "11111111", tcin: "22222222" }))?.tcin).toBe("11111111");
    expect(targetRow(product({ requested_tcin: undefined }))?.tcin).toBe("85978609");
  });

  it("says unknown when the vendor states no shipping answer, and never guesses a price", () => {
    expect(targetRow(product({ shipping: null }))).toMatchObject({ stock: "unknown", status: "" });
    expect(targetRow(product({ shipping: { status: "in_stock" } }))?.stock).toBe("unknown");
    expect(targetRow(product({ pricing: { price: "199.99" } }))?.price).toBeUndefined();
    expect(targetRow(product({ pricing: { price: 0 } }))?.price).toBeUndefined();
    expect(targetRow({ title: "no number" })).toBeUndefined();
    expect(targetRow(null)).toBeUndefined();
  });

  it("reads a whole answer and counts what was not found", () => {
    const answer = targetAnswer({
      requested_count: 3,
      found_count: 2,
      not_found: ["3"],
      products: [product(), product({ requested_tcin: "2" }), 7],
    });
    expect(answer.rows.map((row) => row.tcin)).toEqual(["85978609", "2"]);
    expect(answer.missing).toBe(1);
    expect(targetAnswer("nothing")).toEqual({ rows: [], missing: 0 });
  });

  it("picks the allowance headers and the requests one call took", () => {
    const headers = new Headers({
      "Content-Type": "application/json",
      "X-RateLimit-Requests-Limit": "1000",
      "X-RateLimit-Requests-Remaining": "998",
    });
    const left = allowance(headers);
    expect(left).toEqual({ "x-ratelimit-requests-limit": "1000", "x-ratelimit-requests-remaining": "998" });
    expect(spent(left, { ...left, "x-ratelimit-requests-remaining": "997" })).toBe(1);
    expect(spent(left, { ...left, "x-ratelimit-requests-remaining": "983" })).toBe(15);
    expect(spent(left, {})).toBeUndefined();
    expect(spent({}, left)).toBeUndefined();
  });

  it("lists the keys of an answer", () => {
    const s = shape({ priced_at: null, products: [product()] });
    expect(s.top).toBe("priced_at,products");
    expect(s.shipping).toBe("status,is_available,services");
    expect(shape(undefined)).toEqual({ top: "-", product: "-", shipping: "-", pricing: "-" });
  });

  it("every Pokemon Target listing carries a number the vendor can be asked for", () => {
    const target = listings.filter((l) => l.store === "target");
    expect(target.length).toBeGreaterThan(20);
    for (const l of target) expect(l.sku).toMatch(/^\d{7,10}$/);
    expect(new Set(target.map((l) => l.sku)).size).toBe(target.length);
  });
});
