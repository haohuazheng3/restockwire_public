/** US catalog. Never infer a console edition from the listing title alone. */
export const psBase = "https://restockwire.com";
export const psRoot = "/ps5";
export const psAccount = "/account/ps5";
export const usPrices =
  "https://blog.playstation.com/2026/03/27/new-price-changes-for-ps5-ps5-pro-and-playstation-portal-remote-player/";
export const driveGuide = "https://www.playstation.com/en-us/support/hardware/ps5-disc-drive-set-up/";
export const models = ["disc", "digital", "pro"] as const;
export type Model = (typeof models)[number];
export const consoles = {
  disc: {
    name: "PS5 Slim Disc",
    full: "PlayStation 5 Slim Disc Edition",
    slug: "ps5-slim-disc",
    capacity: "1 TB",
    drive: "Disc drive included",
    msrp: 64999,
    sku: "1000049888",
    path: "playstation5-console-1-tb",
    purpose: "Play physical PS5 games, borrow discs or use a library of supported PS4 discs without buying a drive.",
    check:
      "Look for the white 1 TB box and the drive bulge. A separate disc drive listing is an accessory, even if it shows the console.",
  },
  digital: {
    name: "PS5 Slim Digital",
    full: "PlayStation 5 Slim Digital Edition",
    slug: "ps5-slim-digital",
    capacity: "825 GB",
    drive: "Disc drive sold separately",
    msrp: 59999,
    sku: "1000049898",
    path: "playstation5-digital-edition-console-825-gb",
    purpose:
      "Spend less up front if you buy games through PlayStation Store. Your disc games need an added compatible drive.",
    check:
      "Match the 825 GB Digital Edition on the box. The earlier 1 TB Digital model can appear alongside it at a different price.",
  },
  pro: {
    name: "PS5 Pro",
    full: "PlayStation 5 Pro",
    slug: "ps5-pro",
    capacity: "2 TB",
    drive: "Disc drive sold separately",
    msrp: 89999,
    sku: "1000050805",
    path: "playstation5-pro-console",
    purpose:
      "Choose the larger SSD and enhanced graphics if your favorite games have PS5 Pro enhancements. Check each game before upgrading.",
    check:
      "Confirm the 2 TB Pro console with three black bands. Check the contents before paying extra for a drive, stand or controller.",
  },
} as const;
export const sellers = ["playstation-direct", "gamestop", "target", "amazon", "walmart", "best-buy", "costco"] as const;
export type Seller = (typeof sellers)[number];
export const shopNames: Record<Seller, string> = {
  "playstation-direct": "PlayStation Direct",
  gamestop: "GameStop",
  target: "Target",
  amazon: "Amazon",
  walmart: "Walmart",
  "best-buy": "Best Buy",
  costco: "Costco",
};
export const routes = ["shipping", "queue", "pickup", "in-store"] as const;
export type Route = (typeof routes)[number];
export const routeLabel: Record<Route, string> = {
  shipping: "Shipping",
  queue: "Online queue",
  pickup: "Store pickup",
  "in-store": "In-store",
};
export const prices = [5, 8] as const;
export type Plan = (typeof prices)[number];
export const planName = (usd: Plan) => (usd === 8 ? "Plus" : "Standard");
export const isPlan = (p: unknown): p is Plan => p === 5 || p === 8;
export const money = (cents: number) =>
  "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const label = (id: Model) => consoles[id].name + " " + consoles[id].capacity;
export const photo = (id: Model) => "/ps5/" + id + ".webp";
export const localRoute = (route: Route) => route === "pickup" || route === "in-store";
export const cadence: Record<Seller, { regular: number; paid: number }> = {
  "playstation-direct": { regular: 60, paid: 30 },
  gamestop: { regular: 30, paid: 15 },
  target: { regular: 30, paid: 5 },
  amazon: { regular: 30, paid: 10 },
  walmart: { regular: 60, paid: 15 },
  "best-buy": { regular: 30, paid: 10 },
  costco: { regular: 1200, paid: 1200 },
};
export function intervals(shop: Seller, route: Route) {
  if (route === "pickup") return { regular: 14400, paid: 60 };
  return cadence[shop];
}
// One statement of speed on every page and screen (the owner, 2026-12-30): the fastest member lane. No page prints
// the interval of one retailer or route; `intervals` only tells a page which options run faster for members.
// While the backup source answers for Amazon, member and regular reads share this pace (the owner, 2026-12-31).
export const amazonBackupSeconds = 60;
export const fastSeconds = Math.min(...Object.values(cadence).map((c) => c.paid));
export const fastChecksTag = "Checks as fast as " + fastSeconds + "s";
export const fastChecks = "as fast as every " + fastSeconds + " seconds";
export type Offer = {
  shop: Seller;
  model: Model;
  sku: string;
  url: string;
  key: string;
  paths: Route[];
  alternate: boolean;
};
function offer(
  shop: Seller,
  model: Model,
  sku: string,
  url: string,
  paths: Route[] = ["shipping"],
  alternate = false,
): Offer {
  return { shop, model, sku, url, key: shop + ":" + sku, paths, alternate };
}
const amazon = (model: Model, id: string, alt = false) =>
  offer("amazon", model, id, "https://www.amazon.com/dp/" + id, ["shipping"], alt);
const game = (m: Model, id: string, t: string) =>
  offer(
    "gamestop",
    m,
    id,
    "https://www.gamestop.com/consoles-hardware/playstation-5/consoles/products/" + t + "/" + id + ".html",
  );
const target = (m: Model, id: string) =>
  offer("target", m, id, "https://www.target.com/p/-/A-" + id, ["shipping", "pickup"]);
const walmart = (m: Model, id: string) => offer("walmart", m, id, "https://www.walmart.com/ip/" + id);
const best = (m: Model, id: string, slug: string) =>
  offer("best-buy", m, id, "https://www.bestbuy.com/product/" + slug, ["shipping", "queue"]);
const bundle = (m: Model, id: string, slug: string) =>
  offer("costco", m, id, "https://www.costco.com/p/-/" + slug, ["in-store"]);
export const offers: Offer[] = [
  ...models.map((m) =>
    offer(
      "playstation-direct",
      m,
      consoles[m].sku,
      "https://direct.playstation.com/en-us/buy-consoles/" + consoles[m].path,
    ),
  ),
  game("disc", "402379", "sony-playstation-5-slim-console-1tb-disc-edition"),
  game("digital", "434669", "sony-playstation-5-slim-console-digital-edition-825gb-ssd"),
  game("pro", "416188", "sony-playstation-5-pro-console-2tb"),
  target("disc", "90188801"),
  target("digital", "94961316"),
  target("pro", "93620188"),
  amazon("disc", "B0FRGTYSL5"),
  amazon("digital", "B0FRGMYJMG"),
  amazon("pro", "B0FTMY4YZ2"),
  amazon("disc", "B0CL61F39H", true),
  amazon("pro", "B0DGY63Z2H", true),
  walmart("disc", "17816601985"),
  walmart("digital", "17852302051"),
  walmart("pro", "18235967161"),
  best("disc", "6646419", "playstation-5-slim-console-1tb/JXHQ37TYLC"),
  best("digital", "6646420", "playstation-5-slim-digital-edition-console-825gb/JXHQ37TYYL"),
  best("pro", "6601524", "playstation-5-pro-console-playstation-5/JXHQ3CX294"),
  bundle("disc", "1792105", "sony-playstation-5-slim-disc-console-and-dualsense-controller-bundle/4000358804"),
  bundle("digital", "1791815", "sony-playstation-5-digital-slim-console-dualsense-controller-bundle/4000360868"),
  bundle("pro", "1793150", "sony-playstation-5-pro-console-bundle/4000352765"),
];
export const byKey = new Map(offers.map((o) => [o.key, o]));
export function item(shop: Seller, model: Model) {
  return offers.find((o) => o.shop === shop && o.model === model && !o.alternate)!;
}
export const offerName = (o: Offer) => label(o.model) + (o.shop === "costco" ? " bundle" : "");
export const targetKey = (o: Offer, r: Route, store = "") => [o.key, r, store].join(":");
export const placeKey = (shop: "target" | "costco", store: string) => shop + "-" + store;
export const shelfLife = (route: Route, shop: Seller, publicOnly = false) =>
  route === "in-store"
    ? 30 * 60_000
    : route === "pickup"
      ? publicOnly
        ? 5 * 3600_000
        : 180_000
      : Math.max(90_000, cadence[shop].regular * 3000);
