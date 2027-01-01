import {
  brandNames,
  brands,
  cards,
  fastChecks,
  gpuBase,
  gpuRoot,
  money,
  photo,
  planName,
  prices,
  routeLabel,
  sellers,
  shopNames,
} from "./catalog";
import { reportNote } from "./reportArchive";
import { lineBySlug, offers } from "./listings";
import { type PageSpec, brandCardPath, corePages, crumbs, leftovers, lineLabel, theShop, trio } from "./pages";
import { type Report, answer, list, plural, tally } from "./report";
import { allQuestions } from "./record";
import { allShops, guides, sellerGuide, word } from "./buyer";
import { WEBSITE_ID, ORG_ID } from "../seo/siteLd";
import {
  brandRoot,
  cardPath,
  catalogPath,
  compareRoot,
  helpRoot,
  historyRoot,
  listingPath,
  priceRoot,
  pricing,
  retailPath,
  routeRoot,
  us,
} from "./paths";

const absolute = (path: string) => gpuBase + path;
export const editorialDate = "2026-12-30";
export const editorialDay = "Dec 30, 2026";
function shorten(s: string) {
  if (s.length <= 164) return s;
  const t = s.slice(0, 161);
  return t.slice(0, t.lastIndexOf(" ")) + "…";
}
const scoped = (p: PageSpec) =>
  offers.filter(
    (o) =>
      (!p.model || o.model === p.model || o.model === p.otherModel) &&
      (!p.seller || o.shop === p.seller || o.shop === p.otherSeller) &&
      (!p.brand || o.brand === p.brand) &&
      (!p.line || o.line === p.line) &&
      (!p.sku || o.sku === p.sku),
  );
const shopsOf = (p: PageSpec) => {
  const found = scoped(p);
  return sellers.filter((s) => found.some((o) => o.shop === s));
};
export function pageDescription(p: PageSpec) {
  const { model: m, seller: s, route: t } = p;
  const name = m ? cards[m].name : trio;
  const count = scoped(p).length;
  const places = shopsOf(p);
  if (p.topic) return shorten(guides[p.topic].answer);
  if (p.kind === "pricing")
    return (
      "Graphics card alerts are $" +
      prices[0] +
      " a month: the " +
      trio +
      " at " +
      word(sellers.length) +
      " US retailers, a price limit per card, email and Phone Push. Renews monthly until canceled."
    );
  if (p.kind === "compare" && !p.otherModel && !p.otherSeller)
    return (
      "Compare the " +
      trio +
      " two at a time, and the " +
      word(sellers.length) +
      " tracked US retailers pair by pair: listings, stock from the retailer itself and prices."
    );
  if (p.kind === "compare")
    return shorten(
      p.heading +
        (p.otherModel
          ? " Compare NVIDIA’s prices, memory and power, the listings in stock now and dated restocks before you choose."
          : p.otherSeller
            ? " Compare listings tracked, cards in stock from each retailer itself, lowest prices and dated restocks."
            : ""),
    );
  if (p.kind === "history")
    return shorten(
      name +
        " restock history " +
        (s ? "at " + theShop(s) : "across " + word(sellers.length) + " US retailers") +
        ". See the listing, the price and the time of each restock on record, sold by the retailer itself.",
    );
  if (p.kind === "prices")
    return shorten(
      m
        ? name +
            " prices at US retailers against NVIDIA’s " +
            money(cards[m].msrp) +
            " price: the lowest in-stock price per retailer, the spread per brand and line, and alert limit presets."
        : "US prices for the " +
            trio +
            " against NVIDIA’s prices: the lowest in-stock price per card and retailer, with marketplace sellers kept apart.",
    );
  if (p.kind === "offer" && s && m)
    return shorten(
      name +
        " at " +
        theShop(s) +
        " · " +
        plural(count, "listing") +
        " tracked. See which are in stock from the retailer itself, each price against NVIDIA’s " +
        money(cards[m].msrp) +
        " and recent restocks.",
    );
  if (p.sku && m && s) {
    const o = scoped(p)[0];
    return shorten(
      o.name +
        " at " +
        theShop(s) +
        " · " +
        sellerGuide[s].alias +
        " " +
        o.sku +
        (o.mpn ? " · " + o.mpn : "") +
        ". See whether the retailer itself has it in stock, its price against NVIDIA’s " +
        money(cards[m].msrp) +
        " and earlier reports.",
    );
  }
  if (p.kind === "line" && m && p.line) {
    const line = lineBySlug.get(p.line)!;
    const title = lineLabel(line, m);
    return shorten(
      (leftovers(line) ? "O" + title.slice(1) : title) +
        " · " +
        plural(count, "listing") +
        " at " +
        list(places.map(theShop)) +
        ". See stock from the retailer itself, each price against NVIDIA’s " +
        money(cards[m].msrp) +
        " and recent restocks.",
    );
  }
  if (p.kind === "card-brand" && m && p.brand)
    return shorten(
      brandNames[p.brand] +
        " " +
        name +
        " cards" +
        (s ? " at " + theShop(s) : "") +
        " · " +
        plural(count, "listing") +
        " in " +
        plural(new Set(scoped(p).map((o) => o.line)).size, "product line") +
        ". See which are in stock from a retailer itself, prices against NVIDIA’s " +
        money(cards[m].msrp) +
        " and restocks.",
    );
  if (p.kind === "brand" && p.brand)
    return shorten(
      (p.brand === "nvidia" ? "NVIDIA Founders Edition" : brandNames[p.brand] + " " + trio) +
        " cards · " +
        plural(count, "listing") +
        " at " +
        list(places.map(theShop)) +
        ". See stock by product line, prices against NVIDIA’s and restocks.",
    );
  if (p.kind === "method" && t)
    return shorten(
      p.heading +
        " Check " +
        routeLabel[t].toLowerCase() +
        " records, listing numbers and the steps to take after an alert.",
    );
  if (p.kind === "seller" && s) return shorten(p.heading + " " + sellerGuide[s].lead);
  if (p.kind === "model" && m)
    return shorten(
      name +
        " stock at " +
        word(places.length) +
        " US retailers · " +
        plural(count, "listing") +
        " tracked. " +
        cards[m].memory +
        ", NVIDIA’s price " +
        money(cards[m].msrp) +
        ". See in-stock listings, prices and restocks.",
    );
  if (p.kind === "live")
    return (
      "Track the " +
      trio +
      " at " +
      word(sellers.length) +
      " US retailers. See listings in stock from the retailer itself, prices against NVIDIA’s and restocks. Alerts are $" +
      prices[0] +
      " a month."
    );
  const total = plural(offers.length, "listing");
  const six = word(sellers.length);
  if (p.kind === "catalog")
    return (
      "The " +
      trio +
      " by memory, power and NVIDIA’s price. Open a card for its stock, its prices and its restock history."
    );
  if (p.kind === "retailers")
    return (
      "The " +
      six +
      " US retailers RestockWire checks for the " +
      trio +
      ": listings tracked, cards in stock from the retailer itself and how each one sells."
    );
  if (p.kind === "brands")
    return shorten(
      trio +
        " cards from " +
        list(brands.map((b) => brandNames[b])) +
        ", grouped by product line: listings tracked and stock from the retailer itself.",
    );
  if (p.kind === "route-index")
    return (
      "Two ways to buy a graphics card online: shipping from " +
      six +
      " US retailers and the Best Buy queue. See which listings each check covers."
    );
  if (p.kind === "guides")
    return "Guides to graphics card alerts: price limits, NVIDIA’s prices, the Founders Edition, the Best Buy queue, marketplace sellers and how stock is checked.";
  return (
    "Where to buy the " +
    trio.replace(" and ", " or ") +
    " in the US: " +
    total +
    " at " +
    six +
    " retailers, each with its seller, its price against NVIDIA’s and its last check."
  );
}
const compactLinks = [
  gpuRoot,
  us,
  catalogPath,
  retailPath,
  brandRoot,
  priceRoot,
  historyRoot,
  routeRoot,
  compareRoot,
  pricing,
  helpRoot,
  helpRoot + "/stock-checks",
  helpRoot + "/tracked-retailers",
];
/** The graphics card section of llms.txt (compact) and llms-full.txt (every page). Same shape as the PS5 one. */
export function gpuLinks(full = false) {
  return (
    "\n\n## Graphics cards in the United States\n\n" +
    "Graphics card " +
    planName(prices[0]) +
    " ($" +
    prices[0] +
    "/month) covers the " +
    trio +
    " at " +
    allShops +
    ", with a price limit for each card. The monthly plan renews until canceled. The graphics card subscription is separate from other RestockWire plans.\n\n" +
    "Monitored member listings are checked " +
    fastChecks +
    ". Check time is separate from confirmation and Phone Push or email delivery. Availability is not guaranteed. A listing shown without a check time carries its last confirmed state. An alert needs the retailer itself as the seller, at or under the member’s price limit. A marketplace seller never triggers an alert. A Best Buy queue does not reserve a card.\n\n" +
    reportNote() +
    "\n\n" +
    corePages
      .filter((p) => full || compactLinks.includes(p.path) || p.kind === "model")
      .map((p) => "- [" + p.title + "](" + absolute(p.path) + ")")
      .join("\n") +
    "\n- [Card, retailer, brand and product line sitemap](" +
    gpuBase +
    "/sitemap-gpu.xml)\n"
  );
}
export function schema(r: Report) {
  const { p } = r;
  const url = absolute(p.path),
    name = p.title,
    desc = answer(r);
  const page = {
    "@type": "WebPage",
    "@id": url + "#page",
    url,
    name,
    description: desc,
    inLanguage: "en-US",
    dateModified: editorialDate,
    isPartOf: { "@id": WEBSITE_ID },
    publisher: { "@id": ORG_ID },
    breadcrumb: { "@id": url + "#trail" },
    hasPart: { "@id": url + "#faq" },
  };
  const trail = {
    "@type": "BreadcrumbList",
    "@id": url + "#trail",
    itemListElement: crumbs(p).map((q, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: q.name,
      item: absolute(q.href),
    })),
  };
  const faq = {
    "@type": "FAQPage",
    "@id": url + "#faq",
    inLanguage: "en-US",
    isPartOf: { "@id": url + "#page" },
    mainEntity: allQuestions(r).map(([name, text]) => ({
      "@type": "Question",
      name,
      acceptedAnswer: { "@type": "Answer", text },
    })),
  };
  const graph: object[] = [page, trail, faq];
  if (p.kind === "guide")
    graph.push({
      "@type": "Article",
      mainEntityOfPage: { "@id": url + "#page" },
      headline: p.heading,
      description: desc,
      dateModified: editorialDate,
      datePublished: editorialDate,
      inLanguage: "en-US",
      author: { "@id": ORG_ID },
      publisher: { "@id": ORG_ID },
    });
  if (p.kind === "pricing")
    graph.push({
      "@type": "Service",
      name: "RestockWire graphics card stock alerts",
      url,
      provider: { "@id": ORG_ID },
      areaServed: "US",
      description: desc,
      offers: prices.map((tier) => ({
        "@type": "Offer",
        name: "Graphics card " + planName(tier),
        price: tier,
        priceCurrency: "USD",
        url,
        description:
          "Stock and queue alerts for the " +
          trio +
          " with a price limit per card. Automatically renews monthly until canceled.",
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          price: tier,
          priceCurrency: "USD",
          billingDuration: "P1M",
          unitText: "month",
        },
      })),
    });
  if (["catalog", "live", "country", "retailers", "seller", "brands", "brand"].includes(p.kind))
    graph.push({
      "@type": "ItemList",
      name: "NVIDIA GeForce RTX graphics cards",
      itemListElement: r.ms.map((m, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: cards[m].name,
        url: absolute(p.seller ? listingPath(m, p.seller) : p.brand ? brandCardPath(m, p.brand) : cardPath(m)),
        image: absolute(photo(m)),
      })),
    });
  // A product node only where the page is one card and a retailer itself has it to buy in a current reading.
  // No reading, a stale one, a sold-out listing or a marketplace seller: no product node at all.
  const m = p.model && !p.otherModel ? p.model : undefined;
  if (m && ["model", "offer", "card-brand", "line"].includes(p.kind)) {
    const t = tally(r.shipment);
    const costs = t.open.flatMap((c) => (c.data!.price ? [c.data!.price] : []));
    if (costs.length) {
      const line = p.line ? lineBySlug.get(p.line) : undefined;
      graph.push({
        "@type": "Product",
        "@id": url + "#product",
        name: p.sku
          ? r.goods[0].name
          : line && !leftovers(line)
            ? (line.brand === "nvidia" ? "NVIDIA " : "") + lineLabel(line, m)
            : p.brand
              ? brandNames[p.brand] + " GeForce " + cards[m].name
              : cards[m].full,
        category: "Graphics cards",
        brand: { "@type": "Brand", name: p.brand ? brandNames[p.brand] : "NVIDIA" },
        image: absolute(photo(m)),
        offers: {
          "@type": "AggregateOffer",
          url,
          priceCurrency: "USD",
          lowPrice: (Math.min(...costs) / 100).toFixed(2),
          highPrice: (Math.max(...costs) / 100).toFixed(2),
          offerCount: costs.length,
          availability: "https://schema.org/InStock",
          itemCondition: "https://schema.org/NewCondition",
          ...(p.seller ? { seller: { "@type": "Organization", name: shopNames[p.seller] } } : {}),
        },
      });
    }
  }
  return { "@context": "https://schema.org", "@graph": graph };
}
