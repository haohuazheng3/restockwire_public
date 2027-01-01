import { base, products, sets, shops, monitoredShops, retailers, plans, planSummary, listings, slug, type Retailer, type Listing } from "./catalog";
import { formats } from "./formats";
import { buyerGuides, buyerUrl, buyingPath, type BuyerGuide } from "./buying";
export { formats } from "./formats";
import { editionAnswer } from "./editionAnswers";
import { priceGuide, priceGuidePath, tinPrices } from "./prices";
import { noticesPath } from "./events";
import { coverage, helpTopics, policies, timing, alertFeatures, publicSeconds, publicDelayLabel, preorderTiming, planTargets, walmartReleaseTiming } from "./guides";
import { norm } from "../text";
import type { SearchEntry } from "../search";

export const home = "/pokemon",
  us = home + "/us",
  pricing = home + "/pricing",
  help = home + "/help",
  account = "/account/pokemon";
export const matrix = us + "/coverage",
  available = us + "/in-stock",
  stores = us + "/retailers",
  compare = us + "/compare";
export const seriesUrl = (series: string) => us + "/" + slug(series),
  shopUrl = (k: Retailer) => stores + "/" + k;
export const planUrl = (n: number) => pricing + "/" + n + "-products";
export const timingPath = help + "/timing";
export const historyPath = us + "/restock-history";
export const retailerHistory = (store: Retailer) => historyPath + "/" + store;
export const selloutPath = us + "/sellout-tracker";
export type Card = (typeof products)[number];
export type Plan = (typeof plans)[number];
export type Topic = (typeof helpTopics)[number];
export const formatUrl = (id: string) => us + "/formats/" + id;
export const pairs = shops.flatMap((a, i) =>
  shops.slice(i + 1).map((b) => ({ a, b, path: compare + "/" + a + "-vs-" + b, name: retailers[a] + " vs " + retailers[b] })),
);
export const multiSets = sets.filter((s) => products.filter((p) => p.series === s).length > 1);
export type PageInfo = {
  path: string;
  title: string;
  description: string;
  short: string;
  parent?: string;
  kind:
    | "buying"
    | "buyer"
    | "retailerHistory"
    | "history"
    | "sellout"
    | "home"
    | "msrp"
    | "releases"
    | "us"
    | "coverage"
    | "available"
    | "stores"
    | "compare"
    | "pair"
    | "format"
    | "series"
    | "seriesShop"
    | "shop"
    | "product"
    | "retailer"
    | "plans"
    | "plan"
    | "help"
    | "topic";
  series?: string;
  product?: Card;
  store?: Retailer;
  listing?: Listing;
  items?: Listing[];
  plan?: Plan;
  topic?: Topic;
  buyer?: BuyerGuide;
  pair?: (typeof pairs)[number];
  format?: (typeof formats)[number];
};
const directory: PageInfo[] = [];
function add(
  kind: PageInfo["kind"],
  path: string,
  parent: string | undefined,
  short: string,
  title: string,
  description: string,
  other: Partial<PageInfo> = {},
) {
  directory.push({ kind, path, parent, short, title, description, ...other });
}
add(
  "home",
  home,
  undefined,
  "Pokémon TCG",
  "Pokémon TCG stock and retailer coverage",
  `Compare ${monitoredShops.length} US retailers. Paid plans · ${planTargets}. ${publicDelayLabel} on public data.`,
);
add(
  "us",
  us,
  home,
  "United States",
  "Pokémon TCG stock in the United States",
  "Browse " +
    products.length +
    " sealed Pokémon products by expansion and packaging. Check US online stock, seller restrictions and monitored retailers.",
);
add(
  "available",
  available,
  us,
  "In stock at last check",
  "Which Pokémon cards are in stock online?",
  "See confirmed US online offers with prices and check times. We exclude invitations and marketplace-only offers.",
);
add(
  "coverage",
  matrix,
  us,
  "Coverage",
  "Pokémon stock coverage by product and retailer",
  `Check every combination of ${products.length} products and ${shops.length} US retailers. See which listings have automatic alerts and which require a manual check.`,
);
add(
  "stores",
  stores,
  us,
  "Retailers",
  "Where to buy Pokémon cards online in the US",
  `Compare US Pokémon buying options at ${new Intl.ListFormat("en-US").format(shops.map((k) => retailers[k]))}. Check seller and shipping rules for each listing.`,
);
add(
  "compare",
  compare,
  stores,
  "Compare",
  "Compare Pokémon card retailers",
  "Compare two stores side by side for product coverage, prices, shipping and eligible sellers. See which editions each retailer carries in our US tracker.",
);
for (const store of shops)
  add("shop", shopUrl(store), stores, retailers[store], "Pokémon cards at " + retailers[store], policies[store], { store });
for (const pair of pairs)
  add(
    "pair",
    pair.path,
    compare,
    pair.name,
    pair.name + " for Pokémon cards",
    "Compare " +
      retailers[pair.a] +
      " and " +
      retailers[pair.b] +
      " by Pokémon product. See monitored listings, eligible offers and prices for the same edition.",
    { pair },
  );
for (const format of formats)
  add("format", formatUrl(format.id), us, format.name, "Pokémon " + format.name + " online", format.hint, { format });
const seriesDescriptions: Record<string, string> = {
  "Perfect Order": "Compare the six-pack Perfect Order Booster Bundle at US retailers with Costco’s multipack of two Elite Trainer Boxes and two Booster Bundles.",
  "Black Bolt": "Check the standard Black Bolt Elite Trainer Box with nine booster packs and the Thundurus promo. Compare US stock and prices by retailer.",
  "Mega Charizard X ex": "Check the Mega Charizard X ex Ultra-Premium Collection with 18 booster packs. Compare US stock and prices at Target, Walmart and Amazon.",
  "Unova Heavy Hitters": "Check the Unova Heavy Hitters Premium Collection with six Black Bolt and six White Flare packs. Compare US stock and prices by retailer.",
  "First Partner": "Check the First Partner Illustration Collection Series 2 with three packs and a sticker sheet. See the monitored Target listing and its price.",
  "White Flare": "Check the standard White Flare Elite Trainer Box with nine booster packs and the Tornadus promo. Compare US stock and prices by retailer.",
  "Phantasmal Flames": "Compare US stock for the six-pack Phantasmal Flames Booster Bundle and the nine-pack Elite Trainer Box with the Charcadet promo.",
};
for (const series of sets) {
  const path = seriesUrl(series);
  const items = products.filter((p) => p.series === series);
  add(
    "series",
    path,
    us,
    series,
    "Pokémon " + series + " online stock",
    seriesDescriptions[series] ??
      `Find ${series} products at US retailers. Compare ${items.slice(0, 3).map((p) => p.name).join(", ")}${items.length > 3 ? " and more" : ""} by exact edition and online availability.`,
    { series },
  );
  if (multiSets.includes(series))
    for (const store of shops) {
      add(
        "seriesShop",
        path + "/" + store,
        path,
        retailers[store],
        "Pokémon " + series + " at " + retailers[store],
        "Which " +
          series +
          " editions can you track at " +
          retailers[store] +
          "? Compare " +
          items.length +
          " products, check direct listings and see alternatives for unmonitored packages.",
        { series, store },
      );
    }
}
for (const product of products) {
  const { path, title, name, series } = product;
  add(
    "product",
    path,
    seriesUrl(series),
    name,
    "Pokémon " + title + " stock",
    `Check ${title} at ${product.stores.length} monitored US retailer${product.stores.length === 1 ? "" : "s"}. ${product.note}`,
    { product, series },
  );
  for (const store of shops) {
    const items = listings.filter((l) => l.product === product && l.store === store);
    const listing = items[0];
    const topic = title + " at " + retailers[store];
    const tip = editionAnswer(product.id, store, listing);
    add(
      "retailer",
      path + "/" + store,
      path,
      retailers[store],
      "Pokémon " + topic + (listing ? " | Stock" : " | Buying guide"),
      listing
        ? items.length > 1
          ? `Check ${topic} by design. ${items.map((l) => [l.variant, l.sku].join(" ")).join(" and ")} share one watch. See each offer and check time.`
          : tip
            ? `Check ${topic}. ${tip.a.replace(/^(Yes|No)\. /, "")}`
            : `Check ${topic} online in the US. See item ${listing.sku}, the last stock check and which offers qualify for alerts.`
        : "How to check " +
            topic +
            " manually. Compare the exact package with monitored alternatives. No automatic alert for this combination.",
      { product, store, series, listing, items },
    );
  }
}
add("history", historyPath, us, "Restock history", "Pokémon card restock history by US retailer",
  "See when Pokémon cards returned to stock, their prices against US MSRP and the last time RestockWire saw a separate retailer notice.");
const historyDescriptions: Record<Retailer, string> = {
  target: "Look up Target Pokémon shipping restocks by TCIN. Compare dates, observed sellout windows and posted prices without counting store pickup as online stock.",
  walmart: "Compare Walmart Pokémon restock times and confirmed shipping prices with third-party listings. Drawing dates and queue announcements are recorded separately.",
  amazon: "Find Amazon Pokémon stock history by ASIN. Separate Amazon’s own shipping offers from resale prices, missing featured offers and invitations.",
  costco: "See when each Costco Pokémon bundle returned online. Compare item numbers, local warehouse records and waiting rooms without counting them as shipping stock.",
};
for (const store of monitoredShops) add("retailerHistory", retailerHistory(store), historyPath, retailers[store],
  retailers[store] + " Pokémon card restock history", historyDescriptions[store], { store });
add("buying", buyingPath, us, "Buying guide", "How to buy Pokémon cards at US retailers",
  "Find sealed Pokémon cards at retail, check marketplace prices and compare Costco restocks, Walmart drawings and preorders before setting a stock alert.");
for (const buyer of buyerGuides) add("buyer", buyerUrl(buyer.id), buyingPath, buyer.short, buyer.title, buyer.description, { buyer });
add("sellout", selloutPath, historyPath, "Sellout tracker", "How fast do Pokémon cards sell out online?",
  "Compare observed time from a confirmed Pokémon restock to an out-of-stock reading. See which US offers have enough evidence to measure a sellout window.");
add("msrp", priceGuidePath, us, "US price guide", "Pokémon TCG US MSRP and retail price guide",
  "Find the US suggested retail price of each standard product, set a price limit where available and compare Costco bundle references. Costco alerts track stock only.");
add("releases", noticesPath, us, "Release alerts", "Pokémon card drawings, queues, invitations and preorders",
  "Check recent and past Walmart drawing and queue announcements, Amazon invitations and US Pokémon preorders. Verify entry with the retailer.");
add(
  "plans",
  pricing,
  home,
  "Plans",
  "Pokémon restock alert plans and pricing",
  `${planSummary} ${planTargets}.`,
);
for (const plan of plans)
  add(
    "plan",
    planUrl(plan.limit),
    pricing,
    plan.limit + " products",
    "Pokémon alerts for " + plan.limit + " products at $" + plan.usd + " per month",
    `Track up to ${plan.limit} Pokémon products for $${plan.usd}/month across all monitored retailers. ${planTargets}.`,
    { plan },
  );
add(
  "help",
  help,
  home,
  "Help",
  "Pokémon alerts and membership help",
  "Set up notifications, interpret stock checks, check retailer coverage, update your watch list and manage Pokémon billing.",
);
for (const topic of helpTopics) add("topic", help + "/" + topic.slug, help, topic.short, topic.title, topic.answer, { topic });
export const pages = directory;
export const paths = pages.map((p) => p.path);
export const pageMap = new Map(pages.map((p) => [p.path, p]));
export function ancestors(page: PageInfo) {
  const arr = [page];
  for (let p = page.parent; p;) {
    const next = pageMap.get(p)!;
    arr.unshift(next);
    p = next.parent;
  }
  return arr;
}
export const trackerIntro = "[Pokémon card restock alerts and US stock tracker](" + base + "/) — Browse free without signing in. Paid alerts start at $" + plans[0].usd + "/month for " + plans[0].limit + " products, including all monitored retailers for each product.";
export function pokemonLinks(full = false) {
  return [
    "",
    "## Pokémon TCG page directory",
    coverage,
    timing,
    alertFeatures,
    "RestockWire Pokémon history records confirmed US returns by listing. A sellout time runs from the public confirmation to the first confirmed out-of-stock reading, so it is an upper bound. Times with a seller change are left out. Individual records are historical, not current offers.",
    "Product, retailer and history pages also list earlier dated reports from before RestockWire’s own record: stock alerts, drawings, queues, preorder listings and shelf sightings. They are labeled as reports. Nobody verified the seller or the checkout, and none counts as a confirmed restock.",
    "These are US price references, not live offers. Always check the retailer page for price, seller and current availability.",
    ...products.map(p=>{
      const guide = priceGuide(p.id);
      const tip = full && editionAnswer(p.id);
      if (guide.kind === "variant") return "- " + p.title + " · " + tinPrices(guide);
      return "- " + p.title + " · " +
        (guide.kind === "msrp" ? "US MSRP" : "Costco online reference for this two-pack") + " $" + (guide.cents / 100).toFixed(2) +
        (tip ? ". " + tip.a : "");
    }),
    `Release alerts cover Walmart, Costco and Amazon. ${preorderTiming} ${walmartReleaseTiming}`,
    "Walmart alerts can include a heads-up and a reminder once Walmart confirms drawing entry or 5 minutes before a scheduled sale with a queue. An announced time alone doesn’t confirm entry, queue access or stock. Past notices show when RestockWire last saw the announcement.",
    "One watch includes all monitored retailers for an exact product by default. You can filter retailers for all your picks at no extra cost. Buying guides require manual checks. Stock and prices can change. Read the timestamp on the retailer page before quoting an offer.",
    ...pages
      .filter((p) => full || !["retailer", "seriesShop", "pair"].includes(p.kind))
      .map((p) => "- [" + p.title + "](" + base + p.path + ")" + (full ? " — " + p.description : "")),
    "",
  ].join("\n");
}
export function pokemonSearch(): SearchEntry[] {
  return pages.map((p) => {
    const label = p.title.replace(/^Pokémon /, "").split(" | ")[0];
    const aliases = [
      [/Elite Trainer Box/, "etb"],
      [/Ultra-Premium/, "upc"],
      [/Super-Premium/, "spc"],
      [/Booster Bundle/, "bb"],
    ] as const;
    const extras = aliases
      .filter(([re]) => re.test(p.title))
      .map(([, word]) => word)
      .join(" ");
    const itemNumbers = p.items?.map((l) => [l.variant, l.sku].filter(Boolean).join(" ")).join(", ");
    const storeAlias = p.store && retailers[p.store].replace(/['’]/g, "");
    const subtitle =
      p.kind === "retailer"
        ? p.listing
          ? (p.items?.length === 1 ? "Item " : "") + itemNumbers + " · Monitored"
          : "Manual buying guide"
        : p.kind === "topic"
          ? "Help and membership"
          : p.short;
    return {
      k: "page",
      h: p.path,
      l: p.kind === "shop" ? p.short : p.kind === "retailer" || p.product ? label : p.title,
      s: "Pokémon TCG · " + subtitle,
      q: norm([p.title, p.store, storeAlias, itemNumbers, p.product?.variants?.map((v) => v.name).join(" "), extras, "pokemon tcg", p.product ? "stock restock alerts" : "", p.topic?.short,
        p.buyer?.keywords,
        p.kind === "history" || p.kind === "retailerHistory" ? "last drop time ET restock dates restock frequency restock days price history" : "",
        p.kind === "sellout" ? "sellout tracker sell out speed how long stock lasts" : "",
        p.path === timingPath ? `polling frequency interval how fast instant notification delivery ${planTargets} public ${publicSeconds}s seconds ${publicDelayLabel}` : "",
      ].join(" ")),
    };
  });
}
