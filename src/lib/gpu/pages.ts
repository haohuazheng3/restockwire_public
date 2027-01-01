import {
  type Brand,
  type Model,
  type Route,
  type Seller,
  brandNames,
  brands,
  cards,
  gpuRoot,
  models,
  routeLabel,
  sellers,
  shopNames,
} from "./catalog";
import { type Line, lineBySlug, lines, offers } from "./listings";
import {
  brandPath,
  brandRoot,
  brandShopPath,
  cardBrandPath,
  cardBrandShopPath,
  cardPath,
  catalogPath,
  compareModels,
  compareRoot,
  compareShops,
  helpRoot,
  historyPath,
  historyRoot,
  linePath,
  lineShopPath,
  listingPath,
  methodPath,
  pricePath,
  priceRoot,
  pricing,
  retailPath,
  retailerPath,
  routeRoot,
  offerSlug,
  skuPath,
  us,
} from "./paths";

export const topics = {
  "how-alerts-work": "How do graphics card restock alerts work?",
  "price-limits": "How do I set a price limit for a graphics card alert?",
  "over-msrp": "Why do graphics cards sell over NVIDIA’s price?",
  "founders-edition": "Where can I buy an NVIDIA Founders Edition card?",
  "best-buy-queue": "How does the Best Buy graphics card queue work?",
  "tracked-retailers": "Which retailers does RestockWire check for graphics cards?",
  "marketplace-sellers": "Who actually sells the graphics card in a marketplace offer?",
  "stock-checks": "How often does RestockWire check graphics card stock?",
  "phone-push": "How do I set up graphics card Phone Push?",
  membership: "How do I change or cancel graphics card alerts?",
};
export type Topic = keyof typeof topics;
export type Kind =
  | "live"
  | "country"
  | "catalog"
  | "retailers"
  | "brands"
  | "route-index"
  | "model"
  | "seller"
  | "brand"
  | "method"
  | "offer"
  | "card-brand"
  | "line"
  | "history"
  | "prices"
  | "compare"
  | "guides"
  | "guide"
  | "pricing";
export type PageSpec = {
  path: string;
  kind: Kind;
  title: string;
  heading: string;
  model?: Model;
  seller?: Seller;
  route?: Route;
  brand?: Brand;
  line?: string;
  /** One exact listing, by the retailer's own number. The page is a line page narrowed to that listing. */
  sku?: string;
  otherModel?: Model;
  otherSeller?: Seller;
  topic?: Topic;
};
type PageOptions = Partial<Omit<PageSpec, "path" | "kind" | "title" | "heading">>;

/** A list in a sentence, the way the rest of the section writes one: A, B and C. No comma before the last item. */
export const join = (items: string[], last = "and") =>
  items.length < 2 ? items.join("") : items.slice(0, -1).join(", ") + " " + last + " " + items[items.length - 1];
/** The three cards in one phrase, built from the catalog: RTX 5090, 5080 and 5070. */
export const trio = "RTX " + join(models.map((m) => cards[m].name.replace(/^RTX /, "")));
/** "the ASUS Store", "Best Buy": two of the six read better with an article. */
export const theShop = (s: Seller) => (s.endsWith("-store") ? "the " : "") + shopNames[s];
export const TheShop = (s: Seller) => (s.endsWith("-store") ? "The " : "") + shopNames[s];
export const article = (name: string) => (/^(?:[AEIOaeio]|MSI|NVIDIA|RTX)/.test(name) ? "an " : "a ") + name;
export const founders = (line: Line) => line.brand === "nvidia";
export const leftovers = (line: Line) => line.slug === line.brand + "-other";
/** A product line of one card as people say it: ASUS ROG Astral RTX 5090, RTX 5090 Founders Edition. */
export function lineLabel(line: Line, model: Model) {
  const card = cards[model].name,
    maker = brandNames[line.brand];
  if (founders(line)) return card + " " + line.name.slice(maker.length + 1);
  if (leftovers(line)) return "other " + maker + " " + card + " models";
  return line.name + " " + card;
}
const has = (model: Model, test: (o: (typeof offers)[number]) => boolean) =>
  offers.some((o) => o.model === model && test(o));
/** Makers with at least one listing of this card, in catalog order. */
export const cardBrands = (model: Model) => brands.filter((b) => has(model, (o) => o.brand === b));
/** Product lines with at least one listing of this card. */
export const cardLines = (model: Model, brand?: Brand) =>
  lines.filter((l) => (!brand || l.brand === brand) && has(model, (o) => o.line === l.slug));
/** A maker with one line of a card has no page of its own for that card: the line page is that page. */
export const brandCardPath = (model: Model, brand: Brand) => {
  const own = cardLines(model, brand);
  return own.length > 1 ? cardBrandPath(model, brand) : linePath(model, own[0].slug);
};
export const brandModels = (brand: Brand) => models.filter((m) => has(m, (o) => o.brand === brand));
/** Retailers with a listing in a selection, in catalog order. */
const shopsOf = (test: (o: (typeof offers)[number]) => boolean) =>
  sellers.filter((s) => offers.some((o) => o.shop === s && test(o)));
/** A title with its ending, shortened when the name is long. */
const titled = (name: string) =>
  name.length <= 52 ? name + " | Stock and price" : name.length <= 62 ? name + " | Stock" : name;

/** The title of one exact listing. A long product name drops the retailer before it drops the number. */
function exactTitle(name: string, shop: string, sku: string) {
  const full = name + " at " + shop + " · " + sku;
  if (full.length <= 70) return titled(full);
  const short = name + " · " + shop + " " + sku;
  return short.length <= 70 ? short : name + " · " + sku;
}

const core = new Map<string, PageSpec>();
function add(kind: Kind, path: string, title: string, heading: string, opts: PageOptions = {}) {
  if (core.has(path)) throw new Error("Duplicate graphics card page " + path);
  core.set(path, { path, kind, title, heading, ...opts });
}
add("live", gpuRoot, "RTX 5090, 5080 & 5070 stock and restock alerts", "GPU Live");
add("country", us, "Where to buy an RTX 5090, 5080 or 5070 in the US", "Where can I buy a graphics card in the US?");
add("catalog", catalogPath, trio + " by memory, power and price", "Which graphics card should I look for?");
add(
  "retailers",
  retailPath,
  "Graphics card retailers in the US by purchase option",
  "Which stores sell the " + trio + "?",
);
add("brands", brandRoot, trio + " cards by brand and product line", "Which brands make the " + trio + "?");
add("route-index", routeRoot, "Graphics card shipping and the Best Buy queue", "How can I buy a graphics card?");
add(
  "history",
  historyRoot,
  "Graphics card restock history by card and retailer",
  "When did graphics cards last come back?",
);
add("prices", priceRoot, "US graphics card prices against NVIDIA’s price", "How much should a graphics card cost?");
add("compare", compareRoot, "Compare graphics cards and retailers", "Compare graphics cards and stores");
add("guides", helpRoot, "Graphics card buyer guides & alert help", "Graphics card buying guides");
add("pricing", pricing, "Graphics card alert pricing | Standard $5 monthly", "Graphics card alert plans");
for (const topic of Object.keys(topics) as Topic[])
  add(
    "guide",
    helpRoot + "/" + topic,
    topics[topic],
    topics[topic],
    // Two guides read their own listings: the Founders Edition cards and the Best Buy queue.
    topic === "founders-edition"
      ? { topic, brand: "nvidia" }
      : topic === "best-buy-queue"
        ? { topic, route: "queue" }
        : { topic },
  );
add(
  "method",
  methodPath("shipping"),
  "Graphics card shipping availability",
  "Which retailers can ship an RTX 5090, 5080 or 5070?",
  { route: "shipping" },
);
add(
  "method",
  methodPath("queue"),
  "Best Buy graphics card queue status",
  "Is there a Best Buy queue for graphics cards?",
  { route: "queue" },
);
for (const model of models) {
  const l = cards[model].name;
  add("model", cardPath(model), l + " stock & restock alerts", "Where is the " + l + " in stock?", { model });
  add("history", historyPath(model), l + " restock history", "When was the " + l + " last in stock?", { model });
  add(
    "prices",
    pricePath(model),
    l + " price at US retailers vs NVIDIA’s price",
    "What’s a fair price for the " + l + "?",
    { model },
  );
  for (const seller of sellers) {
    // A card a retailer does not list has no page.
    if (!has(model, (o) => o.shop === seller)) continue;
    const shop = shopNames[seller];
    add(
      "offer",
      listingPath(model, seller),
      l + " at " + shop + " | Stock and price",
      "Is the " + l + " in stock at " + theShop(seller) + "?",
      { model, seller },
    );
    add(
      "history",
      historyPath(model, seller),
      l + " restock history at " + shop,
      "When did " + theShop(seller) + " last have the " + l + "?",
      { model, seller },
    );
  }
  for (const brand of cardBrands(model)) {
    if (cardLines(model, brand).length < 2) continue;
    const maker = brandNames[brand];
    add(
      "card-brand",
      cardBrandPath(model, brand),
      maker + " " + l + " cards | Stock and price",
      "Which " + maker + " " + l + " cards are in stock?",
      { model, brand },
    );
    // The same cards at one retailer. One retailer, or one product line there, needs no page: the brand page or
    // the line page already is that page.
    const shops = shopsOf((o) => o.model === model && o.brand === brand);
    if (shops.length > 1)
      for (const seller of shops) {
        const there = offers.filter((o) => o.model === model && o.brand === brand && o.shop === seller);
        if (new Set(there.map((o) => o.line)).size < 2) continue;
        add(
          "card-brand",
          cardBrandShopPath(model, brand, seller),
          titled(maker + " " + l + " cards at " + shopNames[seller]),
          "Which " + maker + " " + l + " cards are in stock at " + theShop(seller) + "?",
          { model, brand, seller },
        );
      }
  }
  for (const line of cardLines(model)) {
    const name = lineLabel(line, model);
    const rest = leftovers(line);
    add(
      "line",
      linePath(model, line.slug),
      (founders(line) ? "NVIDIA " + name : rest ? "O" + name.slice(1) : name) + " | Stock and price",
      rest ? "Are " + name + " in stock?" : "Is the " + name + " in stock?",
      { model, brand: line.brand, line: line.slug },
    );
    // One product line at one retailer. A line that one retailer alone lists has no second page.
    const shops = shopsOf((o) => o.model === model && o.line === line.slug);
    if (shops.length > 1)
      for (const seller of shops)
        add(
          "line",
          lineShopPath(model, line.slug, seller),
          titled((founders(line) ? "NVIDIA " + name : rest ? "O" + name.slice(1) : name) + " at " + shopNames[seller]),
          (rest ? "Are " + name : "Is the " + name) + " in stock at " + theShop(seller) + "?",
          { model, brand: line.brand, line: line.slug, seller },
        );
    // One exact listing. A line with a single listing at a retailer has no second page: its line page is that page.
    for (const seller of shops) {
      const there = offers.filter((o) => o.model === model && o.line === line.slug && o.shop === seller);
      if (there.length < 2) continue;
      // The retailer's own number is in the title and the question: two listings can carry one name.
      for (const o of there)
        add(
          "line",
          skuPath(model, line.slug, seller, o.sku),
          exactTitle(o.name, shopNames[seller], o.sku),
          "Is the " + o.name + " (" + o.sku + ") in stock at " + theShop(seller) + "?",
          { model, brand: line.brand, line: line.slug, seller, sku: o.sku },
        );
    }
  }
  for (const otherModel of models.slice(models.indexOf(model) + 1)) {
    const other = cards[otherModel].name;
    add(
      "compare",
      compareModels(model, otherModel),
      l + " vs " + other + " | Price and stock",
      l + " or " + other + "?",
      {
        model,
        otherModel,
      },
    );
  }
}
for (const seller of sellers) {
  const s = shopNames[seller];
  add(
    "seller",
    retailerPath(seller),
    s + " graphics card stock and restock alerts",
    "Which graphics cards are in stock at " + theShop(seller) + "?",
    { seller },
  );
  add(
    "history",
    historyPath(undefined, seller),
    s + " graphics card restock history",
    "When did " + theShop(seller) + " last show a graphics card in stock?",
    { seller },
  );
  for (const otherSeller of sellers.slice(sellers.indexOf(seller) + 1)) {
    add(
      "compare",
      compareShops(seller, otherSeller),
      s + " vs " + shopNames[otherSeller] + " for graphics cards",
      "Should I check " + theShop(seller) + " or " + theShop(otherSeller) + " for a graphics card?",
      { seller, otherSeller },
    );
  }
}
for (const brand of brands) {
  if (!brandModels(brand).length) continue;
  const maker = brandNames[brand];
  add(
    "brand",
    brandPath(brand),
    brand === "nvidia"
      ? "NVIDIA Founders Edition stock for the " + trio
      : maker + " " + trio + " stock by product line",
    brand === "nvidia"
      ? "Which Founders Edition cards are in stock?"
      : "Which " + maker + " graphics cards are in stock?",
    { brand },
  );
  // A maker at one retailer, where that retailer lists more than one of its cards.
  const shops = shopsOf((o) => o.brand === brand);
  if (shops.length > 1)
    for (const seller of shops) {
      if (new Set(offers.filter((o) => o.brand === brand && o.shop === seller).map((o) => o.model)).size < 2) continue;
      add(
        "brand",
        brandShopPath(brand, seller),
        maker + " graphics cards at " + shopNames[seller] + " | Stock by line",
        "Which " + maker + " graphics cards are in stock at " + theShop(seller) + "?",
        { brand, seller },
      );
    }
}
export const corePages = [...core.values()];
export function pageFor(path: string): PageSpec | undefined {
  return core.get(path);
}
export function* allPages() {
  yield* corePages;
}
const fixed: Record<string, string> = {
  [gpuRoot]: "Graphics cards",
  [us]: "United States",
  [catalogPath]: "Cards",
  [retailPath]: "Retailers",
  [brandRoot]: "Brands",
  [historyRoot]: "Restock history",
  [priceRoot]: "Prices",
  [routeRoot]: "Buying options",
  [compareRoot]: "Compare",
  [helpRoot]: "Help",
  [pricing]: "Pricing",
};
function crumb(node: PageSpec, segment: string) {
  if (node.sku && segment === offerSlug(node.sku)) return "Item " + node.sku;
  if (node.line && segment === node.line) return lineBySlug.get(node.line)!.name;
  if (node.brand && segment === node.brand) return brandNames[node.brand];
  if (node.model && !node.otherModel && segment === cards[node.model].slug) return cards[node.model].name;
  if (node.seller && !node.otherSeller && segment === node.seller) return shopNames[node.seller];
  if (node.route && segment === node.route) return routeLabel[node.route];
  if (node.model && node.otherModel) return cards[node.model].name + " vs " + cards[node.otherModel].name;
  if (node.seller && node.otherSeller) return shopNames[node.seller] + " vs " + shopNames[node.otherSeller];
  return node.title;
}
export function crumbs(page: PageSpec) {
  const list = [{ href: "/", name: "RestockWire" }];
  let path = "";
  for (const s of page.path.split("/").slice(1)) {
    path += "/" + s;
    const node = pageFor(path);
    if (node) list.push({ href: path, name: fixed[path] ?? crumb(node, s) });
  }
  return list;
}
