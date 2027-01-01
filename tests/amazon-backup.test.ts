import { afterEach, describe, expect, it } from "vitest";
import {
  amazonOffer,
  backupRow,
  needsOfferCheck,
  offersOf,
  productOf,
  stockLine,
  stretch,
  VendorSwitch,
  withOfferCheck,
  type BackupRow,
} from "@/lib/backup/amazon";
import { listings } from "@/lib/pokemon/catalog";
import { amazonRecoveryBatch } from "@/lib/pokemon/amazonRecovery";
import { amazonBackupMs, amazonWindowMs, setAmazonPace } from "@/lib/pokemon/cadence";
import { vendor, vendorProblem, type State, type Stock, type VendorRow } from "@/lib/pokemon/signals";
import { amazonBackupSeconds, item, offers } from "@/lib/ps5/catalog";
import { provider, reading, type ProductRow } from "@/lib/ps5/signals";
import { becameEligible } from "@/lib/ps5/store";

const now = Date.UTC(2026, 11, 31, 14);
const card = listings.find((l) => l.store === "amazon")!;
const console5 = item("amazon", "pro");

// What the backup returns for one product page, as its documentation lists the fields.
const page = (asin: string, title: string, more: Record<string, unknown> = {}) => ({
  success: true,
  data: {
    asin,
    title,
    price: 49.99,
    currency: "USD",
    availability: "In Stock",
    condition: "new",
    sold_by: "Amazon.com",
    seller_id: "ATVPDKIKX0DER",
    ...more,
  },
});
const pokemon = (more: Record<string, unknown> = {}, status = 200) => {
  const row = backupRow(card.sku, status, page(card.sku, card.product.title, more), now) as VendorRow;
  return { row, reading: vendor(card, row, now - 4000, now) };
};
const ps5 = (more: Record<string, unknown> = {}) =>
  provider(
    console5,
    backupRow(
      console5.sku,
      200,
      page(console5.sku, "PlayStation 5 Pro Console", { price: 899.99, ...more }),
      now,
    ) as ProductRow,
    now - 4000,
    now,
  );

describe("Amazon backup source", () => {
  it("reads Amazon's availability line and leaves unknown lines unanswered", () => {
    expect(stockLine("In Stock")).toEqual({ inStock: true, type: "IN_STOCK" });
    expect(stockLine(" in stock. ")).toEqual({ inStock: true, type: "IN_STOCK" });
    expect(stockLine("Only 3 left in stock - order soon.")).toEqual({ inStock: true, type: "IN_STOCK_SCARCE" });
    expect(stockLine("In stock on January 9, 2027")).toEqual({ inStock: true, type: "AVAILABLE_DATE" });
    expect(stockLine("Currently unavailable.")).toEqual({ inStock: false, type: "OUT_OF_STOCK" });
    expect(stockLine("Temporarily out of stock.")).toEqual({ inStock: false, type: "OUT_OF_STOCK" });
    expect(stockLine("Available from these sellers.")).toEqual({ inStock: false, type: "OUT_OF_STOCK" });
    expect(stockLine("Available by invitation")).toEqual({ inStock: false, type: "INVITATION" });
    expect(stockLine("No featured offers available")).toEqual({ inStock: false, type: "OUT_OF_STOCK" });
    expect(stockLine("Usually ships within 7 to 8 days")).toEqual({ inStock: true, type: "AVAILABLE_DATE" });
    for (const line of ["", "Pre-order now", "In stock, maybe", null, 7]) expect(stockLine(line)).toBeUndefined();
  });

  it("finds the product record wherever the answer keeps it", () => {
    const p = { asin: "B0TEST0001" };
    for (const body of [p, { data: p }, { product: p }, { data: { product: p } }]) expect(productOf(body)).toBe(p);
    for (const body of [null, "x", {}, { data: {} }, { success: false, error: "x" }])
      expect(productOf(body)).toBeUndefined();
  });

  it("gives the Pokémon rules a row they accept, and only Amazon's own in-stock offer reads available", () => {
    const { row, reading } = pokemon();
    expect(vendorProblem(card, row, now - 4000, now)).toBeUndefined();
    expect(reading).toMatchObject({ state: "available", price: 4999 });
    expect(pokemon({ availability: "Only 2 left in stock - order soon." }).reading.state).toBe("available");
    expect(pokemon({ sold_by: "Card Shop LLC", seller_id: "A1EXAMPLE" }).reading.state).toBe("marketplace");
    expect(pokemon({ sold_by: "Amazon.com Services LLC" }).reading.state).toBe("available");
    expect(pokemon({ sold_by: "Amazon Resale", seller_id: "A2EXAMPLE" }).reading.state).toBe("marketplace");
    // A used item in the featured spot means no new offer holds it: the main vendor's "no offer".
    expect(pokemon({ condition: "used" }).reading.state).toBe("no_offer");
    expect((pokemon({ condition: "used" }).row as BackupRow).featured).toBe("used");
    expect(pokemon({ condition: "used" }).row.price).toBeUndefined();
    expect(pokemon({ condition: undefined, condition_text: "Buy New" }).reading.state).toBe("available");
    // The backup names a grade only for a used or renewed offer.
    expect(pokemon({ condition: undefined }).reading.state).toBe("available");
    expect(pokemon({ condition: undefined, condition_text: "Used - Like New" }).reading.state).toBe("no_offer");
    expect(pokemon({ condition: undefined, sold_by: "Card Shop LLC", seller_id: "A1EXAMPLE" }).reading.state).toBe(
      "marketplace",
    );
    expect(
      pokemon({ availability: "No featured offers available", price: null, sold_by: null, seller_id: null }).reading
        .state,
    ).toBe("no_offer");
    expect(pokemon({ availability: "Usually ships within 7 to 8 days" }).reading.state).toBe("unverified");
    expect(pokemon({ sold_by: undefined, seller_id: undefined }).reading.state).toBe("unverified");
    expect(
      pokemon({ availability: "Currently unavailable.", price: null, sold_by: null, seller_id: null }).reading.state,
    ).toBe("no_offer");
    expect(pokemon({ availability: "Available by invitation" }).reading.state).toBe("invitation");
    expect(pokemon({ availability: "In stock on January 9, 2027" }).reading.state).toBe("unverified");
  });

  it("never turns an unread, unknown or mismatched answer into stock", () => {
    for (const more of [
      { availability: "Pre-order now" },
      { availability: "Arriving soon" },
      { availability: undefined },
      { asin: "B0OTHER001" },
      { title: "Some other product" },
    ])
      expect(pokemon(more).reading.state).toBe("unknown");
    expect(pokemon({}, 502).row).toEqual({ id: card.sku, status: "unavailable" });
    expect(pokemon({}, 502).reading.state).toBe("unknown");
    expect(pokemon({}, 404).row.status).toBe("not_found");
    expect(vendorProblem(card, pokemon({}, 404).row, now - 4000, now)).toBe("not_found");
    expect(backupRow(card.sku, 200, { success: false, error: "x" }, now).status).toBe("unavailable");
    // An answer older than the rules allow is not a reading.
    const late = backupRow(card.sku, 200, page(card.sku, card.product.title), now - 30_000) as VendorRow;
    expect(vendor(card, late, now - 40_000, now).state).toBe("unknown");
  });

  it("gives the PS5 rules the same row", () => {
    expect(offers.filter((o) => o.shop === "amazon").length).toBeGreaterThan(0);
    expect(ps5()).toMatchObject({ state: "available", price: 89999 });
    expect(ps5({ availability: "Only 4 left in stock - order soon." }).state).toBe("low");
    expect(ps5({ availability: "In stock on January 9, 2027" }).state).toBe("available");
    expect(ps5({ availability: "Currently unavailable.", price: null, sold_by: null, seller_id: null }).state).toBe(
      "sold-out",
    );
    expect(ps5({ sold_by: "Game Reseller", seller_id: "A1EXAMPLE" }).state).toBe("marketplace");
    expect(ps5({ condition: undefined, sold_by: "Game Reseller", seller_id: "A1EXAMPLE" }).state).toBe("marketplace");
    expect(ps5({ condition: undefined }).state).toBe("available");
    expect(ps5({ availability: "Usually ships within 7 to 8 days" }).state).toBe("available");
    expect(
      ps5({ availability: "No featured offers available", price: null, sold_by: null, seller_id: null }).state,
    ).toBe("sold-out");
    for (const more of [{ availability: "Pre-order now" }, { asin: "B0OTHER001" }])
      expect(ps5(more).state).toBe("unknown");
    // Seen on 31 December 2026: a reseller's used console held the featured spot for hours and the
    // page's Amazon row had no state. It reads sold out, with no price and no seller carried over.
    expect(ps5({ condition: "renewed" })).toMatchObject({ state: "sold-out", price: null });
    expect(
      ps5({ condition: "used", availability: "Only 4 left in stock - order soon.", sold_by: "Game Reseller" }),
    ).toMatchObject({ state: "sold-out", price: null });
  });
});

// What the backup returns for the list of every seller's offers, as its documentation lists the fields.
const offer = (more: Record<string, unknown> = {}) => ({
  buy_box: true,
  condition: "new",
  condition_label: "New",
  price: 899.99,
  shipping: 0,
  currency: "USD",
  delivery: "Tomorrow, January 1",
  ships_from: "Amazon.com",
  seller_name: "Amazon.com",
  seller_id: "ATVPDKIKX0DER",
  sold_by_amazon: true,
  fulfilled_by_amazon: true,
  max_quantity: 2,
  ...more,
});
const reseller = offer({
  buy_box: false,
  price: 1049,
  seller_name: "Game Reseller",
  seller_id: "A1EXAMPLE",
  sold_by_amazon: false,
  ships_from: "Game Reseller",
});
const list = (offers: unknown[], more: Record<string, unknown> = {}) => ({
  success: true,
  data: { asin: console5.sku, total_offers: offers.length, next_page: null, offers, ...more },
});

describe("The offer check that stands in for the purchase check", () => {
  const row = (more: Record<string, unknown> = {}) =>
    backupRow(
      console5.sku,
      200,
      page(console5.sku, "PlayStation 5 Pro Console", {
        price: 899.99,
        availability: "Only 2 left in stock - order soon.",
        condition: null,
        ...more,
      }),
      now,
    );
  const read = (r: BackupRow) => provider(console5, r as ProductRow, now - 4000, now + 9000);

  it("is asked only when the product page shows Amazon's own new offer in stock", () => {
    expect(needsOfferCheck(row())).toBe(true);
    expect(needsOfferCheck(row({ price: null }))).toBe(true);
    expect(needsOfferCheck(row({ availability: "In stock on January 9, 2027" }))).toBe(true);
    expect(needsOfferCheck(row({ sold_by: "Game Reseller", seller_id: "A1EXAMPLE" }))).toBe(false);
    expect(needsOfferCheck(row({ condition: "used" }))).toBe(false);
    expect(
      needsOfferCheck(
        row({ availability: "No featured offers available", price: null, sold_by: null, seller_id: null }),
      ),
    ).toBe(false);
    expect(needsOfferCheck({ id: console5.sku, status: "unavailable" })).toBe(false);
  });

  it("finds the offers wherever the answer keeps them", () => {
    expect(offersOf(list([offer()]))).toHaveLength(1);
    expect(offersOf({ offers: [offer(), reseller] })).toHaveLength(2);
    expect(offersOf({ success: true, data: [offer()] })).toHaveLength(1);
    expect(offersOf({ success: false, data: { offers: [offer()] } })).toBeUndefined();
    expect(offersOf({ success: true, data: { total_offers: 0 } })).toBeUndefined();
    expect(offersOf(null)).toBeUndefined();
  });

  it("confirms an offer sold by Amazon.com that is new, priced and can be put in the cart", () => {
    expect(amazonOffer(console5.sku, 200, list([reseller, offer()]))).toEqual({
      state: "confirmed",
      price: 899.99,
      left: 2,
    });
    // The seller ID alone names Amazon.com when the flag is missing.
    expect(amazonOffer(console5.sku, 200, list([offer({ sold_by_amazon: undefined })])).state).toBe("confirmed");
    expect(amazonOffer(console5.sku, 200, list([offer({ max_quantity: undefined })]))).toEqual({
      state: "confirmed",
      price: 899.99,
      left: undefined,
    });
  });

  it("says Amazon does not offer it when the list holds other sellers only, or an offer nobody can order", () => {
    for (const offers of [
      [reseller],
      [reseller, offer({ condition: "used", condition_label: "Used - Like New" })],
      [offer({ price: null })],
      [offer({ price: 0 })],
      [offer({ currency: "CAD" })],
      [offer({ max_quantity: 0 })],
      [offer({ max_quantity: "2" })],
      [offer({ sold_by_amazon: false, seller_id: "A1EXAMPLE" })],
    ])
      expect(amazonOffer(console5.sku, 200, list(offers)).state, JSON.stringify(offers[0])).toBe("not_offered");
  });

  it("treats a list that did not load as unread, never as an answer", () => {
    expect(amazonOffer(console5.sku, 200, list([])).state).toBe("unread");
    expect(amazonOffer(console5.sku, 200, null).state).toBe("unread");
    expect(amazonOffer(console5.sku, 200, { success: false, error: "timeout" }).state).toBe("unread");
    expect(amazonOffer(console5.sku, 500, list([offer()])).state).toBe("unread");
    expect(amazonOffer(console5.sku, 200, list([offer()], { asin: "B0OTHER001" })).state).toBe("unread");
  });

  it("a confirmed offer alerts at the price an order is taken at, in both sections", () => {
    const confirmed = withOfferCheck(row(), { state: "confirmed", price: 899.99, left: 2 }, now + 9000);
    expect(confirmed).toMatchObject({ offerCheck: "confirmed", fetchedAt: new Date(now + 9000).toISOString() });
    expect(read(confirmed)).toMatchObject({ state: "low", price: 89999 });
    const cardRow = withOfferCheck(
      backupRow(card.sku, 200, page(card.sku, card.product.title), now),
      { state: "confirmed", price: 49.99 },
      now + 9000,
    ) as VendorRow;
    expect(vendor(card, cardRow, now - 4000, now + 9000)).toMatchObject({ state: "available", price: 4999 });
  });

  it("fills in the price the product page left out (three PS5 restocks on 31 December 2026 had none)", () => {
    const bare = row({ price: null });
    expect(read({ ...bare, fetchedAt: new Date(now + 9000).toISOString() }).state).toBe("unknown");
    expect(read(withOfferCheck(bare, { state: "confirmed", price: 549.99, left: 4 }, now + 9000))).toMatchObject({
      state: "low",
      price: 54999,
    });
  });

  it("an offer Amazon does not list is no stock in either section, and the row keeps what the page said", () => {
    const refused = withOfferCheck(row(), { state: "not_offered" }, now + 9000);
    expect(refused).toMatchObject({
      offerCheck: "not_offered",
      price: { amount: 899.99 },
      buybox: { availabilityType: "NOT_OFFERED", availabilityMessage: "Only 2 left in stock - order soon." },
    });
    expect(read(refused).state).toBe("unknown");
    const cardRow = withOfferCheck(
      backupRow(card.sku, 200, page(card.sku, card.product.title), now),
      { state: "not_offered" },
      now + 9000,
    );
    expect(vendor(card, cardRow as VendorRow, now - 4000, now + 9000).state).toBe("unverified");
  });

  it("an unread list changes nothing: the two looks at the product page still decide", () => {
    const same = withOfferCheck(row(), { state: "unread" }, now + 9000);
    expect(same).toMatchObject({ offerCheck: "unread", buybox: { availabilityType: "IN_STOCK_SCARCE" } });
    expect(read(same)).toMatchObject({ state: "low", price: 89999 });
  });
});

describe("Switching between the main vendor and the backup", () => {
  it("starts the backup only after the main vendor has answered nothing for three minutes", () => {
    const s = new VendorSwitch();
    expect(s.main(false, 0)).toBe(false);
    expect(s.main(false, 60_000)).toBe(false);
    // Three failures, but not yet three minutes.
    expect(s.main(false, 120_000)).toBe(false);
    expect(s.on).toBe(false);
    expect(s.main(false, 180_000)).toBe(true);
    expect(s.on).toBe(true);
    // Already on: further batches change nothing.
    expect(s.main(false, 200_000)).toBe(false);
    expect(s.main(true, 210_000)).toBe(false);
    expect(s.on).toBe(true);
  });

  it("one good answer in between starts the count again", () => {
    const s = new VendorSwitch();
    s.main(false, 0);
    s.main(false, 100_000);
    s.main(true, 150_000);
    expect(s.main(false, 200_000)).toBe(false);
    expect(s.main(false, 260_000)).toBe(false);
    expect(s.main(false, 370_000)).toBe(false);
    expect(s.main(false, 380_000)).toBe(true);
  });

  it("goes back to the main vendor after three good probes in a row, and can start again later", () => {
    const s = new VendorSwitch();
    expect(s.probe(true)).toBe(false);
    for (const at of [0, 90_000, 180_000]) s.main(false, at);
    expect(s.on).toBe(true);
    expect(s.probe(true)).toBe(false);
    expect(s.probe(true)).toBe(false);
    expect(s.probe(false)).toBe(false);
    expect(s.probe(true)).toBe(false);
    expect(s.probe(true)).toBe(false);
    expect(s.on).toBe(true);
    expect(s.probe(true)).toBe(true);
    expect(s.on).toBe(false);
    // A new gap needs its own three minutes.
    expect(s.main(false, 500_000)).toBe(false);
    expect(s.main(false, 560_000)).toBe(false);
    expect(s.main(false, 690_000)).toBe(true);
  });

  it("keeps the owner's backup pace, and slows every lane alike when the daily allowance is too small", () => {
    expect(amazonBackupMs).toBe(150_000);
    expect(amazonBackupSeconds).toBe(60);
    const perDay = (35 * 86_400_000) / amazonBackupMs + (5 * 86_400) / amazonBackupSeconds;
    expect(perDay).toBe(27_360);
    expect(stretch(perDay, 100_000)).toBe(1);
    expect(stretch(perDay, 10_000)).toBeCloseTo(3.04, 2);
    expect(stretch(perDay, 0)).toBe(1);
  });
});

describe("Alert rules at the backup's pace", () => {
  afterEach(() => setAmazonPace());

  const replay = (key: string) => {
    let prev: Stock | undefined;
    return (seconds: number, state: State) => {
      const at = new Date(now + seconds * 1000);
      const batch = amazonRecoveryBatch();
      const price = state === "available" ? 4999 : null;
      const next = batch.check("member", key, prev, { state, price }, at);
      batch.commit();
      prev = {
        listing: key,
        state: next.state,
        price,
        candidate: state,
        streak: next.streak,
        checked_at: at,
        last_restock: null,
      };
      return next.alert;
    };
  };

  it("a card restock still alerts when Amazon is read every 2.5 minutes, or slower", () => {
    for (const pace of [150, 456]) {
      setAmazonPace(pace * 1000);
      const step = replay("backup" + pace);
      expect(step(0, "no_offer")).toBe(false);
      expect(step(pace, "no_offer")).toBe(false);
      // The first positive read alerts nobody. The second look, seconds later, confirms it.
      expect(step(2 * pace, "available")).toBe(false);
      expect(step(2 * pace + 12, "available")).toBe(true);
      // The same stock on the next round is not a new restock.
      expect(step(3 * pace, "available")).toBe(false);
    }
  });

  it("the 90-second rule is back as soon as the backup steps aside", () => {
    setAmazonPace(150_000);
    expect(amazonWindowMs()).toBe(360_000);
    setAmazonPace();
    expect(amazonWindowMs()).toBe(90_000);
    // At the main vendor's rule, reads 150 seconds apart never confirm a baseline, so nothing alerts.
    const step = replay("main");
    step(0, "no_offer");
    step(150, "no_offer");
    step(300, "available");
    expect(step(312, "available")).toBe(false);
  });

  it("a PS5 restock still alerts when the sold-out reading before it is one backup read old", () => {
    const old = reading(console5, "shipping", now - 182_000, "sold-out", null, "Amazon.com", "");
    const fresh = reading(console5, "shipping", now, "available", 89999, "Amazon.com", "");
    expect(becameEligible(fresh, old)).toBe(false);
    expect(becameEligible(fresh, { ...old, life: 546_000 })).toBe(true);
    expect(becameEligible(fresh, { ...old, observed: now - 600_000, life: 546_000 })).toBe(false);
  });
});
