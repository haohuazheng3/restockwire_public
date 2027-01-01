import { fastChecks, goldBase, groupInfo, mintNames, photo, planName, prices, shop } from "./catalog";
import { listings } from "./listings";
import { type PageSpec, corePages, covered, crumbs, scopeName } from "./pages";
import { type Report, answer } from "./report";
import { allQuestions } from "./record";
import { groupList, guides, recordDay } from "./buyer";
import { carried } from "./store";
import { WEBSITE_ID, ORG_ID } from "../seo/siteLd";
import {
  helpRoot,
  itemPath,
  listingsRoot,
  mintRoot,
  priceHistoryRoot,
  priceRoot,
  pricing,
  restockRoot,
  selloutRoot,
  typeRoot,
  us,
  weightRoot,
} from "./paths";
import { goldRoot } from "./catalog";

const absolute = (path: string) => goldBase + path;
export const editorialDate = "2027-01-01";
export const editorialDay = "Jan 1, 2027";
function shorten(s: string) {
  if (s.length <= 164) return s;
  const t = s.slice(0, 161);
  return t.slice(0, t.lastIndexOf(" ")) + "…";
}
export function pageDescription(p: PageSpec) {
  const what = scopeName(p),
    n = covered(p).length;
  if (p.topic) return shorten(guides[p.topic].answer);
  switch (p.kind) {
    case "pricing":
      return (
        shop +
        " gold alerts are $" +
        prices[0] +
        " a month: " +
        groupList +
        ", a price limit per group, email and Phone Push. Renews monthly until canceled."
      );
    case "guides":
      return "Short guides to " + shop + " gold: purchase limits, delivery and signature, cash back, price per ounce, and how RestockWire alerts and price limits work.";
    case "live":
      return "Live " + shop + " gold bar and coin stock online: which listings can be ordered now, " + shop + "’s price, the price per ounce, and restock alerts with a price limit.";
    case "country":
      return shop + " gold in the US, listing by listing: in stock or not online, today’s price, the price per troy ounce and each restock on record.";
    case "catalog":
      return "All " + n + " gold bars and coins " + shop + " lists online, by weight and mint, each with its stock state, " + shop + "’s price and the price per troy ounce.";
    case "types":
      return shop + " gold in four groups, " + groupList + ": how many listings each has, what is in stock and the lowest price per ounce.";
    case "weights":
      return shop + " gold bars by weight, from 2.5 grams to 10 ounces: the listings of each size, what is in stock online and the price per troy ounce.";
    case "mints":
      return shop + " gold by mint and refiner: PAMP Suisse, Argor-Heraeus, The Perth Mint and more, with listings, stock online and prices for each.";
    case "item":
      return shorten(
        covered(p)[0].name +
          ", " +
          shop +
          " item " +
          p.sku +
          ": in stock or not online, " +
          shop +
          "’s price, the price per troy ounce and each restock on record. Alerts by email and Phone Push.",
      );
    case "prices":
      return shorten(
        "Prices for " + what + " at " + shop + ", per troy ounce and lowest first, with each listing’s own price and how far it sits over the lowest.",
      );
    case "price-history":
      return shorten("Each change of " + shop + "’s price for " + what + " on record: the listing, the old and new price and the time, since " + recordDay + ".");
    case "restocks":
      return shorten("Each restock of " + what + " at " + shop + " on record: the listing, the price, the time and how long it stayed in stock, since " + recordDay + ".");
    case "sell-outs":
      return shorten("How long " + what + " stayed in stock at " + shop + " after each restock on record, with the median and every restock listed.");
    default:
      return shorten(
        what.charAt(0).toUpperCase() +
          what.slice(1) +
          " at " +
          shop +
          " online: " +
          n +
          " listings with stock state, price and price per ounce, the restock record, and alerts with a price limit.",
      );
  }
}
const compactLinks = [
  goldRoot,
  us,
  listingsRoot,
  typeRoot,
  weightRoot,
  mintRoot,
  priceRoot,
  priceHistoryRoot,
  restockRoot,
  selloutRoot,
  pricing,
  helpRoot,
  helpRoot + "/how-alerts-work",
  helpRoot + "/price-limits",
];
/** The gold section of llms.txt (compact) and llms-full.txt (every page). Same shape as the other boards. */
export function goldLinks(full = false) {
  return (
    "\n\n## " +
    shop +
    " gold in the United States\n\n" +
    shop +
    " gold " +
    planName(prices[0]) +
    " ($" +
    prices[0] +
    "/month) covers the gold bars and gold coins " +
    shop +
    " sells online, in four groups: " +
    groupList +
    ". Each group has a price limit, measured against the lowest " +
    shop +
    " price for the same weight in that group. The monthly plan renews until canceled. The gold subscription is separate from other RestockWire plans.\n\n" +
    "Monitored member listings are checked " +
    fastChecks +
    ". Check time is separate from confirmation and Phone Push or email delivery. Availability is not guaranteed. A listing shown without a check time carries its last state. Prices are " +
    shop +
    "’s listed prices, compared with each other per troy ounce. The restock record begins on " +
    recordDay +
    ". RestockWire is independent, isn’t affiliated with " +
    shop +
    " and doesn’t sell gold.\n\n" +
    corePages
      .filter((p) => full || compactLinks.includes(p.path) || p.kind === "type")
      .map((p) => "- [" + p.title + "](" + absolute(p.path) + ")")
      .join("\n") +
    "\n- [Gold listing, weight and mint sitemap](" +
    goldBase +
    "/sitemap-gold.xml)\n"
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
      name: "RestockWire " + shop + " gold stock alerts",
      url,
      provider: { "@id": ORG_ID },
      areaServed: "US",
      description: desc,
      offers: prices.map((tier) => ({
        "@type": "Offer",
        name: shop + " gold " + planName(tier),
        price: tier,
        priceCurrency: "USD",
        url,
        description: "Restock alerts for " + groupList + " with a price limit per group. Automatically renews monthly until canceled.",
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          price: tier,
          priceCurrency: "USD",
          billingDuration: "P1M",
          unitText: "month",
        },
      })),
    });
  if (["catalog", "type", "weight", "mint", "mint-weight"].includes(p.kind))
    graph.push({
      "@type": "ItemList",
      name: p.title,
      itemListElement: r.rows.map(({ l }, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: l.name,
        url: absolute(itemPath(l)),
      })),
    });
  // A product node only on the page of one listing, and only while a current reading says Costco has it to buy at
  // a known price. No reading, a carried one or a sold-out listing: no product node at all.
  if (p.kind === "item") {
    const { l, d } = r.rows[0];
    if (d && !carried(d) && d.state === "available" && d.price)
      graph.push({
        "@type": "Product",
        "@id": url + "#product",
        name: l.name,
        sku: l.sku,
        category: l.kind === "coin" ? "Gold coins" : "Gold bars",
        ...(l.mint === "other" ? {} : { brand: { "@type": "Brand", name: mintNames[l.mint] } }),
        image: absolute(photo(l.group)),
        description: groupInfo[l.group].one + ", " + l.weight + ", " + shop + " item " + l.sku,
        offers: {
          "@type": "Offer",
          url,
          priceCurrency: "USD",
          price: (d.price / 100).toFixed(2),
          availability: "https://schema.org/InStock",
          itemCondition: "https://schema.org/NewCondition",
          seller: { "@type": "Organization", name: shop },
        },
      });
  }
  return { "@context": "https://schema.org", "@graph": graph };
}
export const listingCount = listings.length;
