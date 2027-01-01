import {
  psBase,
  psRoot,
  label,
  consoles,
  photo,
  prices,
  planName,
  shopNames,
  routeLabel,
  item,
  fastChecks,
} from "./catalog";
import { reportNote } from "./reportArchive";
import { type PageSpec, corePages, crumbs } from "./pages";
import { type Report, answer } from "./report";
import { allQuestions } from "./record";
import { guides, sellerGuide } from "./buyer";
import { regions, scopedPath, storePath } from "./directory";
import { locationName } from "./places";
import { WEBSITE_ID, ORG_ID } from "../seo/siteLd";
import {
  pricing,
  catalogPath,
  consolePath,
  listingPath,
  priceRoot,
  compareRoot,
  helpRoot,
  retailPath,
  localPath,
  routeRoot,
  historyRoot,
  us,
} from "./paths";

const absolute = (path: string) => psBase + path;
export const editorialDate = "2026-12-26";
function shorten(s: string) {
  if (s.length <= 164) return s;
  const t = s.slice(0, 161);
  return t.slice(0, t.lastIndexOf(" ")) + "…";
}
export function pageDescription(p: PageSpec) {
  const { model: m, seller: s, route: t, geo: g } = p;
  const name = m ? label(m) : "PS5 Slim Disc, Digital and Pro";
  const a = g?.store;
  if (p.kind === "history" && g)
    return shorten(
      "PS5 restocks in " +
        g.name +
        ": which Target stores and Costco warehouses restocked, when in the day they were first seen, and the record by console.",
    );
  if (g?.retailer)
    return shorten(
      "See " +
        name +
        " at " +
        g.sites.length +
        " " +
        shopNames[g.retailer] +
        " locations in " +
        g.name +
        ". Compare " +
        (g.retailer === "target" ? "pickup eligibility by TCIN" : "walk-in availability by bundle number") +
        ", local stock history and nearby alternatives.",
    );
  if (a)
    return shorten(
      name +
        " " +
        (a.shop === "costco" ? "bundle stock" : "pickup") +
        " at " +
        g.name +
        ", " +
        a.address +
        ", " +
        a.city +
        ", " +
        a.state +
        " " +
        a.zip +
        ". " +
        (m ? sellerGuide[a.shop].alias + " " + item(a.shop, m).sku + ". " : "") +
        "See recent checks and nearby options.",
    );
  if (g)
    return shorten(
      "Compare " +
        name +
        " at " +
        g.sites.length +
        " listed " +
        (g.sites.length === 1 ? "location" : "locations") +
        " in " +
        g.name +
        ". Check store numbers, item IDs, local availability, ZIP search and shipping alternatives.",
    );
  if (p.topic) return shorten(guides[p.topic].answer);
  if (p.kind === "pricing")
    return "PS5 Standard is $5/month. Plus is $8/month for online and up to three verified local stores. Both renew monthly until canceled. Compare checks and plans.";
  if (p.kind === "compare")
    return shorten(
      p.heading +
        " Compare purchase options, edition details, current listings and dated stock changes before you choose.",
    );
  if (p.kind === "history")
    return shorten(
      name +
        " restock history " +
        (s ? "at " + shopNames[s] : "across US retailers") +
        ". See the seller, item number, buying method, price and observation time for recent public records.",
    );
  if (p.kind === "prices")
    return shorten(
      name +
        " US retail prices, observed first-party lows and third-party listings. Compare standalone prices with Costco bundle quotes and check current availability.",
    );
  if (p.kind === "offer" && s && m)
    return shorten(
      name +
        " at " +
        shopNames[s] +
        " · " +
        sellerGuide[s].alias +
        " " +
        item(s, m).sku +
        ". Check " +
        item(s, m)
          .paths.map((v) => routeLabel[v].toLowerCase())
          .join(" and ") +
        ", recent observations and alert options.",
    );
  if (p.kind === "method" && t)
    return shorten(
      p.heading +
        " Check " +
        routeLabel[t].toLowerCase() +
        " records, model numbers and the steps to take after an alert.",
    );
  if (p.kind === "seller" && s) return shorten(p.heading + " " + sellerGuide[s].lead);
  if (p.kind === "stores")
    return m
      ? name +
          " near me by ZIP, city or store. Compare Target pickup for TCIN " +
          item("target", m).sku +
          " with Costco bundle " +
          item("costco", m).sku +
          " and see recent local observations."
      : "Search US Target pickup and Costco warehouse inventory by state, city, store number and PS5 edition. See dated results, directions and nearby alternatives.";
  if (p.kind === "live")
    return "Track PS5 Slim Disc, Slim Digital and Pro in the US. Check shipping offers, store pickup, Costco bundles and price history. Monthly alerts start at $5.";
  return shorten(
    p.heading +
      " Explore PS5 Slim Disc, Slim Digital and Pro in the US with price and stock information from RestockWire.",
  );
}
const compactLinks = [
  psRoot,
  us,
  catalogPath,
  retailPath,
  priceRoot,
  historyRoot,
  localPath,
  routeRoot,
  compareRoot,
  pricing,
  helpRoot,
  helpRoot + "/stock-checks",
];
export function psLinks(full = false) {
  return (
    "\n\n## PlayStation 5 in the United States\n\n" +
    "PS5 Standard ($5/month) covers selected online listings for all three models. Plus ($8/month) adds up to three verified Target pickup or Costco warehouse locations. Monthly plans renew until canceled. PS5 and Pokémon subscriptions are separate.\n\n" +
    "Monitored member listings are checked " +
    fastChecks +
    ". Check time is separate from confirmation and Phone Push or email delivery. Availability is not guaranteed. A listing shown without a check time carries its last confirmed state. Store pickup, walk-in stock and online queues are distinct.\n\n" +
    reportNote() +
    "\n\n" +
    corePages
      .filter((p) => full || compactLinks.includes(p.path) || p.kind === "model")
      .map((p) => "- [" + p.title + "](" + absolute(p.path) + ")")
      .join("\n") +
    "\n- [Regional, city, store and console sitemap](" +
    psBase +
    "/sitemap-ps5.xml)\n"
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
    ...(p.geo?.store ? { about: { "@id": absolute(p.geo.path) + "#location" } } : {}),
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
      name: "RestockWire PS5 stock alerts",
      url,
      provider: { "@id": ORG_ID },
      areaServed: "US",
      description: desc,
      offers: prices.map((tier) => ({
        "@type": "Offer",
        name: "PS5 " + planName(tier),
        price: tier,
        priceCurrency: "USD",
        url,
        description:
          (tier === 5 ? "Online stock and queue alerts. " : "Online alerts and up to three eligible local stores. ") +
          "Automatically renews monthly until canceled.",
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          price: tier,
          priceCurrency: "USD",
          billingDuration: "P1M",
          unitText: "month",
        },
      })),
    });
  if (p.geo?.store) {
    const s = p.geo.store;
    graph.push({
      "@type": "Store",
      "@id": absolute(p.geo.path) + "#location",
      name: p.geo.name,
      url: s.url,
      identifier: s.id,
      branchCode: s.id,
      parentOrganization: { "@type": "Organization", name: shopNames[s.shop] },
      address: {
        "@type": "PostalAddress",
        streetAddress: s.address,
        addressLocality: s.city,
        addressRegion: s.state,
        postalCode: s.zip,
        addressCountry: "US",
      },
      ...(s.phone ? { telephone: s.phone } : {}),
      ...(!s.estimated ? { geo: { "@type": "GeoCoordinates", latitude: s.lat, longitude: s.lng } } : {}),
    });
  } else if (p.kind === "history" && p.geo) {
    const l = r.lines,
      since = r.restocks.length ? Math.min(...(r.s.restocks ?? []).map((x) => x[2])) : 0;
    if (l && !l.none && since)
      graph.push(
        {
          "@type": "Dataset",
          "@id": url + "#dataset",
          name: "PS5 restocks at stores in " + p.geo.name,
          description: [l.count, l.timing].filter(Boolean).join(" "),
          url,
          creator: { "@id": ORG_ID },
          isAccessibleForFree: true,
          temporalCoverage: new Date(since).toISOString().slice(0, 10) + "/..",
          spatialCoverage: { "@type": "Place", name: p.geo.name + ", US" },
          variableMeasured: [
            "Restocks per store",
            "Restocks per part of the day, local store time",
            "Restocks per console",
          ],
          size: l.shape.n.toLocaleString("en-US") + " restocks",
          inLanguage: "en-US",
        },
        {
          "@type": "ItemList",
          "@id": url + "#stores",
          name: "Stores in " + p.geo.name + " with a PS5 restock on record",
          numberOfItems: l.shape.stores.length,
          itemListElement: l.shape.stores.slice(0, 30).map((t, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: locationName(t.place),
            url: absolute(storePath(t.place)),
          })),
        },
      );
  } else if (p.geo || p.kind === "stores") {
    const children = p.geo?.children ?? regions;
    graph.push({
      "@type": "ItemList",
      "@id": url + "#places",
      name: p.heading,
      numberOfItems: children.length,
      itemListElement: children.map((q, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: q.name,
        url: absolute(scopedPath(q.path, p.model)),
      })),
    });
  }
  if (["catalog", "live", "country", "retailers", "seller"].includes(p.kind))
    graph.push({
      "@type": "ItemList",
      name: "PlayStation 5 consoles",
      itemListElement: r.ms.map((m, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: consoles[m].name,
        url: absolute(p.seller ? listingPath(m, p.seller) : consolePath(m)),
        image: absolute(photo(m)),
      })),
    });
  return { "@context": "https://schema.org", "@graph": graph };
}
