import {
  type Model,
  type Seller,
  brandNames,
  brands,
  cards,
  models,
  money,
  prices as planPrices,
  routeLabel,
  sellers,
  shopNames,
} from "./catalog";
import { type Offer, byKey, lineBySlug, lines, offers, targetKey } from "./listings";
import { type Reading, type State } from "./signals";
import { shown } from "./store";
import { type PageSpec, TheShop, article, founders, join, leftovers, lineLabel, theShop, trio } from "./pages";
import { type Cell, type Snapshot } from "./snapshot";
import {
  type Pair,
  allShops,
  foundersShops,
  guides,
  modelsCompared,
  msrpList,
  notChecked,
  pathChecks,
  sellerGuide,
  word,
} from "./buyer";
import { capLabel, lowestPrice } from "./limits";
import { defaultCap } from "./rules";

export type Report = ReturnType<typeof report>;
const times = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
export function time(at: number) {
  return times.format(at) + " ET";
}
export const shownPrice = (cents?: number | null) => (cents ? money(cents) : "—");
const states: Record<State, string> = {
  available: "In stock",
  low: "Low stock",
  unknown: "Tracking",
  unavailable: "Not sold online",
  "sold-out": "Out of stock",
  marketplace: "Third-party offer",
  open: "Queue open",
  closed: "No queue",
};
export function status(r?: Reading) {
  return r ? states[r.state] : "Tracking";
}
/** The retailer itself has the listing to buy. A marketplace seller or an open queue is not stock. */
export const inStock = (d?: Reading) => !!d && (d.state === "available" || d.state === "low");
export const queueOpen = (d?: Reading) => d?.state === "open";
export const openNow = (d?: Reading) => inStock(d) || queueOpen(d);
export const retailList = (m: Model) => money(cards[m].msrp);
export const plural = (n: number, one: string, many = one + "s") =>
  n.toLocaleString("en-US") + " " + (n === 1 ? one : many);
export const list = (a: string[]) => join(a);
export const sellingPlace = (r: Reading) => shopNames[byKey.get(r.key)!.shop];
/** Whole percent over (or under, negative) NVIDIA's price for the card. */
export const percentOver = (price: number, m: Model) => Math.round(((price - cards[m].msrp) * 100) / cards[m].msrp);
/** A price against NVIDIA's price in a sentence: $500.99 (25%) over NVIDIA’s $1,999.00 price. */
export function against(price: number, m: Model) {
  const msrp = cards[m].msrp;
  if (price === msrp) return "at NVIDIA’s " + money(msrp) + " price";
  const share = Math.abs(percentOver(price, m));
  return (
    money(Math.abs(price - msrp)) +
    (share ? " (" + share + "%) " : " ") +
    (price > msrp ? "over" : "under") +
    " NVIDIA’s " +
    money(msrp) +
    " price"
  );
}
/** The same distance in a table cell: +25% vs NVIDIA’s price. */
export function versus(price: number, m: Model) {
  const msrp = cards[m].msrp,
    share = Math.abs(percentOver(price, m));
  if (price === msrp) return "At NVIDIA’s price";
  if (!share) return money(Math.abs(price - msrp)) + (price > msrp ? " over" : " under") + " NVIDIA’s price";
  return (price > msrp ? "+" : "−") + share + "% vs NVIDIA’s price";
}
/** What a group of listings shows right now: the summary line of every table and tile. */
export function tally(cells: Cell[]) {
  const shipping = cells.filter((c) => c.route === "shipping");
  const read = shipping.filter((c) => c.data);
  const open = read
    .filter((c) => inStock(c.data))
    .sort((a, b) => (a.data!.price ?? Infinity) - (b.data!.price ?? Infinity));
  const turns = cells.filter((c) => c.route === "queue");
  const of = (state: State) => read.filter((c) => c.data!.state === state).length;
  return {
    tracked: new Set(cells.map((c) => c.offer.key)).size,
    read: read.length,
    open,
    best: open.find((c) => c.data!.price),
    market: of("marketplace"),
    out: of("sold-out"),
    off: of("unavailable"),
    queue: turns.filter((c) => c.data).length,
    inLine: turns.filter((c) => queueOpen(c.data)),
    checked: cells.reduce((n, c) => Math.max(n, c.data?.observed ?? 0), 0),
  };
}
export type Tally = ReturnType<typeof tally>;
/** One table row per listing: its shipping reading and, at Best Buy, its queue reading. */
export type Row = { offer: Offer; ship?: Cell; turn?: Cell };
export function rowsOf(cells: Cell[]) {
  const found = new Map<string, Row>();
  for (const c of cells) {
    const row = found.get(c.offer.key) ?? { offer: c.offer };
    if (c.route === "queue") row.turn = c;
    else row.ship = c;
    found.set(c.offer.key, row);
  }
  return [...found.values()];
}
const order: State[] = ["available", "low", "open", "marketplace", "sold-out", "unavailable", "closed", "unknown"];
const place = (r: Row) => {
  if (inStock(r.ship?.data)) return 0;
  if (queueOpen(r.turn?.data)) return 1;
  const d = r.ship?.data ?? r.turn?.data;
  return d ? 2 + order.indexOf(d.state) : 20;
};
/** In stock first, cheapest first. Then an open queue, third-party offers, sold out and unread listings. */
export function ordered(rows: Row[]) {
  return rows
    .map((row, i) => ({ row, i }))
    .sort(
      (a, b) =>
        place(a.row) - place(b.row) ||
        (inStock(a.row.ship?.data) ? (a.row.ship!.data!.price ?? 0) - (b.row.ship!.data!.price ?? 0) : 0) ||
        a.i - b.i,
    )
    .map((x) => x.row);
}
export function report(p: PageSpec, s: Snapshot) {
  const pickedModels = p.model ? (p.otherModel ? [p.model, p.otherModel] : [p.model]) : [...models];
  const pickedShops = p.seller ? (p.otherSeller ? [p.seller, p.otherSeller] : [p.seller]) : [...sellers];
  const goods = offers.filter(
    (o) =>
      pickedModels.includes(o.model) &&
      pickedShops.includes(o.shop) &&
      (!p.brand || o.brand === p.brand) &&
      (!p.line || o.line === p.line) &&
      (!p.sku || o.sku === p.sku) &&
      (!p.route || o.paths.includes(p.route)),
  );
  const ms = pickedModels.filter((m) => goods.some((o) => o.model === m));
  const shops = pickedShops.filter((shop) => goods.some((o) => o.shop === shop));
  const makers = brands.filter((b) => goods.some((o) => o.brand === b));
  const families = lines.filter((l) => goods.some((o) => o.line === l.slug));
  const ids = new Set(goods.map((o) => o.key));
  const cells: Cell[] = goods.flatMap((offer) =>
    offer.paths
      .filter((route) => !p.route || p.route === route)
      .map((route) => {
        const d = s.current.get(targetKey(offer, route));
        // A reading older than the shelf life of its retailer is not current.
        return { offer, route, data: d && d.state !== "unknown" && shown(d, s.at) ? d : undefined };
      }),
  );
  const shipment = cells.filter((cell) => cell.route === "shipping"),
    queue = cells.filter((cell) => cell.route === "queue");
  const available = shipment.filter((c) => inStock(c.data)),
    inLine = queue.filter((c) => queueOpen(c.data));
  const good = shipment.filter((d) => d.data);
  const out = good.filter((d) => d.data?.state === "sold-out");
  const other = good.filter((d) => d.data?.state === "marketplace");
  const known = cells.flatMap(({ data }) => (data ? [data] : []));
  const latest = known.reduce((n, x) => Math.max(x.observed, n), 0);
  const scoped = (x: Reading) => ids.has(x.key) && !x.store && (!p.route || p.route === x.route);
  const newest = (a: Reading, b: Reading) => b.observed - a.observed;
  const history = s.past.filter(scoped).sort(newest);
  // One row per stretch in which the retailer itself had the listing to buy at one price.
  const restocks = s.restocks.filter(scoped).sort(newest);
  const stock = restocks.filter((x) => x.route === "shipping" && inStock(x) && x.price);
  const prices = stock.map((x) => x.price!);
  // A restock is a stretch that began with the listing coming back. Being in stock at the first reading is not one.
  const returns = restocks.filter((x) => x.back);
  const latestHit = returns[0];
  const lowest = prices.length ? Math.min(...prices) : 0;
  const mean = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : 0;
  return {
    p,
    ms,
    shops,
    makers,
    families,
    goods,
    s,
    cells,
    shipment,
    queue,
    available,
    inLine,
    good,
    out,
    other,
    known,
    latest,
    history,
    restocks,
    returns,
    stock,
    latestHit,
    lowest,
    mean,
    prices,
  };
}
/** How a page names what it covers: as a label before "listing", as a plural subject and with an article. */
export function naming(p: PageSpec) {
  const m = p.model && !p.otherModel ? p.model : undefined;
  const line = p.line ? lineBySlug.get(p.line) : undefined;
  const maker = p.brand ? brandNames[p.brand] : "";
  let attr = "graphics card",
    noun = "graphics cards",
    one = "a graphics card",
    many = false;
  const exact = p.sku ? offers.find((o) => o.sku === p.sku && o.shop === p.seller) : undefined;
  if (exact) {
    // One exact listing is named as the retailer names it.
    attr = noun = exact.name;
    one = "the " + exact.name;
  } else if (line && m) {
    noun = lineLabel(line, m);
    attr = leftovers(line) ? "other " + maker + " " + cards[m].name : noun;
    many = leftovers(line);
    one = many ? noun : "the " + noun;
  } else if (p.brand && m) {
    attr = maker + " " + cards[m].name;
    noun = attr + " cards";
    one = article(attr);
  } else if (p.brand === "nvidia") {
    attr = "Founders Edition";
    noun = "Founders Edition cards";
    one = "a Founders Edition card";
  } else if (p.brand) {
    attr = maker + " graphics card";
    noun = attr + "s";
    one = article(attr);
  } else if (m) {
    attr = noun = cards[m].name;
    one = "the " + noun;
  } else if (p.model && p.otherModel) {
    attr = noun = cards[p.model].name + " and " + cards[p.otherModel].name;
    one = "the " + cards[p.model].name + " and " + cards[p.otherModel].name;
  }
  const where = p.seller ? " at " + theShop(p.seller) + (p.otherSeller ? " and " + theShop(p.otherSeller) : "") : "";
  // In a sentence: "the RTX 5090", "ASUS RTX 5090 cards", "the ASUS ROG Astral RTX 5090", "graphics cards".
  const about = (line && m) || (m && !p.brand) || (p.model && p.otherModel) ? one : noun;
  return { attr, noun, one, many, where, about: about + where, subject: noun + where, single: !!m, model: m };
}
/** Listings counted by retailer, brand or card, in catalog order: "20 at Best Buy and 36 at Newegg". */
export function spread(goods: Offer[], by: "shop" | "brand" | "model") {
  const count = (test: (o: Offer) => boolean) => goods.filter(test).length;
  const parts =
    by === "shop"
      ? sellers.map((x) => [count((o) => o.shop === x), "at " + theShop(x)] as const)
      : by === "brand"
        ? brands.map((x) => [count((o) => o.brand === x), x === "nvidia" ? "Founders Edition" : brandNames[x]] as const)
        : models.map((x) => [count((o) => o.model === x), cards[x].name] as const);
  return list(parts.filter(([n]) => n).map(([n, name]) => n + " " + name));
}
function onlineAnswer(r: Report) {
  const { p, shipment, good, available, out, other } = r;
  const { attr, about, where, model } = naming(p);
  const found = [...new Set(available.map((c) => c.offer.shop))];
  const best = tally(shipment).best;
  const intro = available.length
    ? "RestockWire found " +
      plural(available.length, attr + " listing") +
      " in stock from the retailer itself" +
      (where && !p.otherSeller ? where : " at " + list(found.map(theShop))) +
      "." +
      (model && best
        ? " The lowest is " +
          money(best.data!.price!) +
          (found.length > 1 ? " at " + theShop(best.offer.shop) : "") +
          ", " +
          against(best.data!.price!, model) +
          "."
        : "")
    : out.length === shipment.length && shipment.length
      ? (shipment.length === 1 ? "The tracked listing" : "All " + plural(shipment.length, "tracked listing")) +
        " for " +
        about +
        " showed out of stock."
      : p.line && leftovers(lineBySlug.get(p.line)!)
        ? "RestockWire has no confirmed offer from the retailer itself for " + about + " right now."
        : "RestockWire has no confirmed " + attr + " offer from the retailer itself" + where + " right now.";
  const evidence = other.length
    ? plural(other.length, "listing") + " had only a marketplace seller."
    : !good.length
      ? "Check the listing links below before assuming the card is sold out."
      : "";
  return [intro, evidence].filter(Boolean).join(" ");
}
function guideAnswer(r: Report) {
  const { p, good, shipment, available, other, inLine, queue } = r;
  const base = guides[p.topic!].answer;
  if (p.topic === "over-msrp" || p.topic === "price-limits") {
    // Only what can be bought: a price left on a sold-out page is not an offer.
    const priced = available.filter((c) => c.data!.price);
    const limits = p.topic === "price-limits";
    const under = priced.filter(
      (c) => c.data!.price! <= (limits ? defaultCap(c.offer.model) : cards[c.offer.model].msrp),
    );
    return !good.length
      ? base
      : priced.length
        ? base +
          " In the latest checks, " +
          under.length +
          " of " +
          plural(priced.length, "listing") +
          " in stock from a retailer itself " +
          (under.length === 1 ? "was" : "were") +
          (limits ? " at or under the default limit of its card." : " priced at or under NVIDIA’s price.")
        : base + " In the latest checks, no listing was in stock from a retailer itself.";
  }
  if (p.topic === "founders-edition")
    return good.length
      ? base +
          " In the latest checks, " +
          available.length +
          " of " +
          plural(shipment.length, "Founders Edition listing") +
          (available.length === 1 ? " was" : " were") +
          " in stock."
      : base;
  if (p.topic === "best-buy-queue") {
    const read = queue.filter((c) => c.data);
    return inLine.length
      ? base + " A queue is open on " + plural(inLine.length, "tracked listing") + " right now."
      : read.length && read.every((c) => c.data!.state === "closed")
        ? base + " No queue was open in the latest check."
        : base;
  }
  if (p.topic === "marketplace-sellers" && good.length)
    return (
      base +
      " In the latest checks, " +
      plural(other.length, "listing") +
      " of " +
      good.length +
      " read showed only a marketplace seller."
    );
  return base;
}
export function answer(r: Report): string {
  const { p, inLine, queue, latestHit, available, goods, shipment } = r;
  const m = p.model,
    s = p.seller;
  const n = naming(p);
  if (p.kind === "guide" && p.topic) return guideAnswer(r);
  if (p.kind === "pricing")
    return (
      "Standard is $" +
      planPrices[0] +
      " a month for graphics card alerts. It covers the " +
      trio +
      " at all " +
      word(sellers.length) +
      " tracked retailers, with a price limit for each card, by email and Phone Push. It renews monthly until you cancel."
    );
  if (p.kind === "compare") {
    if (m && p.otherModel) {
      const counts = r.ms.map((x) =>
        plural(available.filter((c) => c.offer.model === x).length, cards[x].name + " listing"),
      );
      return (
        modelsCompared(m, p.otherModel) +
        (r.good.length ? " In stock from a retailer itself in the latest checks: " + list(counts) + "." : "")
      );
    }
    if (s && p.otherSeller) {
      const b = p.otherSeller;
      const focus = (key: Seller) =>
        sellerGuide[key].focus.replace(/^(The |Listings |Shipping )/, (v) => v.toLowerCase());
      const live = available.length
        ? list(
            r.shops
              .filter((x) => available.some((c) => c.offer.shop === x))
              .map((x) => TheShop(x) + " has " + plural(available.filter((c) => c.offer.shop === x).length, "listing")),
          ) + " in stock from the retailer itself."
        : "No offer from either retailer itself was confirmed in the latest checks.";
      return "Check " + theShop(s) + " for " + focus(s) + " and " + theShop(b) + " for " + focus(b) + ". " + live;
    }
    return "Start with the card: memory, power and NVIDIA’s price separate the three. Then compare two retailers to see how each one lists, prices and sells the same card.";
  }
  if (p.kind === "catalog")
    return (
      "NVIDIA’s prices are " +
      msrpList +
      ". Memory runs from " +
      cards[models[models.length - 1]].memory +
      " to " +
      cards[models[0]].memory +
      ". RestockWire tracks " +
      spread(goods, "model").replace(/(RTX \d+)/g, "$1 listings") +
      "."
    );
  if (p.kind === "guides")
    return "Start with the card and your price limit. These guides explain the seller, price and queue checks behind RestockWire graphics card alerts, plus what to do after a notification.";
  if (p.kind === "history") {
    if (!latestHit)
      return (
        "RestockWire has no restock on record for " +
        n.about +
        " yet. The record starts with the first restock RestockWire confirms. " +
        (s && !p.otherSeller ? sellerGuide[s].caveat : "Compare the latest readings with the live listings.")
      );
    const o = byKey.get(latestHit.key)!;
    return latestHit.route === "queue"
      ? "The latest record for " +
          n.about +
          " is a Best Buy queue opening for " +
          o.name +
          " on " +
          time(latestHit.observed) +
          ". Check the current status separately."
      : "The latest restock on record for " +
          n.about +
          " is " +
          o.name +
          (s && !p.otherSeller ? "" : " at " + theShop(o.shop)) +
          " on " +
          time(latestHit.observed) +
          (latestHit.price ? ", at " + money(latestHit.price) : "") +
          ". Check current stock separately.";
  }
  if (p.kind === "prices") {
    if (!m)
      return (
        "NVIDIA’s prices are " +
        msrpList +
        ". RestockWire keeps a retailer’s own offers apart from marketplace sellers so you can compare like for like."
      );
    const best = tally(shipment).best;
    return (
      "NVIDIA’s price for the " +
      cards[m].name +
      " is " +
      retailList(m) +
      ". " +
      (best
        ? "The lowest in-stock price from a retailer itself right now is " +
          money(best.data!.price!) +
          " at " +
          theShop(best.offer.shop) +
          ", " +
          against(best.data!.price!, m) +
          ". "
        : "No retailer itself shows it in stock in the latest checks. ") +
      "The default alert limit is " +
      capLabel(defaultCap(m)) +
      " (+" +
      cards[m].capPercent +
      "%)."
    );
  }
  if (p.kind === "route-index")
    return (
      "Shipping is how all " +
      word(sellers.length) +
      " tracked retailers sell these cards. Best Buy can also open a queue for a card. A queue gives a chance to enter checkout when it opens. It never reserves the card."
    );
  if (p.route === "queue") {
    const read = queue.filter((c) => c.data);
    return (
      (inLine.length
        ? "RestockWire sees an open Best Buy queue on " +
          plural(inLine.length, "listing") +
          ": " +
          list([...new Set(inLine.map((c) => cards[c.offer.model].name))]) +
          "."
        : read.length && read.every((c) => c.data?.state === "closed")
          ? "Best Buy shows no open queue on " +
            plural(read.length, "tracked listing") +
            " in the latest RestockWire check."
          : "No open Best Buy queue for a graphics card is on record right now.") +
      " " +
      pathChecks.queue.tip
    );
  }
  if (p.kind === "live")
    return onlineAnswer(r) + " Set a price limit per card to hear only about offers you would take.";
  if (p.kind === "country")
    return (
      "For a new " +
      trio.replace(" and ", " or ") +
      " in the US, RestockWire checks " +
      allShops +
      ". " +
      (available.length
        ? "Start with " + theShop(available[0].offer.shop) + " for a current offer from the retailer itself."
        : "Set a price limit if you can wait for a restock.")
    );
  if (p.kind === "retailers")
    return (
      "RestockWire follows " +
      word(sellers.length) +
      " US retail catalogs for these cards, " +
      goods.length +
      " listings in all. An alert needs the retailer itself as the seller. " +
      list(notChecked) +
      " are outside this board."
    );
  if (p.kind === "brands")
    return (
      word(r.makers.length).replace(/^./, (c) => c.toUpperCase()) +
      " makers have " +
      trio +
      " listings on this board: " +
      list(r.makers.map((b) => (b === "nvidia" ? "NVIDIA with its Founders Edition" : brandNames[b]))) +
      ". Together they cover " +
      plural(r.families.length, "product line") +
      " and " +
      goods.length +
      " listings."
    );
  const tracked =
    "RestockWire tracks " +
    plural(goods.length, n.attr + " listing") +
    (s ? n.where : "") +
    (r.shops.length > 1 ? ": " + spread(goods, "shop") : "") +
    ".";
  if (p.kind === "offer" && m && s) return onlineAnswer(r) + " " + tracked + " " + sellerGuide[s].caveat;
  if (p.kind === "seller" && s) return onlineAnswer(r) + " " + sellerGuide[s].lead;
  if (p.kind === "model" && m)
    return onlineAnswer(r) + " NVIDIA’s price is " + retailList(m) + ". " + cards[m].memory + ".";
  if (p.kind === "brand" || p.kind === "card-brand" || p.kind === "line")
    return onlineAnswer(r) + " " + tracked + (s ? " " + sellerGuide[s].caveat : "");
  return onlineAnswer(r) + " " + pathChecks.shipping.tip;
}

export function questions(r: Report): Pair[] {
  const { p, goods, shops, ms, families } = r;
  const m = p.model,
    s = p.seller;
  const n = naming(p);
  if (p.topic) return guides[p.topic].faq;
  if (p.kind === "pricing")
    return [
      [
        "Is the graphics card plan a one-time purchase?",
        "No. The plan renews monthly until you cancel. An order from a retailer does not cancel RestockWire.",
      ],
      [
        "What does the plan cover?",
        "The " +
          trio +
          " at all " +
          word(sellers.length) +
          " tracked retailers, with a price limit for each card. Alerts arrive by email and, if you add it, Phone Push.",
      ],
      [
        "Can I use another RestockWire plan here?",
        "No. Graphics card alerts have their own subscription. You can use the same login, with separate selections and billing.",
      ],
      [
        "Does an alert guarantee a card?",
        "No. An alert reports a confirmed reading. Stock and price can change before you check out.",
      ],
    ];
  if (p.kind === "history")
    return [
      [
        "Does this show every card sold?",
        "No. The record holds public readings. A listing can sell out between checks, and a listing can change without a sale.",
      ],
      [
        "Can I predict the next restock from these times?",
        "No. A few dated entries are too little evidence for a schedule. All times are Eastern so changes at different retailers are comparable.",
      ],
      [
        "What counts as a restock here?",
        "A stretch in which the retailer itself had the listing to buy at one price. A price change starts a new entry. Marketplace offers are never counted.",
      ],
    ];
  if (p.kind === "prices")
    return [
      [
        "Is shipping included in the price?",
        "No. Prices are item prices in US dollars before tax, delivery and add-ons.",
      ],
      [
        "Can I set a limit under the default?",
        "Yes. Pick a preset or type an amount for each card. The lowest amount accepted is " + money(lowestPrice) + ".",
      ],
      [
        "Do marketplace offers set the in-stock low?",
        "No. Only offers from the retailer itself count. Marketplace offers are labeled and kept apart.",
      ],
    ];
  if (p.kind === "compare" && m && p.otherModel)
    return [
      [
        "Can I track both cards at once?",
        "Yes. One plan covers all three cards. Pick the ones you want and set each price limit separately.",
      ],
      [
        "What are the default price limits for the two?",
        "The defaults are " +
          list(ms.map((x) => capLabel(defaultCap(x)) + " for the " + cards[x].name)) +
          ". Change either one in the setup or in your alerts.",
      ],
      ["How do I tell the two apart on a listing?", ms.map((x) => cards[x].check).join(" ")],
    ];
  if (p.kind === "compare" && s && p.otherSeller)
    return [
      [
        "Will the two retailers show the same stock?",
        "No. RestockWire matches each retailer’s own listings. A card in stock at " +
          theShop(s) +
          " says nothing about " +
          theShop(p.otherSeller) +
          ".",
      ],
      [
        "Which price should I use?",
        "Compare the same exact model at both, sold by the retailer itself. Then compare the delivered totals to your ZIP.",
      ],
      [
        "How many listings are tracked at each?",
        "RestockWire tracks " + spread(goods, "shop").replace(/(\d+) at/g, "$1 listings at") + ".",
      ],
    ];
  if (p.kind === "method" && p.route)
    return [
      [
        "What should I do after " +
          (p.route === "queue" ? "an " : "a ") +
          routeLabel[p.route].toLowerCase() +
          " alert?",
        pathChecks[p.route].next,
      ],
      p.route === "queue"
        ? ["Does joining the queue reserve a card?", pathChecks.queue.tip]
        : [
            "Does a marketplace offer count as shipping stock?",
            "No. Only the retailer’s own new offer counts. A marketplace seller is labeled Third-party offer and never triggers an alert.",
          ],
      [
        "What does Tracking mean?",
        "The listing is on the watch list. It makes no claim about stock.",
      ],
    ];
  if ((p.kind === "line" || p.kind === "card-brand" || p.kind === "brand") && s) {
    // The same selection narrowed to one retailer: what it lists, where else to look, how to match a listing.
    const names = [...new Set(goods.map((o) => o.name))];
    const elsewhere = offers.filter(
      (o) =>
        o.shop !== s &&
        (!m || o.model === m) &&
        (!p.brand || o.brand === p.brand) &&
        (!p.line || o.line === p.line),
    );
    return [
      [
        "Which exact models does " + theShop(s) + " list?",
        plural(goods.length, "listing") +
          ": " +
          (names.length > 6 ? names.slice(0, 6).join(", ") + " and " + (names.length - 6) + " more" : list(names)) +
          (goods.length === 1 ? ". It has its own " : ". Each has its own ") +
          sellerGuide[s].alias +
          " in the table.",
      ],
      [
        "Where else " + (p.kind === "line" && !n.many ? "is " + n.one : "are " + n.noun) + " checked?",
        elsewhere.length
          ? "RestockWire also tracks " +
            spread(elsewhere, "shop").replace(/^\d+/, (k) => plural(+k, "listing")) +
            "."
          : "Nowhere else on this board.",
      ],
      [
        "How do I match a listing at " + theShop(s) + "?",
        "Use the " +
          sellerGuide[s].alias +
          " in the table. " +
          (m ? cards[m].check : "Prebuilt PCs and used cards are separate listings."),
      ],
      [
        "Can I get alerts for " + theShop(s) + " only?",
        "Alerts are set per card and cover every tracked retailer. The alert names the retailer and the price, and the price limit narrows what you hear about.",
      ],
    ];
  }
  if (p.kind === "line" || p.kind === "card-brand" || p.kind === "brand") {
    const maker = p.brand === "nvidia" ? "Founders Edition" : brandNames[p.brand!];
    const names = [...new Set(goods.map((o) => o.name))];
    return [
      [
        p.kind === "line" && !n.many ? "Where is " + n.one + " checked?" : "Where are " + n.noun + " checked?",
        shops.length === 1
          ? "At " + theShop(shops[0]) + " only: " + plural(goods.length, "listing") + "."
          : "At " +
            word(shops.length) +
            " retailers: " +
            spread(goods, "shop").replace(/^\d+/, (k) => plural(+k, "listing")) +
            ".",
      ],
      p.kind === "line"
        ? [
            "Which exact models are tracked?",
            (names.length > 6 ? names.slice(0, 6).join(", ") + " and " + (names.length - 6) + " more" : list(names)) +
              ". Variants of one model can have separate listings.",
          ]
        : p.brand === "nvidia"
          ? [
              "Which Founders Edition cards are tracked?",
              list(ms.map((x) => cards[x].name)) + ". Each one has its own page with every listing.",
            ]
          : [
              "Which " + maker + " product lines are tracked?",
              list(families.map((l) => (founders(l) ? l.name : l.name.slice(brandNames[l.brand].length + 1)))) +
                ". Each line has its own page with every listing.",
            ],
      [
        "Can I get alerts for " + (p.kind === "line" ? "this line" : "this brand") + " only?",
        "Alerts are set per card, not per brand. A picked card covers every tracked listing of it, these included, and the price limit narrows what you hear about.",
      ],
    ];
  }
  if (s)
    return [
      [
        "How do I match " + (m ? "this card" : "a card") + " at " + theShop(s) + "?",
        m
          ? "Use the " + sellerGuide[s].alias + " in the table. " + cards[m].check
          : "Match the card, the full model name and the " +
            sellerGuide[s].alias +
            " in the table. Prebuilt PCs and used cards are separate listings.",
      ],
      [
        "Does the displayed price guarantee checkout?",
        "No. A price can stay on the page after a sellout. Check stock, seller and total in the cart.",
      ],
      [
        "What triggers an alert at " + theShop(s) + "?",
        TheShop(s) +
          " itself selling a picked card new, at or under your price limit. " +
          (s === "best-buy"
            ? "An open Best Buy queue on a tracked listing also alerts."
            : "A marketplace seller on the page never triggers one."),
      ],
    ];
  if (m)
    return [
      ["What should I check on the listing?", cards[m].check],
      [
        "How many " + cards[m].name + " listings are tracked?",
        goods.length + " in all: " + spread(goods, "shop") + ".",
      ],
      [
        "Can I also watch the other cards?",
        "Yes. One plan covers all three. Keep this card picked, add the others and set a price limit for each.",
      ],
    ];
  return [
    [
      "Are the public graphics card pages free?",
      "Yes. Stock, prices and the restock record are open without an account. The subscription adds alerts for the cards you pick.",
    ],
    [
      "What does Tracking mean?",
      "The listing is on the watch list. This status makes no claim about whether the retailer has the card.",
    ],
    [
      "Which cards and retailers are covered?",
      "The " +
        trio +
        " at " +
        allShops +
        ". Founders Edition listings are checked at " +
        list(foundersShops.map(theShop)) +
        ".",
    ],
  ];
}
