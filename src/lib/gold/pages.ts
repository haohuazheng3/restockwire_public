import { type Group, type Mint, goldRoot, groupInfo, groups, mintNames, mints, prices } from "./catalog";
import { type Listing, type Weight, bySlug, listings, weightBySlug, weights } from "./listings";
import {
  helpRoot,
  itemPath,
  listingsRoot,
  mintPath,
  mintRoot,
  mintWeightPath,
  priceHistoryPath,
  priceHistoryRoot,
  pricePath,
  priceRoot,
  pricing,
  restockPath,
  restockRoot,
  selloutPath,
  selloutRoot,
  typePath,
  typeRoot,
  us,
  weightPath,
  weightRoot,
} from "./paths";

export const topics = {
  "how-alerts-work": "How do Costco gold restock alerts work?",
  "price-limits": "How does the price limit on a gold alert work?",
  "when-it-restocks": "When does Costco restock gold bars?",
  "purchase-limits": "How many gold bars can I buy at Costco?",
  "delivery-and-signature": "How does Costco deliver gold bars?",
  "cash-back": "How much cash back does Costco gold earn?",
  "price-per-ounce": "How do I compare gold bars by price per ounce?",
  "bars-or-coins": "Should I buy a gold bar or a gold coin at Costco?",
  "membership-to-buy": "Do I need a Costco membership to buy gold?",
  "stock-checks": "How often does RestockWire check Costco gold?",
  "phone-push": "How do I set up gold Phone Push?",
  membership: "How do I change or cancel gold alerts?",
};
export type Topic = keyof typeof topics;
export type Kind =
  | "live"
  | "country"
  | "catalog"
  | "types"
  | "type"
  | "weights"
  | "weight"
  | "mints"
  | "mint"
  | "mint-weight"
  | "item"
  | "prices"
  | "price-history"
  | "restocks"
  | "sell-outs"
  | "guides"
  | "guide"
  | "pricing";
export type PageSpec = {
  path: string;
  kind: Kind;
  title: string;
  heading: string;
  group?: Group;
  /** A weight, by its slug. */
  weight?: string;
  mint?: Mint;
  /** One exact listing, by Costco's item number. */
  sku?: string;
  topic?: Topic;
};
type PageOptions = Partial<Omit<PageSpec, "path" | "kind" | "title" | "heading">>;

/** A list in a sentence: A, B and C. No comma before the last item. */
export const join = (items: string[], last = "and") =>
  items.length < 2 ? items.join("") : items.slice(0, -1).join(", ") + " " + last + " " + items[items.length - 1];
export const lower = (g: Group) => groupInfo[g].name.replace(/^(Small|Large|Gold)/, (w) => w.toLowerCase());
/** A weight as people say it: 1 oz gold bars and coins, 100 g gold bars. */
export function weightLabel(w: Weight) {
  const bars = w.items.some((l) => l.kind === "bar"),
    coins = w.items.some((l) => l.kind === "coin");
  return w.name + " gold " + (bars && coins ? "bars and coins" : coins ? "coins" : "bars");
}
/** Weights with a page of their own: the ones with more than one listing. A single listing has its own page. */
export const weightPages = weights.filter((w) => w.items.length > 1);
export const mintListings = (m: Mint) => listings.filter((l) => l.mint === m);
/** The weights of one mint that have a page: more than one listing, and a mint with more than one weight. */
export function mintWeights(m: Mint) {
  const own = mintListings(m);
  const found = weights
    .map((w) => ({ w, items: own.filter((l) => l.weightSlug === w.slug) }))
    .filter((x) => x.items.length > 0);
  return found.length > 1 ? found.filter((x) => x.items.length > 1) : [];
}
/** The listings a page is about. */
export function covered(p: PageSpec): Listing[] {
  return listings.filter(
    (l) =>
      (!p.sku || l.sku === p.sku) &&
      (!p.group || l.group === p.group) &&
      (!p.weight || l.weightSlug === p.weight) &&
      (!p.mint || l.mint === p.mint),
  );
}
/** What a scoped page calls its listings: 1 oz gold bars, PAMP Suisse gold, 100 g gold bars. */
export function scopeName(p: PageSpec) {
  if (p.sku) return covered(p)[0].name;
  const w = p.weight ? weightBySlug.get(p.weight) : undefined;
  if (p.mint && w) return mintNames[p.mint] + " " + w.name + " gold";
  if (p.mint) return mintNames[p.mint] + " gold";
  if (w) return weightLabel(w);
  if (p.group) return lower(p.group);
  return "Costco gold";
}
const titled = (name: string) =>
  name.length <= 50 ? name + " | Stock and price" : name.length <= 60 ? name + " | Stock" : name;
const names = listings.map((l) => l.name);
const twice = new Set(names.filter((n, i) => names.indexOf(n) !== i));
/**
 * Costco's own name and item number, in 70 characters or fewer. A name too long for that is cut at a word, and the
 * item number still tells the listing apart.
 */
function itemTitle(l: Listing) {
  const full = l.name + " at Costco · " + l.sku;
  if (full.length <= 70) return titled(full);
  const tail = " · Costco " + l.sku;
  if ((l.name + tail).length <= 70) return l.name + tail;
  const words = l.name.split(" ");
  while (words.length > 1 && (words.join(" ") + "…" + tail).length > 70) words.pop();
  return words.join(" ") + "…" + tail;
}

const core = new Map<string, PageSpec>();
function add(kind: Kind, path: string, title: string, heading: string, opts: PageOptions = {}) {
  if (core.has(path)) throw new Error("Duplicate gold page " + path);
  core.set(path, { path, kind, title, heading, ...opts });
}
add("live", goldRoot, "Costco gold bar stock and restock alerts", "Gold Live");
add("country", us, "Costco gold bars and coins in stock online", "Is Costco gold in stock right now?");
add("catalog", listingsRoot, "Every gold bar and coin Costco lists online", "Which gold bars and coins does Costco sell?");
add("types", typeRoot, "Costco gold by type: bars by size, and coins", "Which kind of Costco gold should I watch?");
add("weights", weightRoot, "Costco gold bars by weight, 2.5 g to 10 oz", "Which gold bar sizes does Costco sell?");
add("mints", mintRoot, "Costco gold by mint and refiner", "Which mints make the gold Costco sells?");
add("prices", priceRoot, "Costco gold prices per ounce, every listing", "What does gold cost at Costco today?");
add("price-history", priceHistoryRoot, "Costco gold price history", "How has the Costco gold price moved?");
add("restocks", restockRoot, "Costco gold restock history and timing", "When does Costco restock gold?");
add("sell-outs", selloutRoot, "How fast Costco gold sells out", "How fast does Costco gold sell out?");
add("guides", helpRoot, "Costco gold buying guides & alert help", "Costco gold buying guides");
add("pricing", pricing, "Costco gold alert pricing | Standard $" + prices[0] + " monthly", "Gold alert plans");
for (const topic of Object.keys(topics) as Topic[]) add("guide", helpRoot + "/" + topic, topics[topic], topics[topic], { topic });
for (const group of groups) {
  const name = groupInfo[group].name,
    words = lower(group);
  add("type", typePath(group), titled(name + " at Costco"), "Are " + words + " in stock at Costco?", { group });
  add("prices", pricePath(group), name + " prices at Costco, per ounce", "What do " + words + " cost at Costco?", {
    group,
  });
  add(
    "price-history",
    priceHistoryPath(group),
    name + " price history at Costco",
    "How has the price of " + words + " moved at Costco?",
    { group },
  );
  add("restocks", restockPath(group), name + " restock history at Costco", "When did Costco last restock " + words + "?", {
    group,
  });
  add("sell-outs", selloutPath(group), "How fast " + words + " sell out at Costco", "How fast do " + words + " sell out at Costco?", {
    group,
  });
}
for (const w of weightPages) {
  const name = weightLabel(w);
  add("weight", weightPath(w.slug), titled(name + " at Costco"), "Is " + w.name + " gold in stock at Costco?", {
    weight: w.slug,
  });
  add(
    "price-history",
    priceHistoryPath(w.slug),
    name + " price history at Costco",
    "How has the price of " + name + " moved at Costco?",
    { weight: w.slug },
  );
  add("restocks", restockPath(w.slug), name + " restock history at Costco", "When did Costco last restock " + name + "?", {
    weight: w.slug,
  });
}
for (const mint of mints) {
  if (!mintListings(mint).length) continue;
  const name = mintNames[mint];
  add("mint", mintPath(mint), titled(name + " gold at Costco"), "Is " + name + " gold in stock at Costco?", { mint });
  add("restocks", restockPath(mint), name + " gold restock history at Costco", "When did Costco last restock " + name + " gold?", {
    mint,
  });
  for (const { w } of mintWeights(mint))
    add(
      "mint-weight",
      mintWeightPath(mint, w.slug),
      titled(name + " " + w.name + " gold at Costco"),
      "Is " + name + " " + w.name + " gold in stock at Costco?",
      { mint, weight: w.slug },
    );
}
for (const l of listings) {
  add(
    "item",
    itemPath(l),
    itemTitle(l),
    // Costco lists some bars twice under one name: the item number tells the two pages apart.
    "Is the " + l.name + (twice.has(l.name) ? " (item " + l.sku + ")" : "") + " in stock at Costco?",
    { sku: l.sku, group: l.group },
  );
}
export const corePages = [...core.values()];
export function pageFor(path: string): PageSpec | undefined {
  return core.get(path);
}
export function* allPages() {
  yield* corePages;
}
const fixed: Record<string, string> = {
  [goldRoot]: "Costco gold",
  [us]: "United States",
  [listingsRoot]: "Listings",
  [typeRoot]: "Types",
  [weightRoot]: "Weights",
  [mintRoot]: "Mints",
  [priceRoot]: "Prices",
  [priceHistoryRoot]: "Price history",
  [restockRoot]: "Restocks",
  [selloutRoot]: "Sell-outs",
  [helpRoot]: "Help",
  [pricing]: "Pricing",
};
function crumb(node: PageSpec, segment: string) {
  if (node.sku) return "Item " + node.sku;
  if (node.weight && segment === node.weight) return weightBySlug.get(node.weight)!.name;
  if (node.mint && segment === node.mint) return mintNames[node.mint];
  if (node.group && segment === node.group) return groupInfo[node.group].short;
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
/** The listing of an item page address, for the page that shows it. */
export const listingOf = (p: PageSpec) => (p.sku ? covered(p)[0] : undefined);
export { bySlug };
