import { cards, shopNames, type Brand, type Route } from "./catalog";
import type { Offer } from "./listings";

export const states = [
  "available",
  "sold-out",
  "marketplace",
  "closed",
  "unavailable",
  "open",
  "low",
  "unknown",
] as const;
export type State = (typeof states)[number];
export const positive = (s: State) => s === "available" || s === "low" || s === "open";
export type Reading = {
  key: string;
  route: Route;
  store: string;
  state: State;
  price: number | null;
  seller: string | null;
  observed: number;
};
export function reading(
  o: Offer,
  route: Route,
  observed: number,
  state: State = "unknown",
  price: number | null = null,
  seller: string | null = null,
): Reading {
  return { key: o.key, store: "", route, state, observed, price, seller };
}
export const canMonitor = (r: Reading) => r.state !== "unknown" && r.state !== "unavailable";
export function sameSignal(a: Reading, b: Reading) {
  return (
    a.key === b.key &&
    a.route === b.route &&
    a.store === b.store &&
    a.state === b.state &&
    a.price === b.price &&
    a.seller === b.seller
  );
}
const brandWords: Record<Brand, RegExp> = {
  asus: /\b(asus|rog|tuf|proart|prime)\b/,
  msi: /\bmsi\b/,
  gigabyte: /\b(gigabyte|aorus)\b/,
  pny: /\bpny\b/,
  zotac: /\bzotac\b/,
  nvidia: /\bfounders edition\b/,
};
const notACard =
  /\b(laptop|notebook|gaming pc|desktop pc|gaming desktop|desktop computer|prebuilt|pre built|water ?block|backplate|bracket|riser|renewed|refurbished|pre ?owned|used|open box|bundle|combo|egpu|xg mobile|ai box)\b/;
/** The title names this chip and this brand and is a card, not a PC, a part or a second-hand unit. */
export function rightCard(o: Offer, title: unknown) {
  if (typeof title !== "string" || title.length > 400) return false;
  const t = title
    .toLowerCase()
    .replace(/[™®]/g, "")
    .replace(/[\s-]+/g, " ");
  if (!new RegExp("\\brtx ?" + o.model + "\\b(?! ?(?:ti\\b|d\\b|super\\b))").test(t)) return false;
  return !notACard.test(t) && brandWords[o.brand].test(t);
}
export function cents(raw: unknown, iso: unknown = "USD") {
  if (
    iso !== "USD" ||
    (typeof raw !== "number" && typeof raw !== "string") ||
    !/^\d{1,5}(?:\.\d{1,2})?$/.test(String(raw))
  )
    return null;
  const n = Math.round(Number(raw) * 100);
  return n >= 30000 && n < 2000000 ? n : null;
}
const shopSeller = (name: unknown) =>
  typeof name === "string" && name.trim() && name.length < 96 && !/[<>\u0000-\u001f]/.test(name) ? name.trim() : null;

// --- ASUS Store: the storefront's own GraphQL endpoint, one request for every listed SKU.
export const asusEndpoint = "https://eshop.asus.com/us/graphql";
export function asusQuery(goods: Offer[]) {
  const skus = goods.map((o) => JSON.stringify(o.sku)).join(",");
  return JSON.stringify({
    query: `{products(filter:{sku:{in:[${skus}]}},pageSize:${Math.max(20, goods.length + 5)}){items{name sku stock_status price_range{minimum_price{final_price{value currency}}}}}}`,
  });
}
type AsusItem = {
  name?: string;
  sku?: string;
  stock_status?: string;
  price_range?: { minimum_price?: { final_price?: { value?: number; currency?: string } } };
};
export function asusItems(body: string): AsusItem[] | null {
  try {
    const d = JSON.parse(body);
    const items = d?.data?.products?.items;
    return !d?.errors && Array.isArray(items) ? items : null;
  } catch {
    return null;
  }
}
export function asusStore(goods: Offer[], body: string, at: number): Reading[] {
  const items = asusItems(body);
  return goods.map((o) => {
    const none = reading(o, "shipping", at);
    if (!items || !items.length || o.shop !== "asus-store") return none;
    const hits = items.filter((i) => typeof i?.sku === "string" && i.sku.toUpperCase() === o.sku);
    if (hits.length !== 1 || !rightCard(o, "asus " + hits[0].name)) return none;
    const final = hits[0].price_range?.minimum_price?.final_price;
    const price = cents(final?.value, final?.currency);
    if (hits[0].stock_status === "OUT_OF_STOCK")
      return reading(o, "shipping", at, "sold-out", price, shopNames[o.shop]);
    return hits[0].stock_status === "IN_STOCK" && price
      ? reading(o, "shipping", at, "available", price, shopNames[o.shop])
      : none;
  });
}

// --- Zotac Store: one category page lists every 50-series card with its stock box.
export const zotacPage = "https://www.zotacstore.com/us/graphics-cards/geforce-rtx-50-series?product_list_limit=36";
export type Tile = { id: string; name: string; price: number | null; cart: boolean; out: boolean };
const plain = (s: string) =>
  s
    .replace(/<[^>]+>/g, " ")
    .replace(/&trade;|&reg;|&#8482;|&#174;/gi, "")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
export function zotacTiles(html: string): Tile[] {
  return html
    .split(/<li[^>]*class="[^"]*\bproduct-item\b[^"]*"[^>]*>/)
    .slice(1)
    .flatMap((part) => {
      const a =
        /class="product-item-link"[^>]*href="[^"]+"[^>]*>([\s\S]*?)<\/a>/.exec(part) ??
        /href="[^"]+"[^>]*class="product-item-link"[^>]*>([\s\S]*?)<\/a>/.exec(part);
      const id = /data-product-id="(\d+)"/.exec(part)?.[1] ?? /product-price-(\d+)/.exec(part)?.[1];
      if (!a || !id) return [];
      return [
        {
          id,
          name: plain(a[1]),
          price: cents(/data-price-amount="(\d+(?:\.\d+)?)"/.exec(part)?.[1]),
          cart: /class="[^"]*\btocart\b/.test(part),
          out: /class="[^"]*\bstock unavailable\b/.test(part),
        },
      ];
    });
}
export function zotacStore(goods: Offer[], html: string, at: number): Reading[] {
  const tiles = zotacTiles(html);
  return goods.map((o) => {
    const none = reading(o, "shipping", at);
    if (tiles.length < 5 || o.shop !== "zotac-store") return none;
    const hits = tiles.filter((t) => t.id === o.sku);
    if (hits.length !== 1 || !rightCard(o, hits[0].name)) return none;
    const t = hits[0];
    if (t.out && !t.cart) return reading(o, "shipping", at, "sold-out", t.price, shopNames[o.shop]);
    return t.cart && !t.out && t.price ? reading(o, "shipping", at, "available", t.price, shopNames[o.shop]) : none;
  });
}

// --- Data provider rows (Best Buy, Newegg, Amazon, Walmart).
type Sales = { name?: string; id?: string; type?: string };
export type ProductRow = {
  id?: string;
  asin?: string;
  title?: string;
  status?: string;
  url?: string;
  fetchedAt?: string;
  price?: { amount?: number; currency?: string };
  availability?: { inStock?: boolean; message?: string };
  seller?: Sales;
  buybox?: {
    inStock?: boolean;
    availabilityType?: string;
    availabilityMessage?: string;
    condition?: string;
    seller?: Sales | string;
  };
  walmart?: {
    usItemId?: string;
    onlineAvailable?: boolean;
    thirdPartySeller?: boolean;
    condition?: string;
    preOrder?: boolean;
    isDE?: boolean;
    showDrawCTA?: boolean;
  };
  bestbuy?: { sku?: string; state?: string; purchasable?: boolean; condition?: string; seller?: Sales; brand?: string };
  newegg?: { seller?: Sales | null; brand?: string; delisted?: boolean; listPrice?: number };
};
export const itemDigits = (id: unknown) =>
  typeof id === "string" ? id.replace(/^N82E168/i, "").replace(/\D/g, "") : "";
export function sameItem(o: Offer, id: unknown) {
  return o.shop === "newegg" ? itemDigits(id) === itemDigits(o.sku) && itemDigits(id).length === 8 : id === o.sku;
}
export function identity(o: Offer, r: ProductRow | undefined, start: number, end: number) {
  if (!r || r.status !== "ok" || !sameItem(o, r.id) || !rightCard(o, r.title) || typeof r.url !== "string")
    return false;
  const time = Date.parse(r.fetchedAt ?? "");
  if (!Number.isFinite(time) || time < start - 250 || time > end + 250 || end - time > 20000) return false;
  let url: URL;
  try {
    url = new URL(r.url);
  } catch {
    return false;
  }
  const path = url.pathname.replace(/\/+$/, "");
  if (url.origin !== new URL(o.url).origin) return false;
  switch (o.shop) {
    case "best-buy":
      return r.bestbuy?.sku === o.sku;
    case "newegg":
      return !!r.newegg && typeof r.newegg === "object";
    case "amazon":
      return r.asin === o.sku && /\/(?:dp|gp\/product)\/([^/]+)/.exec(path)?.[1] === o.sku;
    case "walmart":
      return path.endsWith("/" + o.sku) && !!r.walmart && (!r.walmart.usItemId || r.walmart.usItemId === o.sku);
    default:
      return false;
  }
}
export function provider(
  o: Offer,
  row: ProductRow | undefined,
  start: number,
  end: number,
  route: Route = "shipping",
): Reading {
  const none = reading(o, route, end);
  if (!o.paths.includes(route) || !row || !identity(o, row, start, end)) return none;
  const r = row,
    price = cents(r.price?.amount, r.price?.currency);
  const seller = shopSeller(r.seller?.name),
    stock = r.availability?.inStock;
  const text = [r.availability?.message, r.buybox?.availabilityMessage].join(" ").replace(/[_-]/g, " ");
  const suspicious =
    /\b(draw|raffle|invite|invitation|pre ?order|back ?order|waiting room|queue|coming soon|unavailable|out of stock|sold out|cannot be shipped|not (?:yet )?available|no featured offers?)\b/i.test(
      text,
    );
  const result = (state: State, who: string | null = shopNames[o.shop]) => reading(o, route, end, state, price, who);
  if (o.shop === "best-buy") {
    const b = r.bestbuy;
    if (
      !b ||
      b.condition !== "new" ||
      b.seller?.type !== "1P" ||
      b.seller?.id !== "bby" ||
      b.seller?.name !== "Best Buy"
    )
      return b?.seller?.type === "3P" ? result("marketplace", shopSeller(b.seller.name)) : none;
    if (route === "queue") {
      if (b.state === "queue" && stock === false && price) return result("open");
      return ["available", "sold_out", "in_store_only", "coming_soon", "pre_order"].includes(b.state ?? "")
        ? result("closed")
        : none;
    }
    if (b.state === "sold_out" && b.purchasable === false && stock === false) return result("sold-out");
    if (["in_store_only", "coming_soon", "queue", "pre_order"].includes(b.state ?? "")) return result("unavailable");
    return b.state === "available" && b.purchasable === true && stock === true && price && !suspicious
      ? result("available")
      : none;
  }
  if (o.shop === "newegg") {
    const n = r.newegg!;
    if (n.delisted === true) return result("unavailable", null);
    // Newegg leaves its own seller field empty. A named seller is a marketplace shop.
    const third =
      (n.seller && shopSeller(n.seller.name)) || (seller && !/^newegg(?:\.com)?$/i.test(seller) ? seller : null);
    if (third) return result("marketplace", third);
    if (n.seller !== null && n.seller !== undefined) return none;
  } else if (o.shop === "walmart") {
    const w = r.walmart;
    if (!w || w.isDE || w.showDrawCTA || w.preOrder) return none;
    if (w.thirdPartySeller === true || (seller && !/^walmart(?:\.com)?$/i.test(seller)))
      return result("marketplace", seller);
    if (w.thirdPartySeller !== false || !seller || !/^new$/i.test(w.condition ?? "") || w.onlineAvailable !== stock)
      return none;
  } else if (o.shop === "amazon") {
    const b = r.buybox,
      merchant = typeof b?.seller === "string" ? b.seller : b?.seller?.name;
    if (!b || b.condition !== "NEW" || b.inStock !== stock) return none;
    if (stock === false && b.availabilityType === "OUT_OF_STOCK") return result("sold-out", null);
    if ([merchant, seller].some((x) => x && !/^amazon(?:\.com)?$/i.test(x.trim())))
      return result("marketplace", shopSeller(merchant) ?? seller);
    // "Only N left in stock" is the same current offer. A dated offer takes the order now and ships later.
    const scarce = ["IN_STOCK_SCARCE", "LIMITED_STOCK"].includes(b.availabilityType ?? "");
    const dated = b.availabilityType === "AVAILABLE_DATE";
    if ((!seller && !shopSeller(merchant)) || (b.availabilityType !== "IN_STOCK" && !scarce && !dated)) return none;
    if (dated && stock !== true) return none;
    if (scarce) return stock === true && price && !suspicious ? result("low") : none;
  } else return none;
  if (stock === false) return result("sold-out");
  return stock === true && price && !suspicious ? result("available") : none;
}
export const listPrices = Object.fromEntries(Object.entries(cards).map(([key, value]) => [key, value.msrp]));
