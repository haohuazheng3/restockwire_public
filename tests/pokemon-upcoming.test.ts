import { describe, expect, it } from "vitest";
import { listings } from "@/lib/pokemon/catalog";
import { eventAllowed, eventId, walmartEventUrl, walmartListing } from "@/lib/pokemon/events";
import { vendor, type VendorRow } from "@/lib/pokemon/signals";
import { amazonInvitation, upcoming } from "@/lib/pokemon/upcoming";

const now = Date.UTC(2026, 11, 19);
const amazon = listings.find((l) => l.sku === "B0H78BB9TY")!;
const walmart = listings.find((l) => l.sku === "20640569221")!;
const common = {
  status: "ok",
  title: "Pokémon TCG: 30th Celebration Elite Trainer Box",
  fetchedAt: new Date(now).toISOString(),
  price: { amount: 59.99, currency: "USD" },
  availability: { inStock: true },
};
const preorder = {
  ...common,
  id: walmart.sku,
  seller: { name: "Walmart.com" },
  walmart: { preOrder: true, thirdPartySeller: false, condition: "New", onlineAvailable: true },
};
const amz = {
  ...common,
  id: amazon.sku,
  asin: amazon.sku,
  seller: { name: "Amazon.com" },
  buybox: { availabilityType: "PRE_ORDER", inStock: true, condition: "NEW" },
};
const invite = `<link rel="canonical" href="https://www.amazon.com/cards/dp/${amazon.sku}">
  <span id="productTitle">${common.title}</span>
  <div id="buybox">
    <div id="corePrice_feature_div" data-csa-c-asin="${amazon.sku}"><span class="a-offscreen">$116.87</span></div>
    <div id="hdp_notRequested_desktop" data-csa-c-asin="${amazon.sku}">
      <div id="availability"><span> Available by invitation </span></div>
      <div id="hdpInviteButton_feature_div" data-csa-c-asin="${amazon.sku}">
        <span id="hdp-invite-button"><span id="hdp-invite-button-announce"> Request invite </span></span>
      </div>
    </div>
    <div id="merchantInfoFeature_feature_div" data-csa-c-asin="${amazon.sku}">Shipper / Seller <span>Amazon.com</span></div>
  </div>`;
describe("retailer opportunities", () => {
  it("distinguishes an invitation from a retail offer and never uses an untrusted URL", () => {
    expect(amazonInvitation(amazon, invite)).toEqual({
      listing: amazon.key,
      kind: "invitation",
      url: amazon.url,
      startsAt: null,
      endsAt: null,
      price: 11687,
    });
    expect(amazonInvitation(amazon, invite.replace("$116.87", ""))?.price).toBeNull();
    for (const page of [
      invite.replace("Shipper / Seller", "Ships from"),
      invite.replace("Request invite", "Invite requested"),
      invite.replace("Available by invitation", "Currently unavailable."),
      invite.replace("Amazon.com", "CardsSeller"),
      invite.replace("/dp/" + amazon.sku, "/dp/XYZ"),
      invite.replace("hdp_notRequested_desktop", "other"),
      invite.replace("Elite Trainer Box", "Booster Bundle"),
      invite.replace('id="buybox"', 'id="recommendations"'),
    ])
      expect(amazonInvitation(amazon, page)).toBeUndefined();
  });
  it("accepts only first-party preorders, never a restock, and rejects stale readings", () => {
    expect(upcoming(walmart, preorder, now, now)).toMatchObject({ kind: "preorder", price: 5999 });
    expect(vendor(walmart, preorder, now, now).state).not.toBe("available");
    expect(upcoming(walmart, preorder, now, now + 30000)).toBeUndefined();
    for (const row of [
      { ...preorder, seller: { name: "Marketplace" } },
      { ...preorder, price: undefined },
      { ...preorder, availability: { inStock: false } },
      { ...preorder, availability: { inStock: true, message: "Drawing" } },
      ...[{ onlineAvailable: false }, { preOrder: false }, { thirdPartySeller: true }, { condition: "Used" }].map((w) => ({
        ...preorder,
        walmart: { ...preorder.walmart, ...w },
      })),
    ])
      expect(upcoming(walmart, row, now, now)).toBeUndefined();
  });
  it("requires explicit current Amazon availability, not a delivery date or invitation history", () => {
    expect(upcoming(amazon, amz, now, now)?.kind).toBe("preorder");
    expect(vendor(amazon, amz, now, now).state).not.toBe("available");
    for (const row of [
      { ...amz, seller: { name: "Marketplace" } },
      { ...amz, buybox: { ...amz.buybox, availabilityType: "BACK_ORDER" } },
      { ...amz, asin: "other" },
      { ...amz, title: "Different box" },
    ])
      expect(upcoming(amazon, row, now, now)).toBeUndefined();
    const v: VendorRow = {
      ...amz,
      availability: { inStock: false },
      buybox: { inStock: false, condition: "NEW", availabilityMessage: "Available by invitation" },
    };
    expect(upcoming(amazon, v, now, now)?.kind).toBe("invitation");
    expect(
      upcoming(amazon, { ...v, buybox: { ...v.buybox, availabilityMessage: "Invitation requests closed" } }, now, now),
    ).toBeUndefined();
  });
  it("rejects archived preorder rows for a discontinued listing, including undated rows", () => {
    const retired = { listing: "gamestop-449048", kind: "preorder", price: 8999,
      url: "https://www.gamestop.com/449048.html", startsAt: null, endsAt: null } as const;
    expect(eventAllowed(retired, "catalog", now)).toBe(false);
    expect(eventAllowed({ ...retired, releaseDate: "2027-01-15" }, "catalog", now)).toBe(false);
    const current = upcoming(amazon, amz, now, now)!;
    expect(eventAllowed(current, "catalog", now)).toBe(true);
    expect(eventAllowed({ ...current, releaseDate: "2027-01-15" }, "catalog", now)).toBe(false);
  });
  it.each(["Drawing", "Queue", "Waiting room", "Invitation", "Raffle"])(
    "keeps %s restrictions out of restocks and preorders",
    (message) => {
      const data = { ...preorder, availability: { inStock: true, message } };
      expect(upcoming(walmart, data, now, now)).toBeUndefined();
      expect(vendor(walmart, { ...data, walmart: { ...data.walmart, preOrder: false } }, now, now).state).toBe("unverified");
    },
  );
  it("does not infer promotional events from other sellers or queue pages", () => {
    for (const l of listings) {
      expect(amazonInvitation(l, "<title>Waiting room</title>")).toBeUndefined();
      expect(upcoming(l, undefined, now, now)).toBeUndefined();
    }
  });
});

describe("a dated Amazon.com offer", () => {
  const dated = { ...amz, buybox: { ...amz.buybox, availabilityType: "AVAILABLE_DATE" } };
  it("goes out as a preorder event of its own UTC day and never as current stock", () => {
    const e = upcoming(amazon, dated, now, now)!;
    expect(e.kind).toBe("preorder");
    expect(e.window).toBe("2026-12-19");
    expect(eventAllowed(e, "catalog", now)).toBe(true);
    expect(vendor(amazon, dated, now, now).state).not.toBe("available");
    expect(eventId(e)).toBe(amazon.key + ":preorder:dated-2026-12-19");
    const later = now + 86400000;
    const next = upcoming(amazon, { ...dated, fetchedAt: new Date(later).toISOString() }, later, later)!;
    expect(next.window).toBe("2026-12-20");
    expect(eventId(next)).not.toBe(eventId(e));
  });
  it("keeps a real preorder as one lasting event and a reseller's dated offer out", () => {
    expect(eventId(upcoming(amazon, amz, now, now)!)).toBe(amazon.key + ":preorder:ongoing");
    expect(upcoming(amazon, { ...dated, seller: { name: "Marketplace" } }, now, now)).toBeUndefined();
    expect(upcoming(amazon, { ...dated, price: undefined }, now, now)).toBeUndefined();
  });
});

describe("the Walmart drawing's own item numbers", () => {
  it("reads the Prismatic Evolutions ETB drawing item as the catalogue listing", () => {
    expect(walmartListing("18170913799")?.key).toBe("walmart-13816151308");
    expect(walmartEventUrl("drawing", "18170913799").endsWith("#item-18170913799")).toBe(true);
  });
  it("reads the Black Bolt Booster Bundle drawing item as the catalogue listing (2026-12-30)", () => {
    expect(walmartListing("21846565041")?.key).toBe("walmart-16484003729");
    expect(walmartEventUrl("drawing", "21846565041").endsWith("#item-21846565041")).toBe(true);
    // The Ascended Heroes Tin's drawing item is the catalogue item itself.
    expect(walmartListing("20497167347")?.key).toBe("walmart-20497167347");
  });
});
