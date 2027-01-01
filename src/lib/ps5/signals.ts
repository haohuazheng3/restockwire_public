import { consoles, offers, shopNames, type Offer, type Route } from "./catalog";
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
  /** Set on a reading from the slower backup source: how long it stands as the baseline for the next one (ms). */
  life?: number;
};
export function reading(
  o: Offer,
  route: Route,
  observed: number,
  state: State = "unknown",
  price: number | null = null,
  seller: string | null = null,
  store = "",
): Reading {
  return { key: o.key, store, route, state, observed, price, seller };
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
export function rightEdition(o: Offer, title: unknown) {
  if (typeof title !== "string" || title.length > 300) return false;
  const t = title
    .toLowerCase()
    .replace(/[™®]/g, "")
    .replace(/[\s-]+/g, " ");
  if (
    !/\b(?:playstation ?5|ps5)\b/.test(t) ||
    !/\bconsole\b|\bdigital edition\b/.test(t) ||
    /\b(bundle|case|skin|faceplate|replacement|renewed|refurbished|pre ?owned|pre ?order|used|disc drive|open box|japan|controller|cover|empty|rent|accessories|reconditioned)\b/.test(
      t,
    )
  )
    return false;
  if (o.model === "pro") return /\bpro\b/.test(t) && !/\b(1 ?tb|825 ?gb)\b/.test(t);
  if (/\bpro\b|2 ?tb/.test(t)) return false;
  return o.model === "digital" ? /\bdigital\b/.test(t) && !/\b1 ?tb\b/.test(t) : !/\bdigital\b|825 ?gb/.test(t);
}
function cents(raw: unknown, iso: unknown) {
  if (
    iso !== "USD" ||
    (typeof raw !== "number" && typeof raw !== "string") ||
    !/^\d{1,4}(?:\.\d{1,2})?$/.test(String(raw))
  )
    return null;
  const n = Math.round(Number(raw) * 100);
  return n >= 10000 && n < 500000 ? n : null;
}
type DirectProduct = {
  code?: string;
  name?: string;
  validProductCode?: boolean;
  maxOrderQuantity?: number;
  purchasable?: boolean;
  stock?: { stockLevelStatus?: string };
  price?: { currencyIso?: string; value?: number };
};
export const sonyControl = "3005837";
const direct = offers.filter((x) => x.shop === "playstation-direct");
export const directURL =
  "https://api.direct.playstation.com/commercewebservices/ps-direct-us/users/anonymous/products/productList?fields=BASIC&productCodes=" +
  [...direct.map((x) => x.sku), sonyControl].join(",");
export function playstation(body: string, at: number): Reading[] {
  let rows: DirectProduct[] = [];
  try {
    const list = JSON.parse(body)?.products;
    if (Array.isArray(list) && list.length === direct.length + 1) rows = list;
  } catch {}
  const control = rows.filter((x) => x?.code === sonyControl);
  const ok =
    control.length === 1 &&
    control[0].validProductCode === true &&
    control[0].stock?.stockLevelStatus === "inStock" &&
    Number(control[0].maxOrderQuantity) > 0 &&
    control[0].purchasable === true;
  return direct.map((o) => {
    const result = reading(o, "shipping", at),
      matches = rows.filter((p) => p?.code === o.sku);
    if (!ok || matches.length !== 1) return result;
    const p = matches[0];
    if (p.validProductCode !== true || !rightEdition(o, p.name)) return result;
    const state = p.stock?.stockLevelStatus;
    const yes =
      state === "inStock" && p.purchasable === true && Number.isInteger(p.maxOrderQuantity) && p.maxOrderQuantity! > 0;
    const no = state === "outOfStock" && p.maxOrderQuantity === 0;
    if (!yes && !no) return result;
    // The BASIC catalog rounds to whole dollars. Do not turn a rounded value
    // into a precise observed sale price. Only notify against the RRP ceiling.
    const price = cents(p.price?.value, p.price?.currencyIso);
    if (yes && price === null) return result;
    return reading(o, "shipping", at, yes ? "available" : "sold-out", price, shopNames[o.shop]);
  });
}
export function priceCeiling(o: Offer, price: number | null) {
  if (price === null) return null;
  return o.shop === "playstation-direct" && price % 100 === 0 ? price + 99 : price;
}
type GameOffer = {
  sku?: string;
  price?: string;
  priceCurrency?: string;
  availability?: string;
  itemCondition?: string;
  seller?: { name?: string };
};
export function gameStop(o: Offer, html: string, at: number): Reading {
  const none = reading(o, "shipping", at);
  if (o.shop !== "gamestop") return none;
  const matching: GameOffer[] = [];
  for (const hit of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const obj = JSON.parse(hit[1]);
      for (const p of Array.isArray(obj) ? obj : [obj]) {
        if (!rightEdition(o, p?.name) || !Array.isArray(p?.offers)) continue;
        matching.push(
          ...p.offers.filter(
            (v: GameOffer) =>
              v?.sku === o.sku && v.itemCondition?.endsWith("/NewCondition") && v.seller?.name === "GameStop",
          ),
        );
      }
    } catch {
      continue;
    }
  }
  if (matching.length !== 1) return none;
  const row = matching[0],
    variants = html.replace(/&quot;|&#34;|&#x22;/gi, '"');
  const flags = [
    ...variants.matchAll(
      new RegExp(
        '"sku":"' + o.sku + '","available":(true|false),"storeAvailability":(?:true|false),"buyable":(true|false)',
        "g",
      ),
    ),
  ];
  if (flags.length !== 1 || flags[0][1] !== flags[0][2]) return none;
  const yes = row.availability?.endsWith("/InStock") && flags[0][1] === "true";
  const no = row.availability?.endsWith("/OutOfStock") && flags[0][1] === "false";
  const price = cents(row.price, row.priceCurrency);
  return (!yes && !no) || (yes && !price)
    ? none
    : reading(o, "shipping", at, yes ? "available" : "sold-out", price, "GameStop");
}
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
  target?: {
    tcin?: string;
    soldOut?: boolean;
    itemType?: string;
    shipping?: { status?: string };
    pickup?: { storeId?: string; storeName?: string; quantity?: number; status?: string };
  };
  walmart?: {
    usItemId?: string;
    parentId?: string;
    onlineAvailable?: boolean;
    thirdPartySeller?: boolean;
    condition?: string;
    preOrder?: boolean;
    isDE?: boolean;
    showDrawCTA?: boolean;
  };
  bestbuy?: { sku?: string; state?: string; purchasable?: boolean; condition?: string; seller?: Sales; brand?: string };
};
export function identity(o: Offer, r: ProductRow | undefined, start: number, end: number) {
  if (!r || r.status !== "ok" || r.id !== o.sku || !rightEdition(o, r.title) || typeof r.url !== "string") return false;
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
    case "target":
      return r.target?.tcin === o.sku && path.endsWith("/A-" + o.sku) && r.target?.itemType === "Video Game Consoles";
    case "walmart":
      return path.endsWith("/" + o.sku) && !!r.walmart && (!r.walmart.usItemId || r.walmart.usItemId === o.sku);
    case "amazon":
      return r.asin === o.sku && /\/(?:dp|gp\/product)\/([^/]+)/.exec(path)?.[1] === o.sku;
    case "best-buy":
      return (
        r.bestbuy?.sku === o.sku && path.split("/").pop() === o.url.split("/").pop() && r.bestbuy?.brand === "Sony"
      );
    default:
      return false;
  }
}
const shopSeller = (name: unknown) =>
  typeof name === "string" && name.trim() && name.length < 96 && !/[<>\u0000-\u001f]/.test(name) ? name.trim() : null;
export function provider(
  o: Offer,
  row: ProductRow | undefined,
  start: number,
  end: number,
  route: Route = "shipping",
  store = "",
): Reading {
  const none = reading(o, route, end, "unknown", null, null, store);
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
  const result = (state: State, who: string | null = shopNames[o.shop]) =>
    reading(o, route, end, state, price, who, store);
  if (o.shop === "target") {
    const local = route === "pickup",
      p = r.target?.pickup;
    if (local && (!store || String(p?.storeId) !== store)) return none;
    const state = local ? p?.status : r.target?.shipping?.status;
    if (seller && !/^target(?:\.com)?$/i.test(seller)) return result("marketplace", seller);
    if (state === "UNAVAILABLE") return result("unavailable");
    if (state === "OUT_OF_STOCK") return local && Number(p?.quantity) > 0 ? none : result("sold-out");
    if (
      stock !== true ||
      r.target?.soldOut === true ||
      !price ||
      !["IN_STOCK", "LIMITED_STOCK"].includes(state ?? "") ||
      (local && (!Number.isInteger(p?.quantity) || Number(p?.quantity) < 1)) ||
      (!local && /pickup only|in stores? only|cannot be shipped/i.test(text)) ||
      suspicious
    )
      return none;
    return result(state === "IN_STOCK" ? "available" : "low");
  }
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
  if (o.shop === "walmart") {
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
    // Amazon labels most restocks "Only N left in stock" (IN_STOCK_SCARCE): the same current offer.
    const scarce = ["IN_STOCK_SCARCE", "LIMITED_STOCK"].includes(b.availabilityType ?? "");
    // A dated Amazon.com offer ("In stock on <date>") takes the order at the listed price now and ships
    // later: buyable, so it counts (owner, 2026-12-30: six of these were read and none was sent).
    const dated = b.availabilityType === "AVAILABLE_DATE";
    if ((!seller && !shopSeller(merchant)) || (b.availabilityType !== "IN_STOCK" && !scarce && !dated)) return none;
    if (dated && stock !== true) return none;
    if (scarce) return stock === true && price && !suspicious ? result("low") : none;
  } else return none;
  if (stock === false) return result("sold-out");
  return stock === true && price && !suspicious ? result("available") : none;
}
export function warehouse(o: Offer, id: string, detail: string, at: number): Reading {
  return reading(
    o,
    "in-store",
    at,
    detail === "INSTOCK" ? "available" : detail === "LOWSTOCK" ? "low" : detail === "NOSTOCK" ? "sold-out" : "unknown",
    null,
    "Costco",
    id,
  );
}
export const listPrices = Object.fromEntries(Object.entries(consoles).map(([key, value]) => [key, value.msrp]));
