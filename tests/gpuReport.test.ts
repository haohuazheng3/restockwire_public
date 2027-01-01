// What a graphics card page shows comes from report(): the listings in scope, their current public readings and the
// record. RW_GPU_DUMP=<dir> npm test -- tests/gpuReport.test.ts also writes every page's text there, for reading.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { Content, liveKind, related } from "../src/components/gpu/Content";
import {
  cadence,
  cards,
  fastChecks,
  fastChecksTag,
  foundersCadence,
  models,
  msrpSource,
  sellers,
} from "../src/lib/gpu/catalog";
import { byKey, listed, offers } from "../src/lib/gpu/listings";
import { corePages, pageFor } from "../src/lib/gpu/pages";
import { answer, against, ordered, percentOver, report, rowsOf, tally, versus } from "../src/lib/gpu/report";
import { allQuestions } from "../src/lib/gpu/record";
import { foundersShops, guides, notChecked, purposeOf, sellerGuide } from "../src/lib/gpu/buyer";
import { gpuLinks, pageDescription, schema } from "../src/lib/gpu/seo";
import { reading } from "../src/lib/gpu/signals";
import { at, empty, hour, offers as o, sample } from "./gpuSample";

vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => "/gpu",
  notFound: () => {
    throw Error("404");
  },
}));
const page = (path: string) => {
  const p = pageFor(path);
  if (!p) throw new Error("no page " + path);
  return p;
};
const unescape = (s: string) =>
  s
    .replaceAll("&amp;", "&")
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&gt;", ">")
    .replaceAll("&lt;", "<");
const text = (html: string) => unescape(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
type Node = { "@type": string; [key: string]: unknown };
const graph = (path: string, data = sample()) => schema(report(page(path), data))["@graph"] as Node[];
const product = (path: string, data = sample()) => graph(path, data).find((g) => g["@type"] === "Product");

describe("graphics card report", () => {
  it("counts only a current reading in which the retailer itself sells the listing", () => {
    const r = report(page("/gpu/us/cards/rtx-5090/newegg"), sample());
    expect(r.goods).toHaveLength(listed("newegg", "5090").length);
    expect(r.shipment).toHaveLength(r.goods.length);
    expect(r.queue).toHaveLength(0);
    expect(r.available.map((c) => c.offer.key).sort()).toEqual([o.ne5090.key, o.ne5090b.key].sort());
    expect(r.other.map((c) => c.offer.key)).toEqual([o.ne5090c.key]);
    expect(r.out.map((c) => c.offer.key)).toEqual([o.ne5090d.key]);
    expect(r.good).toHaveLength(5);
    const t = tally(r.cells);
    expect(t).toMatchObject({ tracked: r.goods.length, read: 5, market: 1, out: 1, off: 1, queue: 0 });
    expect(t.best?.data?.price).toBe(289999);
    expect(t.checked).toBe(at - 50_000);
    const lead = answer(r);
    expect(lead).toContain("RestockWire found 2 RTX 5090 listings in stock from the retailer itself at Newegg.");
    expect(lead).toContain("The lowest is $2,899.99, $900.99 (45%) over NVIDIA’s $1,999.00 price.");
    expect(lead).toContain("1 listing had only a marketplace seller.");
    expect(lead).toContain("RestockWire tracks " + r.goods.length + " RTX 5090 listings at Newegg.");
  });

  it("never presents a marketplace seller, a stale reading or an unread listing as stock", () => {
    const only = report(page("/gpu/us/cards/rtx-5080/walmart"), sample());
    expect(only.available).toHaveLength(0);
    expect(only.other).toHaveLength(1);
    expect(answer(only)).toContain("no confirmed RTX 5080 offer from the retailer itself at Walmart right now");
    expect(answer(only)).not.toMatch(/found|in stock from the retailer itself at Walmart\./);
    // Amazon's RTX 5080 reading is three hours old.
    const stale = report(page("/gpu/us/cards/rtx-5080/amazon"), sample());
    expect(stale.known).toHaveLength(0);
    expect(stale.available).toHaveLength(0);
    expect(stale.latest).toBe(0);
    // A reading from the future, or one whose state is unknown, is no reading.
    const data = sample();
    data.current.set(
      o.am5080.key + ":shipping:",
      reading(o.am5080, "shipping", at + hour, "available", 119999, "Amazon.com"),
    );
    data.current.set(o.wm5090.key + ":shipping:", reading(o.wm5090, "shipping", at - 1000));
    expect(report(page("/gpu/us/cards/rtx-5080/amazon"), data).known).toHaveLength(0);
    expect(report(page("/gpu/us/cards/rtx-5090/walmart"), data).known).toHaveLength(0);
    const blank = report(page("/gpu/us/cards/rtx-5090"), empty());
    expect(blank.known).toHaveLength(0);
    expect(answer(blank)).toContain("RestockWire has no confirmed RTX 5090 offer from the retailer itself right now.");
    expect(answer(blank)).toContain("Check the listing links below before assuming the card is sold out.");
  });

  it("keeps the Best Buy queue apart from shipping stock", () => {
    const fe = report(page("/gpu/us/cards/rtx-5090/models/nvidia-founders-edition"), sample());
    expect(fe.goods.map((x) => x.key)).toEqual([o.fe5090.key]);
    expect(fe.available).toHaveLength(0);
    expect(fe.inLine).toHaveLength(1);
    expect(product("/gpu/us/cards/rtx-5090/models/nvidia-founders-edition")).toBeUndefined();
    const queue = report(page("/gpu/us/ways-to-buy/queue"), sample());
    expect(queue.goods.every((x) => x.shop === "best-buy")).toBe(true);
    expect(queue.shipment).toHaveLength(0);
    expect(queue.cells).toHaveLength(listed("best-buy").length);
    expect(answer(queue)).toContain("RestockWire sees an open Best Buy queue on 1 listing: RTX 5090.");
    expect(answer(queue)).toContain("Joining a queue does not reserve a card.");
    expect(answer(report(page("/gpu/us/ways-to-buy/queue"), empty()))).toContain(
      "No open Best Buy queue for a graphics card is on record right now.",
    );
    const rows = ordered(rowsOf(report(page("/gpu/us/retailers/best-buy"), sample()).cells));
    // In stock first, cheapest first, then the open queue.
    expect(rows.slice(0, 3).map((x) => x.offer.key)).toEqual([o.fe5080.key, o.bb5090.key, o.fe5090.key]);
    expect(rows[0].ship && rows[0].turn).toBeTruthy();
  });

  it("scopes every page to its own listings and gives no page an empty or repeated scope", () => {
    const seen = new Map<string, string>();
    for (const p of corePages) {
      const r = report(p, empty());
      if (["model", "seller", "brand", "offer", "card-brand", "line", "method"].includes(p.kind)) {
        expect(r.goods.length, p.path).toBeGreaterThan(0);
        const key =
          p.kind +
          "|" +
          r.goods
            .map((x) => x.key)
            .sort()
            .join(",");
        expect(seen.get(key), p.path).toBeUndefined();
        seen.set(key, p.path);
      }
      if (p.model && !p.otherModel) expect(r.goods.every((x) => x.model === p.model)).toBe(true);
      if (p.seller && !p.otherSeller) expect(r.goods.every((x) => x.shop === p.seller)).toBe(true);
      if (p.brand) expect(r.goods.every((x) => x.brand === p.brand)).toBe(true);
      if (p.line) expect(r.goods.every((x) => x.line === p.line)).toBe(true);
    }
    // A maker with one line of a card has that line's page and no second page with the same listings.
    for (const m of models) expect(pageFor("/gpu/us/cards/" + cards[m].slug + "/brands/nvidia")).toBeUndefined();
    expect(report(page("/gpu/us/compare/rtx-5090-vs-rtx-5080"), empty()).ms).toEqual(["5090", "5080"]);
    expect(report(page("/gpu/us/compare/best-buy-vs-newegg"), empty()).shops).toEqual(["best-buy", "newegg"]);
    expect(report(page("/gpu"), empty()).goods).toHaveLength(offers.length);
  });

  it("measures every price against NVIDIA's price from the catalog", () => {
    expect(percentOver(cards["5090"].msrp, "5090")).toBe(0);
    expect(against(cards["5080"].msrp, "5080")).toBe("at NVIDIA’s $999.00 price");
    expect(against(129999, "5080")).toBe("$300.99 (30%) over NVIDIA’s $999.00 price");
    expect(against(52999, "5070")).toBe("$19.01 (3%) under NVIDIA’s $549.00 price");
    expect(versus(289999, "5090")).toBe("+45% vs NVIDIA’s price");
    expect(versus(99900, "5080")).toBe("At NVIDIA’s price");
    const prices = report(page("/gpu/us/prices/rtx-5080"), sample());
    expect(answer(prices)).toBe(
      "NVIDIA’s price for the RTX 5080 is $999.00. The lowest in-stock price from a retailer itself right now is $999.00 at Best Buy, at NVIDIA’s $999.00 price. The default alert limit is $1,998.00 (+100%).",
    );
    expect(answer(report(page("/gpu/us/prices/rtx-5080"), empty()))).toContain(
      "No retailer itself shows it in stock in the latest checks.",
    );
    const guide = report(page("/gpu/help/over-msrp"), sample());
    expect(answer(guide)).toContain(
      "In the latest checks, 1 of 8 listings in stock from a retailer itself was priced at or under NVIDIA’s price.",
    );
    expect(answer(report(page("/gpu/help/price-limits"), sample()))).toContain(
      "In the latest checks, 8 of 8 listings in stock from a retailer itself were at or under the default limit of its card.",
    );
    expect(answer(report(page("/gpu/help/over-msrp"), empty()))).toBe(guides["over-msrp"].answer);
  });

  it("claims InStock in structured data only from a current reading of the retailer's own offer", () => {
    const node = product("/gpu/us/cards/rtx-5090/newegg") as Node & { offers: Record<string, unknown> };
    expect(node.name).toBe("NVIDIA GeForce RTX 5090");
    expect(node.offers).toMatchObject({
      "@type": "AggregateOffer",
      priceCurrency: "USD",
      lowPrice: "2899.99",
      highPrice: "3099.99",
      offerCount: 2,
      availability: "https://schema.org/InStock",
      seller: { "@type": "Organization", name: "Newegg" },
    });
    expect((product("/gpu/us/cards/rtx-5090") as Node & { offers: { offerCount: number } }).offers.offerCount).toBe(4);
    for (const path of [
      "/gpu/us/cards/rtx-5080/walmart",
      "/gpu/us/cards/rtx-5080/amazon",
      "/gpu/us/cards/rtx-5090/walmart",
      "/gpu/us/cards/rtx-5070/zotac-store",
      "/gpu/us/cards/rtx-5090/amazon",
    ])
      expect(product(path), path).toBeUndefined();
    for (const p of corePages) {
      const blank = JSON.stringify(schema(report(p, empty())));
      expect(blank, p.path).not.toMatch(/InStock|"Product"|AggregateOffer/);
      const full = schema(report(p, sample()))["@graph"] as Node[];
      const found = full.find((g) => g["@type"] === "Product");
      if (found) expect(["model", "offer", "card-brand", "line"], p.path).toContain(p.kind);
      expect(full.slice(0, 3).map((g) => g["@type"])).toEqual(["WebPage", "BreadcrumbList", "FAQPage"]);
      if (p.kind === "guide") expect(full.some((g) => g["@type"] === "Article")).toBe(true);
    }
    const plan = JSON.stringify(graph("/gpu/pricing"));
    expect(plan).toContain("P1M");
    expect(plan).toContain('"price":5');
    expect(JSON.stringify(graph("/gpu/us/cards"))).toContain("https://restockwire.com/gpu/rtx-5090.webp");
  });

  it("states the facts of the brief from the catalog and the listings", () => {
    const tracked = guides["tracked-retailers"].answer;
    for (const name of ["Best Buy", "Newegg", "Amazon", "Walmart", "the ASUS Store", "the Zotac Store"])
      expect(tracked).toContain(name);
    for (const name of notChecked) expect(tracked).toContain(name);
    expect(tracked).toContain(offers.length + " listings");
    expect(guides["price-limits"].answer).toContain(
      "$5,997.00 for the RTX 5090 (+200%), $1,998.00 for the RTX 5080 (+100%) and $960.75 for the RTX 5070 (+75%)",
    );
    expect(guides["over-msrp"].answer).toContain(
      "$1,999.00 for the RTX 5090, $999.00 for the RTX 5080 and $549.00 for the RTX 5070",
    );
    // Where the Founders Edition is checked comes from the listings, never from a sentence typed by hand.
    expect(foundersShops).toEqual(sellers.filter((s) => offers.some((x) => x.founders && x.shop === s)));
    expect(foundersShops).toContain("best-buy");
    expect(guides["founders-edition"].answer).toContain(offers.filter((x) => x.founders).length + " Founders Edition");
    expect(guides["best-buy-queue"].answer).toContain("It does not reserve a card.");
    expect(guides["marketplace-sellers"].answer).toContain("never alerts on it");
    expect(answer(report(page("/gpu/pricing"), empty()))).toBe(
      "Standard is $5 a month for graphics card alerts. It covers the RTX 5090, 5080 and 5070 at all six tracked retailers, with a price limit for each card, by email and Phone Push. It renews monthly until you cancel.",
    );
    for (const m of models) expect(purposeOf(m)).not.toMatch(/fastest/i);
    for (const s of sellers) expect(sellerGuide[s].steps).toHaveLength(3);
  });

  it("prints one statement of speed and no interval of a retailer", () => {
    expect(fastChecks).toBe("as fast as every 5 seconds");
    expect(guides["stock-checks"].answer).toContain("checks monitored member listings as fast as every 5 seconds.");
    expect(gpuLinks(true)).toContain("Monitored member listings are checked as fast as every 5 seconds.");
    expect(gpuLinks(true).toLowerCase()).not.toMatch(/refund|money.back|fastest/);
    expect(gpuLinks(false).split("\n- [").length).toBeLessThan(gpuLinks(true).split("\n- [").length);
    expect(gpuLinks(true)).toContain("https://restockwire.com/sitemap-gpu.xml");
    for (const file of ["Content", "Stock", "Search"]) {
      const source = readFileSync("src/components/gpu/" + file + ".tsx", "utf8");
      expect(source, file).not.toMatch(/\d+-minute|\d+–\d+ seconds?|\d+ seconds|\d+ minutes|foundersCadence/);
      expect(source, file).not.toMatch(/\{\s*cadence\[[^\]]+\]\.(regular|paid)\s*\}/);
    }
    const content = readFileSync("src/components/gpu/Content.tsx", "utf8");
    expect(content).toContain("Monitored member listings are checked {fastChecks}.");
    expect(content).toContain("<th>Faster for members</th>");
    for (const file of ["buyer", "report", "record", "seo", "pages", "search"]) {
      const source = readFileSync("src/lib/gpu/" + file + ".ts", "utf8");
      expect(source, file).not.toMatch(/cadence|shelfLife|\d+ seconds|\d+ minutes|\d+-minute/);
    }
    // The figures a page must never print exist only in the catalog.
    expect(Object.values(cadence).every((c) => c.paid < c.regular)).toBe(true);
    expect(foundersCadence.paid).toBe(5);
  });
});

const banned =
  /\u0000|\b(?:TODO|FIXME|TBD|undefined|NaN|null)\b|\[object Object\]|lorem ipsum|[\u4e00-\u9fa5]|[!\u{1F300}-\u{1FAFF}\u2600-\u27BF]/iu;
const hype =
  /\b(?:fastest|best|guaranteed to|instantly|amazing|unbeatable|never miss|typically|usually|always in stock)\b/i;
// Leftovers of the section these pages were modelled on, the owner's other products, and how readings are obtained.
const others =
  /PS5|PlayStation|\bconsoles?\b|DualSense|Pok[eé]mon|PickupChecker|Costco|Target\b|\bSony\b|scrap|crawl|proxy|data provider|\bAPI\b/i;
const interval = /\b\d+(?:\.\d+)?\s*(?:s|sec|secs|seconds?|mins?|minutes?|hours?)\b/i;
const allowed = new Set([
  msrpSource,
  ...sellers.map((s) => sellerGuide[s].source[1]).filter((u) => u.startsWith("https://")),
  guides["marketplace-sellers"].links[0][1],
]);
function check(path: string, html: string, live: boolean) {
  const body = text(html);
  expect(body, path).not.toMatch(banned);
  expect(body.replaceAll("Best Buy", ""), path).not.toMatch(hype);
  expect(body, path).not.toMatch(others);
  expect(body.replaceAll(fastChecks, "").replaceAll(fastChecksTag, ""), path).not.toMatch(interval);
  const refunds = body.match(/refund[a-z]*/gi) ?? [];
  if (path === "/gpu/pricing") expect(refunds).toEqual(["Refunds"]);
  else if (path === "/gpu/help/membership") expect(refunds).toEqual(["Refund"]);
  else expect(refunds, path).toEqual([]);
  expect((html.match(/<h1>/g) ?? []).length, path).toBe(1);
  expect(html, path).toContain("ps-answer");
  for (const m of html.matchAll(/<img[^>]+src="([^"]+)"/g)) expect(m[1], path).toMatch(/^\/gpu\/rtx-50[789]0\.webp$/);
  for (const m of html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>/g)) {
    const href = unescape(m[1]);
    if (href.startsWith("/api/gpu/go?offer=")) {
      expect(byKey.has(decodeURIComponent(href.split("=")[1])), path + " " + href).toBe(true);
      expect(m[0], path).toContain('rel="nofollow noopener noreferrer"');
      expect(m[0], path).toContain('target="_blank"');
    } else if (href.startsWith("http")) expect(allowed.has(href), path + " " + href).toBe(true);
    else if (href.startsWith("/gpu")) expect(pageFor(href.split(/[?#]/)[0]), path + " → " + href).toBeDefined();
    else
      expect(["/", "/refunds", "/terms", "/account/gpu", "/account/gpu#notifications"], path + " " + href).toContain(
        href,
      );
  }
  // No retailer address is printed on a page: every listing leaves through the redirect.
  expect(html, path).not.toMatch(
    /https:\/\/www\.(?:bestbuy\.com\/site\/-|newegg|amazon\.com\/dp|walmart\.com\/ip)|eshop\.asus|zotacstore/,
  );
  if (!live) expect(html, path).not.toContain("Latest public check");
}
describe("graphics card pages render", () => {
  const dump = process.env.RW_GPU_DUMP;
  it("renders every page with no readings and with a sample of readings", () => {
    if (dump) mkdirSync(dump, { recursive: true });
    for (const p of corePages) {
      for (const [tag, data] of [
        ["empty", empty()],
        ["sample", sample()],
      ] as const) {
        const r = report(p, liveKind(p) ? data : { ...empty(), at: 0 });
        const html = renderToStaticMarkup(createElement(Content, { r }));
        check(p.path, html, liveKind(p));
        const body = text(html);
        expect(body, p.path).toContain(p.heading);
        expect(body, p.path).toContain(answer(r));
        expect(body, p.path).toContain("Common questions");
        expect(body, p.path).toContain("Explore more");
        expect(body, p.path).toContain("Dec 30, 2026");
        const faq = allQuestions(r);
        expect(faq.length, p.path).toBeGreaterThanOrEqual(2);
        for (const [q, a] of faq) {
          expect(body, p.path + ": " + q).toContain(q);
          expect(body, p.path + ": " + q).toContain(a);
          expect(q.endsWith("?"), q).toBe(true);
        }
        expect(new Set(faq.map(([q]) => q)).size, p.path).toBe(faq.length);
        expect(related(p).length, p.path).toBe(4);
        if (p.model && !p.otherModel) expect(body, p.path).toContain(cards[p.model].name);
        if (dump)
          writeFileSync(
            dump + "/" + (p.path.slice(1).replaceAll("/", "__") || "gpu") + "." + tag + ".txt",
            p.title + "\n" + pageDescription(p) + "\n\n" + body.replaceAll(" · ", " · ").replace(/ {2,}/g, "\n") + "\n",
          );
      }
    }
  }, 60000);

  it("lists every listing of a card at a retailer, grouped, with the listings in stock first", () => {
    const p = page("/gpu/us/cards/rtx-5090/newegg");
    const html = renderToStaticMarkup(createElement(Content, { r: report(p, sample()) }));
    const links = [...html.matchAll(/href="\/api\/gpu\/go\?offer=([^"]+)"/g)].map((m) => decodeURIComponent(m[1]));
    expect(new Set(links)).toEqual(new Set(listed("newegg", "5090").map((x) => x.key)));
    expect(links).toHaveLength(listed("newegg", "5090").length);
    expect(html).toContain('class="gpu-group"');
    expect(html).toContain("<details");
    const body = text(html);
    expect(body).toContain("In stock");
    expect(body).toContain("Low stock");
    expect(body).toContain("Third-party offer");
    expect(body).toContain("Seller · Example merchant");
    expect(body).toContain("Out of stock");
    expect(body).toContain("Not sold online");
    expect(body).toContain("Tracking");
    expect(body).not.toMatch(/unconfirmed|no current reading/i);
    expect(body).toContain("+45% vs NVIDIA’s price");
    // The first listing row is the cheapest one in stock.
    expect(links[0]).toBe(o.ne5090.key);
    const blank = renderToStaticMarkup(createElement(Content, { r: report(p, empty()) }));
    expect([...blank.matchAll(/href="\/api\/gpu\/go\?offer=/g)]).toHaveLength(listed("newegg", "5090").length);
    expect(text(blank)).not.toMatch(/In stock right now|Low stock|Queue open/);
  });
});
