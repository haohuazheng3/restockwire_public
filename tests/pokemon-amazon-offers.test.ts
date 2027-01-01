import { describe, expect, it } from "vitest";
import { amazonCheckResults, parseAmazonOffers, type AmazonCandidate } from "@/lib/pokemon/amazonOffers";

const now = Date.UTC(2026, 11, 27, 2, 30);
const time = (delta = 0) => new Date(now + delta).toISOString();
const asin = "B0GR6Q72ND";
const other = "B0G3CY83L5";
const direct = {
  offerListingId: "opaque+id/==",
  seller: { id: "ATVPDKIKX0DER", name: "Amazon.com" },
  fulfillment: { isFba: true, fulfillerName: "Amazon.com" },
  isBuybox: false,
  price: 44.37,
  currency: "USD",
  priceDisplay: "$44.37",
  shipping: 0,
  condition: "new",
  availability: "Only 1 left in stock - order soon.",
};
const marketplace = {
  ...direct,
  offerListingId: "featured-id",
  seller: { name: "Marketplace", id: "OTHER" },
  isBuybox: true,
};
function envelope(...results: unknown[]) {
  return { platform: "amazon", marketplace: "us", results };
}
function item(...offers: unknown[]) {
  return {
    id: asin, asin, status: "ok", fetchedAt: time(), totalOffers: offers.length,
    buyboxOfferListingId: marketplace.offerListingId, offers,
  };
}
function read(row: unknown) {
  return parseAmazonOffers(envelope(row), [asin], now - 500, now + 500).get(asin)!;
}
const valid = item(marketplace, direct);
const checked = {
  asin, id: direct.offerListingId, offerListingId: direct.offerListingId,
  fetchedAt: time(1500), buyable: true, status: "ok",
};

describe("Amazon US new offers", () => {
  it("finds scarce direct stock behind the featured marketplace offer without mixing sellers or prices", () => {
    expect(read(item({ ...marketplace, price: 99.99 }, direct))).toMatchObject({
      state: "candidate", asin, price: 4437, observedCount: 2, isBuybox: false,
      offerListingId: direct.offerListingId, fetchedAt: now,
    });
    expect(read(item(marketplace))).toEqual({ state: "no_offer", observedCount: 1 });
    expect(read(item())).toEqual({ state: "no_offer", observedCount: 0 });
  });
  it("accepts a direct control with full USD cents, no delivery line and separately charged shipping", () => {
    const control = { ...direct, price: 13.7, priceDisplay: "$13.70", shipping: 6.99, availability: "In Stock", isBuybox: true };
    expect(read({ ...item(control), buyboxOfferListingId: direct.offerListingId }))
      .toMatchObject({ state: "candidate", price: 1370, isBuybox: true });
  });
  it("allows an omitted availability only with evidence of a near delivery date", () => {
    for (const delivery of ["FREE delivery Tomorrow", "FREE delivery Wednesday, January 6 . Details",
      "FREE delivery December 30 – January 2", "FREE delivery January 2nd to 4th", "FREE delivery January 2–5"]) {
      expect(read(item({ ...direct, availability: undefined, delivery })).state).toBe("candidate");
    }
    for (const delivery of [null, "FREE Shipping", "FREE delivery February 10", "December 28", "FREE delivery December 15",
      "FREE delivery December 30 - February 22", "FREE delivery Tomorrow through January 28", "FREE delivery January 4–2",
      "FREE delivery January 4–9", "FREE delivery January 4–unknown", "FREE delivery January 4 - 6 - 25",
      "FREE delivery January 2 with pre-order", "FREE delivery January 2, 2029", "Back-ordered. FREE delivery December 31"]) {
      expect(read(item({ ...direct, availability: undefined, delivery })).state).toBe("unverified");
    }
  });
  it("recognizes scarce stock punctuation but rejects future releases, restricted delivery and backorders", () => {
    for (const availability of ["Available to ship in 1-2 days", "Available to ship in 1 – 2 days."]) {
      expect(read({ ...item(marketplace, { ...direct, availability }), totalOffers: 33 }).state).toBe("candidate");
    }
    expect(read(item({ ...direct, availability: "Only 1 left in stock — order soon." })).state).toBe("candidate");
    for (const delivery of ["This item can’t be shipped to your selected delivery location.", "Cannot ship to your location",
      "Delivery is not possible to your selected location.", "FREE delivery Tomorrow for Prime members only",
      "This item will be released on March 22.", "pre‑order now"]) {
      expect(read(item({ ...direct, delivery })).state, delivery).toBe("unverified");
    }
    for (const patch of [{ availability: "Available to ship in 9 days" }, { preorder: true },
      { fulfillment: { isFba: "false", fulfillerName: "Amazon.com" } }]) {
      expect(read(item({ ...direct, ...patch })).state).toBe("unverified");
    }
  });
  it("excludes incomplete, contradictory or non-current offers even if a check could be buyable", () => {
    const patches = [
      { seller: { name: "Amazon.com" } }, { seller: { id: "OTHER", name: "Amazon.com" } },
      { seller: { id: direct.seller.id, name: "Amazon Warehouse" } }, { fulfillment: { isFba: true, fulfillerName: "Other" } },
      { offerListingId: " " }, { asin: other }, { condition: "used" }, { condition: "HIGH_DEMAND_PRODUCTS" },
      { currency: "CAD" }, { currency: undefined }, { price: 0 }, { price: "44.37" }, { price: 44.375, priceDisplay: undefined },
      { price: Infinity }, { priceDisplay: "$14.37" }, { availabilityType: "AVAILABLE_DATE" }, { inStock: false },
      { availability: "In stock on February 12" }, { availability: "Only 0 left in stock" }, { availability: "Available by invitation" },
      { availability: "This item will be released January 1" }, { availability: "Currently unavailable." },
      { delivery: "Pre-order now" }, { delivery: "Not available for shipping" }, { delivery: "Pickup only" },
      { delivery: "Available by invitation" }, { isBuybox: true }, { preOrder: true }, { delivery: {} },
    ];
    for (const patch of patches) {
      expect(read(item(marketplace, { ...direct, ...patch })).state, JSON.stringify(patch)).toBe("unverified");
    }
  });
  it("does not interpret truncated seller visibility as proof of no direct stock", () => {
    expect(read({ ...item(), totalOffers: undefined }).state).toBe("unverified");
    expect(read({ ...item(marketplace), totalOffers: undefined }).state).toBe("unverified");
    expect(read({ ...item(marketplace), totalOffers: 54 }).state).toBe("unverified");
    expect(read({ ...valid, totalOffers: 54 }).state).toBe("candidate");
    expect(read(item(direct, direct)).state).toBe("unverified");
    expect(read(item(direct, { ...direct, offerListingId: "second", price: 38.99 })).state).toBe("unverified");
  });
  it("keeps a distinct direct offer despite incomplete reseller data without trusting an incomplete negative result", () => {
    for (const merchants of [[marketplace, marketplace], [{ ...marketplace, seller: { id: "OTHER" } }],
      [{ ...marketplace, offerListingId: undefined }]]) {
      expect(read(item(...merchants)).state).toBe("unverified");
      expect(read(item(...merchants, direct)).state).toBe("candidate");
      expect(read(item(direct, ...merchants)).state).toBe("candidate");
    }
    const collision = { ...marketplace, offerListingId: direct.offerListingId };
    expect(read(item(direct, collision)).state).toBe("unverified");
    expect(read(item(collision, direct)).state).toBe("unverified");
    expect(read(item(direct, { ...marketplace, seller: {} })).state).toBe("unverified");
  });
  it("uses fresh results for the exact requested ASIN only and fails closed on ambiguous data", () => {
    const second = { ...valid, id: other, asin: other };
    const rows = parseAmazonOffers(envelope(second, valid, second), [asin, other], now, now + 500);
    expect(rows.get(asin)?.state).toBe("candidate");
    expect(rows.get(other)?.state).toBe("unknown");
    for (const payload of [null, {}, envelope(), envelope(second), envelope(valid, valid),
      { ...envelope(valid), platform: "walmart" }, { ...envelope(valid), marketplace: "ca" }]) {
      expect(parseAmazonOffers(payload, [asin], now, now).get(asin)?.state).toBe("unknown");
    }
    for (const patch of [{ id: other }, { status: "unavailable" }, { status: "not_found" }, { offers: null },
      { fetchedAt: "bad" }, { fetchedAt: time(-2000) }, { fetchedAt: time(2000) }]) {
      expect(read({ ...valid, ...patch }).state).toBe("unknown");
    }
    expect(parseAmazonOffers(envelope(valid), [asin], now, now + 21_000).get(asin)?.state).toBe("unknown");
  });
});

describe("Amazon exact offer check", () => {
  const candidate = read(valid) as AmazonCandidate;
  const verify = (...results: unknown[]) => amazonCheckResults(envelope(...results), [candidate], now + 1000, now + 11_800);
  it("requires a fresh affirmative result for the original literal ASIN and offer id", () => {
    expect(verify(checked).get(asin)).toBe(true);
    expect(verify({ ...checked, buyable: false }).get(asin)).toBe(false);
    for (const patch of [{ asin: other }, { id: "other" }, { offerListingId: "other" }, { buyable: "true" },
      { status: "unavailable" }, { fetchedAt: time() }, { fetchedAt: time(12_500) }]) {
      expect(verify({ ...checked, ...patch }).size).toBe(0);
    }
    expect(verify(checked, { ...checked, buyable: false }).size).toBe(0);
    expect(verify().size).toBe(0);
    expect(amazonCheckResults(envelope(checked), [candidate], now + 1000, now + 20_001).size).toBe(0);
  });
});
