import { describe, expect, it } from "vitest";
import { cards, models, sellers, brands } from "@/lib/gpu/catalog";
import { byKey, lines, listed, offers, type Offer } from "@/lib/gpu/listings";
import {
  asusQuery,
  asusStore,
  cents,
  identity,
  itemDigits,
  provider,
  rightCard,
  zotacStore,
  zotacTiles,
  type ProductRow,
} from "@/lib/gpu/signals";

const now = Date.UTC(2026, 11, 30, 12);
const pick = (shop: string, model = "5090", test: (o: Offer) => boolean = () => true) => {
  const o = offers.find((x) => x.shop === shop && x.model === model && test(x));
  if (!o) throw new Error("no listing " + shop + " " + model);
  return o;
};
const title = (o: Offer) => o.name + " GeForce RTX " + o.model + " Graphics Card";
function row(o: Offer, patch: Partial<ProductRow> = {}): ProductRow {
  const base: ProductRow = {
    id: o.sku,
    status: "ok",
    title: title(o),
    url: o.url,
    fetchedAt: new Date(now - 1500).toISOString(),
    price: { amount: 2499.99, currency: "USD" },
    availability: { inStock: true, message: "In stock online" },
  };
  if (o.shop === "best-buy")
    base.bestbuy = {
      sku: o.sku,
      state: "available",
      purchasable: true,
      condition: "new",
      seller: { type: "1P", id: "bby", name: "Best Buy" },
    };
  if (o.shop === "newegg") base.newegg = { seller: null, delisted: false };
  if (o.shop === "amazon") {
    base.asin = o.sku;
    base.seller = { name: "Amazon.com" };
    base.buybox = { inStock: true, availabilityType: "IN_STOCK", condition: "NEW", seller: { name: "Amazon.com" } };
  }
  if (o.shop === "walmart") {
    base.seller = { name: "Walmart.com" };
    base.walmart = { usItemId: o.sku, onlineAvailable: true, thirdPartySeller: false, condition: "New" };
  }
  return { ...base, ...patch };
}
const read = (o: Offer, r: ProductRow | undefined, route: "shipping" | "queue" = "shipping") =>
  provider(o, r, now - 3000, now, route);

describe("graphics card catalogue", () => {
  it("lists every card at every retailer, each listing once, with a card name in its title", () => {
    for (const shop of sellers) for (const m of models) expect(listed(shop, m).length, shop + m).toBeGreaterThan(0);
    expect(new Set(offers.map((o) => o.key)).size).toBe(offers.length);
    expect(offers.length).toBeGreaterThan(280);
    for (const o of offers) {
      expect(byKey.get(o.key)).toBe(o);
      expect(o.name, o.key).toContain("RTX " + o.model);
      expect(o.name, o.key).not.toMatch(/\bTi\b|SUPER|Laptop|Desktop|XG Mobile|AI Box/i);
      expect(brands, o.key).toContain(o.brand);
      expect(o.url, o.key).toMatch(
        /^https:\/\/(www\.(bestbuy|newegg|amazon|walmart|zotacstore)\.com|eshop\.asus\.com)\//,
      );
      expect(o.paths, o.key).toEqual(o.shop === "best-buy" ? ["shipping", "queue"] : ["shipping"]);
      expect(
        lines.some((l) => l.slug === o.line),
        o.key,
      ).toBe(true);
    }
    // NVIDIA's own cards are tracked where they are sold: at Best Buy.
    expect(
      offers
        .filter((o) => o.founders)
        .every((o) => o.shop === "best-buy" || o.shop === "newegg" || o.shop === "amazon"),
    ).toBe(true);
    expect(models.every((m) => listed("best-buy", m).some((o) => o.founders))).toBe(true);
  });

  it("keeps NVIDIA's prices and a default limit above them", () => {
    expect(models.map((m) => cards[m].msrp)).toEqual([199900, 99900, 54900]);
    for (const m of models) expect(cards[m].capPercent).toBeGreaterThan(0);
  });
});

describe("the right card", () => {
  const o = pick("newegg", "5080", (x) => x.brand === "msi");
  it("accepts the chip and the maker, with or without marks and dashes", () => {
    expect(rightCard(o, "MSI Gaming Trio OC GeForce RTX 5080 16GB GDDR7")).toBe(true);
    expect(rightCard(o, "MSI GeForce RTX™ 5080 16G VENTUS 3X OC")).toBe(true);
    expect(rightCard(o, "MSI GeForce RTX-5080 Vanguard")).toBe(true);
  });
  it("refuses another chip, another maker, a PC, a part and a used card", () => {
    for (const t of [
      "MSI GeForce RTX 5080 Ti 16GB",
      "MSI GeForce RTX 5080 SUPER 24GB",
      "MSI GeForce RTX 5090 32GB",
      "MSI GeForce RTX 50800",
      "Gigabyte GeForce RTX 5080 Gaming OC",
      "MSI Aegis Gaming Desktop PC with GeForce RTX 5080",
      "MSI Raider 18 Laptop RTX 5080",
      "Water block for MSI GeForce RTX 5080",
      "MSI GeForce RTX 5080 Gaming Trio (Renewed)",
      "MSI GeForce RTX 5080 Open Box",
      "",
    ])
      expect(rightCard(o, t), t).toBe(false);
    expect(rightCard(o, undefined)).toBe(false);
    expect(
      rightCard(
        pick("best-buy", "5090", (x) => x.founders),
        "NVIDIA GeForce RTX 5090 32GB Founders Edition",
      ),
    ).toBe(true);
    expect(
      rightCard(
        pick("best-buy", "5090", (x) => x.founders),
        "NVIDIA GeForce RTX 5090 D Founders Edition",
      ),
    ).toBe(false);
  });
  it("reads prices between $300 and $20,000 in US dollars only", () => {
    expect(cents(5099.99)).toBe(509999);
    expect(cents("12999")).toBe(1299900);
    expect(cents(299.99)).toBeNull();
    expect(cents(20000)).toBeNull();
    expect(cents(999, "CAD")).toBeNull();
    expect(cents("1,999")).toBeNull();
    expect(cents(null)).toBeNull();
  });
});

describe("retailer rows", () => {
  it("reads a first-party listing in stock, sold out and from a marketplace seller at each retailer", () => {
    for (const shop of ["best-buy", "newegg", "amazon", "walmart"] as const) {
      const o = pick(shop);
      expect(read(o, row(o)), shop).toMatchObject({ state: "available", price: 249999, route: "shipping" });
      const out = read(
        o,
        row(o, {
          availability: { inStock: false, message: "Out of stock online" },
          ...(shop === "best-buy"
            ? { bestbuy: { ...row(o).bestbuy, state: "sold_out", purchasable: false } }
            : shop === "amazon"
              ? { buybox: { inStock: false, availabilityType: "OUT_OF_STOCK", condition: "NEW" } }
              : shop === "walmart"
                ? { walmart: { ...row(o).walmart, onlineAvailable: false } }
                : {}),
        }),
      );
      expect(out.state, shop).toBe("sold-out");
    }
    const n = pick("newegg");
    expect(read(n, row(n, { newegg: { seller: { name: "Some Shop" } } }))).toMatchObject({
      state: "marketplace",
      seller: "Some Shop",
    });
    expect(read(n, row(n, { newegg: { seller: null, delisted: true }, price: undefined })).state).toBe("unavailable");
    const b = pick("best-buy");
    expect(
      read(b, row(b, { bestbuy: { ...row(b).bestbuy, seller: { type: "3P", id: "x", name: "Some Shop" } } })).state,
    ).toBe("marketplace");
    const a = pick("amazon");
    expect(
      read(a, row(a, { seller: { name: "Some Shop" }, buybox: { ...row(a).buybox, seller: "Some Shop" } })).state,
    ).toBe("marketplace");
    expect(read(a, row(a, { buybox: { ...row(a).buybox, availabilityType: "IN_STOCK_SCARCE" } })).state).toBe("low");
    const w = pick("walmart");
    expect(
      read(w, row(w, { walmart: { ...row(w).walmart, thirdPartySeller: true }, seller: { name: "Some Shop" } })).state,
    ).toBe("marketplace");
  });

  it("never maps a stale, failed, wrong-card or priceless row to stock", () => {
    for (const shop of ["best-buy", "newegg", "amazon", "walmart"] as const) {
      const o = pick(shop);
      const other = offers.find((x) => x.shop === shop && x.model !== o.model)!;
      for (const bad of [
        undefined,
        row(o, { status: "error" }),
        row(o, { id: other.sku }),
        row(o, { title: title(other) }),
        row(o, { title: o.name + " RTX " + o.model + " Gaming Desktop PC" }),
        row(o, { fetchedAt: new Date(now - 60000).toISOString() }),
        row(o, { fetchedAt: new Date(now + 60000).toISOString() }),
        row(o, { fetchedAt: "soon" }),
        row(o, { url: "https://example.com/item" }),
        row(o, { price: undefined }),
        row(o, { price: { amount: 2499.99, currency: "CAD" } }),
        row(o, { price: { amount: 49.99, currency: "USD" } }),
        row(o, { availability: { inStock: true, message: "Pre-order now" } }),
      ])
        expect(read(o, bad).state, shop + " " + JSON.stringify(bad?.status ?? bad)).toBe("unknown");
    }
  });

  it("matches a Newegg row by its item number in either spelling", () => {
    const o = pick("newegg");
    expect(itemDigits(o.sku)).toHaveLength(8);
    expect(identity(o, row(o, { id: "N82E168" + itemDigits(o.sku) }), now - 3000, now)).toBe(true);
    expect(identity(o, row(o, { id: itemDigits(o.sku) }), now - 3000, now)).toBe(true);
    expect(identity(o, row(o, { id: "14-000-000" }), now - 3000, now)).toBe(false);
  });

  it("treats the Best Buy queue as its own route, never as stock to ship", () => {
    const o = pick("best-buy");
    const queue = row(o, {
      availability: { inStock: false },
      bestbuy: { ...row(o).bestbuy, state: "queue", purchasable: false },
    });
    expect(read(o, queue, "queue").state).toBe("open");
    expect(read(o, queue).state).toBe("unavailable");
    expect(read(o, row(o), "queue").state).toBe("closed");
    expect(read(pick("newegg"), row(pick("newegg")), "queue").state).toBe("unknown");
  });
});

describe("stores read directly", () => {
  it("reads the ASUS Store answer by SKU and refuses a wrong or missing item", () => {
    const goods = listed("asus-store");
    expect(JSON.parse(asusQuery(goods)).query).toContain(JSON.stringify(goods[0].sku));
    const item = (o: Offer, stock: string, value: number | null) => ({
      name: "ASUS " + o.name.replace("RTX", "GeForce RTX\u2122") + " 32GB GDDR7",
      sku: o.sku,
      stock_status: stock,
      price_range: { minimum_price: { final_price: { value, currency: "USD" } } },
    });
    const [a, b, c, d] = goods;
    const body = JSON.stringify({
      data: {
        products: {
          items: [item(a, "IN_STOCK", 5099.99), item(b, "OUT_OF_STOCK", 5499.99), item(c, "IN_STOCK", null)],
        },
      },
    });
    const out = asusStore(goods, body, now);
    expect(out[0]).toMatchObject({ key: a.key, state: "available", price: 509999, seller: "ASUS Store" });
    expect(out[1]).toMatchObject({ key: b.key, state: "sold-out" });
    expect(out[2].state).toBe("unknown");
    expect(out[goods.indexOf(d)].state).toBe("unknown");
    expect(asusStore(goods, "<html>blocked</html>", now).every((r) => r.state === "unknown")).toBe(true);
    expect(
      asusStore(goods, JSON.stringify({ errors: [{ message: "x" }], data: null }), now).every(
        (r) => r.state === "unknown",
      ),
    ).toBe(true);
    const wrong = JSON.stringify({
      data: { products: { items: [{ ...item(a, "IN_STOCK", 999), name: "ASUS ROG Strix Gaming Laptop RTX 5090" }] } },
    });
    expect(asusStore(goods, wrong, now)[0].state).toBe("unknown");
  });

  it("reads the Zotac Store tiles by product id and needs the whole category page", () => {
    const goods = listed("zotac-store");
    const tile = (id: string, name: string, price: string, stock: "in" | "out") =>
      `<li class="item product product-item"><div data-product-id="${id}"><a class="product-item-link" href="https://www.zotacstore.com/us/x">${name}</a>` +
      `<span data-price-amount="${price}" class="price-wrapper"></span>` +
      (stock === "in"
        ? `<button class="action tocart primary">Add to Cart</button>`
        : `<div class="stock unavailable"><span>Out of stock</span></div>`) +
      `</div></li>`;
    const filler = Array.from({ length: 5 }, (_, i) =>
      tile("9" + i, "ZOTAC GAMING GeForce RTX 5060 Twin Edge", "329.99", "in"),
    ).join("");
    const [a, b] = goods;
    const page = (extra: string) => `<ol class="products list">${filler}${extra}</ol>`;
    const html = page(
      tile(a.sku, "ZOTAC GAMING GeForce RTX " + a.model + " " + a.name.split("RTX " + a.model)[1], "5199.99", "in") +
        tile(b.sku, "ZOTAC GAMING GeForce RTX " + b.model + " AMP Extreme", "4999.99", "out"),
    );
    expect(zotacTiles(html)).toHaveLength(7);
    const out = zotacStore(goods, html, now);
    expect(out[0]).toMatchObject({ key: a.key, state: "available", price: 519999, seller: "Zotac Store" });
    expect(out[1]).toMatchObject({ key: b.key, state: "sold-out" });
    expect(out.slice(2).every((r) => r.state === "unknown")).toBe(true);
    // A page with only a few tiles is not the category page: nothing is read from it.
    expect(
      zotacStore(goods, `<ol>${tile(a.sku, "ZOTAC GAMING GeForce RTX " + a.model, "5199.99", "in")}</ol>`, now)[0]
        .state,
    ).toBe("unknown");
    // Another product under a listed id is refused.
    expect(zotacStore(goods, page(tile(a.sku, "ZOTAC ZBOX mini PC", "5199.99", "in")), now)[0].state).toBe("unknown");
  });
});
