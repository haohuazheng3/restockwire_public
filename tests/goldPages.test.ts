// Every public gold URL: one registry, one sitemap, one page component. The audit renders each page the way the
// route does, with no readings and with a sample of readings, and follows every internal link.
import { strict as check } from "node:assert";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { type Snapshot } from "../src/lib/gold/snapshot";
import Page, { generateMetadata } from "../src/app/gold/[[...parts]]/page";
import { liveKind } from "../src/components/gold/Content";
import { GET as feed } from "../src/app/sitemap-gold.xml/route";
import sitemap from "../src/app/sitemap";
import { searchHold } from "../src/lib/gold/hold";
import { POST as search } from "../src/app/api/gold/search/route";
import { type Kind, type PageSpec, type Topic, allPages, corePages, crumbs, mintWeights, pageFor, topics, weightPages } from "../src/lib/gold/pages";
import { goldBase, groups, mints, photo } from "../src/lib/gold/catalog";
import { listings } from "../src/lib/gold/listings";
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
} from "../src/lib/gold/paths";
import { editorialDay, goldLinks, pageDescription } from "../src/lib/gold/seo";
import { searchCatalog } from "../src/lib/gold/search";
import { boardForPath } from "../src/lib/liveBoards";
import { retiredPath } from "../src/lib/publicSurface";
import { tierLine } from "../src/lib/tierLine";
import { empty, sample } from "./goldSample";

const state = vi.hoisted(() => ({ data: undefined as Snapshot | undefined, reads: 0 }));
vi.mock("@/lib/gold/snapshot", async (original) => ({
  ...(await original<typeof import("../src/lib/gold/snapshot")>()),
  snapshot: async () => {
    state.reads++;
    return state.data!;
  },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => "/gold",
  notFound: () => {
    throw Error("404");
  },
}));
const pages = [...allPages()];
const props = (path: string) => ({ params: Promise.resolve({ parts: path.split("/").slice(2) }) });
const count = (kind: Kind) => pages.filter((p) => p.kind === kind).length;

it("registers the whole section once: unique paths, titles, headings and descriptions", () => {
  const paths = new Set<string>(),
    titles = new Set<string>(),
    headings = new Set<string>(),
    descriptions = new Set<string>();
  expect(pages).toEqual(corePages);
  for (const p of pages) {
    check(/^\/gold(?:\/[a-z0-9-]+)*$/.test(p.path), p.path);
    check(!paths.has(p.path), "path twice " + p.path);
    check(!titles.has(p.title), "title twice " + p.title);
    check(!headings.has(p.heading), "heading twice " + p.heading);
    const text = pageDescription(p);
    check(!descriptions.has(text), "description twice " + p.path);
    check(text.length >= 100 && text.length <= 165, "description length " + p.path + " " + text.length);
    check(!/\b(?:undefined|NaN|null)\b|!| {2}|fastest/i.test(p.title + p.heading + text), "wording " + p.path);
    check(p.title.length >= 15 && p.title.length <= 70, "title length " + p.title);
    paths.add(p.path);
    titles.add(p.title);
    headings.add(p.heading);
    descriptions.add(text);
    check(!retiredPath(p.path) && boardForPath(p.path) === "gold", p.path);
    check(pageFor(p.path) === p, "resolution " + p.path);
    const trail = crumbs(p);
    check(trail[0].href === "/" && trail.at(-1)!.href === p.path, "trail " + p.path);
    for (const c of trail.slice(1)) check(pageFor(c.href) && c.name, "trail link " + c.href);
    check(new Set(trail.map((c) => c.name)).size === trail.length, "trail names " + p.path);
  }
  expect(boardForPath("/account/gold")).toBe("gold");
});

it("has a page for every listing, group, weight, mint, price view, history view and guide", () => {
  const has = (path: string) => pageFor(path) !== undefined;
  for (const path of ["/gold", us, listingsRoot, typeRoot, weightRoot, mintRoot, priceRoot, priceHistoryRoot, restockRoot, selloutRoot, helpRoot, pricing])
    check(has(path), path);
  for (const l of listings) check(pageFor(itemPath(l))?.sku === l.sku, l.sku);
  for (const g of groups)
    for (const path of [typePath(g), pricePath(g), priceHistoryPath(g), restockPath(g), selloutPath(g)]) check(has(path), path);
  // A weight or a mint with one listing has that listing's page: a second page would repeat it.
  for (const w of weightPages) {
    check(w.items.length > 1 && has(weightPath(w.slug)) && has(priceHistoryPath(w.slug)) && has(restockPath(w.slug)), w.slug);
  }
  for (const m of mints) {
    check(has(mintPath(m)) && has(restockPath(m)), m);
    for (const { w, items } of mintWeights(m)) check(items.length > 1 && has(mintWeightPath(m, w.slug)), m + " " + w.slug);
  }
  for (const t of Object.keys(topics) as Topic[]) check(has(helpRoot + "/" + t), t);
  expect(pages).toHaveLength(201);
  expect(Object.fromEntries([...new Set(pages.map((p) => p.kind))].map((k) => [k, count(k)]))).toEqual({
    live: 1,
    country: 1,
    catalog: 1,
    types: 1,
    type: 4,
    weights: 1,
    weight: 8,
    mints: 1,
    mint: 9,
    "mint-weight": 18,
    item: 97,
    prices: 5,
    "price-history": 13,
    restocks: 22,
    "sell-outs": 5,
    guides: 1,
    guide: 12,
    pricing: 1,
  });
});

it("publishes exactly the registered pages to its own sitemap", async () => {
  const old = process.env.NEXT_PUBLIC_INDEXABLE;
  try {
    process.env.NEXT_PUBLIC_INDEXABLE = "0";
    expect(await feed().text()).not.toContain("<loc>");
    process.env.NEXT_PUBLIC_INDEXABLE = "1";
    const xml = await feed().text();
    const values = Array.from(xml.matchAll(/<loc>(.*?)<\/loc>/g), (m) => m[1]);
    // While the owner's hold is on, no sitemap lists a gold page; the pages themselves stay indexable.
    expect(values).toEqual(searchHold ? [] : pages.map((p) => goldBase + p.path));
    const main = sitemap().map((entry) => new URL(entry.url).pathname).filter((path) => path === "/gold" || path.startsWith("/gold/"));
    expect(main.length > 0).toBe(!searchHold);
    expect(xml.slice(xml.indexOf("<urlset"))).not.toMatch(/\/account|\/api\/|[?&]|\bundefined\b|<lastmod>/);
    const meta = await generateMetadata(props(typePath("oz-bars")));
    expect(meta.robots).toMatchObject({ index: true, follow: true });
    process.env.NEXT_PUBLIC_INDEXABLE = "0";
    expect((await generateMetadata(props(typePath("oz-bars")))).robots).toBeUndefined();
  } finally {
    if (old == null) delete process.env.NEXT_PUBLIC_INDEXABLE;
    else process.env.NEXT_PUBLIC_INDEXABLE = old;
  }
});

it("answers 404 for an unknown group, a silver or warehouse path and a malformed path", async () => {
  state.data = empty();
  for (const parts of [
    ["invalid"],
    ["us", "types", "silver"],
    ["us", "types", "OZ-BARS"],
    ["us/types"],
    ["us", "item", "1-oz-silver-bar-1234567"],
    ["us", "item"],
    ["us", "mints", "pamp", "7-oz"],
    ["us", "weights", "3-oz"],
    ["us", "warehouses"],
    ["us", "stores"],
    ["us", "spot"],
    ["pricing", "1-month"],
    ["help", "refunds"],
    ["setup"],
    ["us", "", "types"],
  ]) {
    await expect(Page({ params: Promise.resolve({ parts }) }), parts.join("/")).rejects.toThrow("404");
    await expect(generateMetadata({ params: Promise.resolve({ parts }) })).rejects.toThrow("404");
  }
});

it("finds a page by group, weight or mint and a listing by its Costco item number", async () => {
  const first = async (text: string) => (await searchCatalog(text))[0]?.path;
  expect(await first("1 oz bars")).toBeDefined();
  expect(await first("pamp")).toBeDefined();
  expect(await first("coins")).toBeDefined();
  expect(await searchCatalog("x")).toEqual([]);
  expect(await searchCatalog("playstation")).toEqual([]);
  for (const l of listings) {
    const found = await searchCatalog(l.sku);
    expect(found[0]?.path, l.sku).toBe(itemPath(l));
    expect(found).toHaveLength(1);
  }
  for (const text of ["gold", "perth", "maple leaf", "price", "restock", "100 gram", "buffalo"]) {
    const found = await searchCatalog(text);
    expect(found.length, text).toBeGreaterThan(0);
    expect(found.length).toBeLessThanOrEqual(12);
    for (const hit of found) check(pageFor(hit.path), hit.path);
    expect(new Set(found.map((x) => x.path)).size).toBe(found.length);
  }
  const ask = (body: string, headers: Record<string, string> = {}) =>
    search(
      new Request("https://restockwire.com/api/gold/search", {
        method: "POST",
        body,
        headers: { "content-type": "application/json", origin: "https://restockwire.com", ...headers },
      }),
    );
  const good = await ask(JSON.stringify({ query: listings[0].sku }));
  expect(good.status).toBe(200);
  expect(JSON.stringify(await good.json())).toContain(itemPath(listings[0]));
  expect(good.headers.get("cache-control")).toContain("no-store");
  expect(await (await ask(JSON.stringify({ query: 5090 }))).json()).toEqual([]);
  expect((await ask(JSON.stringify({ query: "pamp" }), { origin: "https://example.com" })).status).toBe(403);
  expect((await ask(JSON.stringify({ query: "pamp" }), { "content-type": "text/plain" })).status).toBe(403);
  expect((await ask(JSON.stringify({ query: "x".repeat(400) }), { "content-length": "420" })).status).toBe(403);
});

const unescape = (s: string) =>
  s
    .replaceAll("&amp;", "&")
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&gt;", ">")
    .replaceAll("&lt;", "<");
type Node = { "@type": string; [key: string]: unknown };
// What no gold page may say: a fault or a gap, a per-retailer interval, how or where Costco is read, warehouse
// stock either way, a premium over the metal price, another tracker's record, the other site.
const banned =
  /fastest|\bgap\b|outage|offline|failed|failure|couldn.t (?:read|check|reach)|not responding|no answer|(?<!as fast as )every (?:\d+|few|thirty|three) (?:seconds|minutes)|\bendpoint|\bAPI\b|scrap|warehouse|near you|in-store|spot price|over spot|premium over|other trackers?|PickupChecker/i;
async function audit(p: PageSpec, links: Map<string, Set<string>>) {
  const [page, meta] = await Promise.all([Page(props(p.path)), generateMetadata(props(p.path))]);
  const html = renderToStaticMarkup(page);
  const fail = (message: string) => p.path + ": " + message;
  check(
    !/\u0000|\b(?:TODO|FIXME|TBD|undefined|NaN)\b|\[object Object\]|lorem ipsum|[\u4e00-\u9fa5]|1969|1970/i.test(html),
    fail("placeholder"),
  );
  const main = html.split('<script type="application/ld+json"')[0];
  check((main.match(/<h1>/g) || []).length === 1 && main.includes("ps-answer"), fail("intro"));
  check(main.split('<div class="ps5 ps-main" lang="en-US">').length === 2, fail("root"));
  check(
    meta.title === p.title &&
      meta.alternates?.canonical === goldBase + p.path &&
      meta.description === pageDescription(p),
    fail("metadata"),
  );
  // The only picture a page names is our own drawing of a group.
  const images = meta.openGraph?.images as { url: string }[] | undefined;
  if (images) check(groups.some((g) => images[0].url === goldBase + photo(g)), fail("picture"));
  for (const src of html.matchAll(/<img[^>]+src="([^"]+)"/g)) check(/^\/gold\/[a-z-]+\.webp$/.test(src[1]), fail("image " + src[1]));
  const graph = JSON.parse(html.split('<script type="application/ld+json">')[1].split("</script>")[0])[
    "@graph"
  ] as Node[];
  const body = unescape(main.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
  const [all, trail, faq] = graph as [Node, Node & { itemListElement: { item: string }[] }, Node];
  check(body.includes(p.heading), fail("heading"));
  check(body.includes(all.description as string) && all.url === goldBase + p.path, fail("schema/body"));
  check(
    body.includes("Explore more") && body.includes("Common questions") && body.includes(editorialDay),
    fail("visible update and related content"),
  );
  // The two-speed line, once, word for word as on every other section.
  check(body.split(tierLine(5)).length === 2, fail("two-speed line"));
  const found = body.match(banned);
  check(!found, fail("wording: " + found?.[0]));
  check(trail.itemListElement.at(-1)!.item === all.url, fail("breadcrumb"));
  const asked = faq.mainEntity as { name: string; acceptedAnswer: { text: string } }[];
  check(asked.length >= 2 && asked.length <= 6, fail("questions " + asked.length));
  for (const q of asked) {
    check(body.includes(q.name) && body.includes(q.acceptedAnswer.text), fail("hidden FAQ"));
    check((q.acceptedAnswer.text.match(/[.?](?: |$)/g) || []).length <= 3, fail("long answer: " + q.name));
  }
  const to = new Set<string>();
  for (const match of html.matchAll(/ href="([^"]+)"/g)) {
    const href = unescape(match[1]);
    if (!href.startsWith("/gold") || href.endsWith(".webp")) continue;
    const path = href.split(/[?#]/)[0];
    check(pageFor(path), fail("broken link " + path));
    to.add(path);
  }
  check(to.size >= 4 && body.length > 550, fail("missing detail"));
  // Costco is reached only through the redirect, and only for a listing of the catalog.
  for (const m of html.matchAll(/href="(https?:[^"]+)"/g)) check(!/costco\.com/i.test(m[1]), fail("direct link " + m[1]));
  const keys = [...html.matchAll(/href="\/api\/gold\/go\?offer=([^"]+)"/g)].map((m) => decodeURIComponent(m[1]));
  for (const key of keys) check(listings.some((l) => l.key === key), fail("unknown listing " + key));
  if (p.kind === "item") check(keys.includes(listings.find((l) => l.sku === p.sku)!.key), fail("no way to Costco"));
  links.set(p.path, to);
  return html;
}
it("audits the server HTML, metadata, structured data and internal links of every page", async () => {
  for (const data of [empty(), sample()]) {
    state.data = data;
    state.reads = 0;
    const links = new Map<string, Set<string>>();
    for (const p of pages) {
      const html = await audit(p, links);
      // With no reading nothing is in stock and nothing has a price: no green chip, no InStock in the markup.
      if (!data.current.size)
        check(!/InStock|data-tone="(?:ok|alert)"|>\d+ in stock<|\$\d{3}/.test(html.split("Common questions")[0]) || p.kind === "guide" || p.kind === "pricing", p.path + ": stock claim");
      // A product node only for a listing in stock at a known price.
      const product = html.includes('"@type":"Product"');
      const d = p.kind === "item" ? data.current.get(listings.find((l) => l.sku === p.sku)!.key) : undefined;
      check(product === !!(d && d.state === "available" && d.price && d.observed), p.path + ": product node");
    }
    const still = pages.filter((p) => !liveKind(p));
    expect(state.reads).toBe(pages.length - still.length);
    const reached = new Set(["/gold"]);
    for (const from of reached) for (const href of links.get(from) ?? []) reached.add(href);
    check.equal(reached.size, links.size, "Orphans: " + [...links.keys()].filter((x) => !reached.has(x)).slice(0, 20));
    // Two clicks from the board reach every group, weight and mint.
    const near = new Set(links.get("/gold"));
    for (const hop of [...near]) for (const href of links.get(hop) ?? []) near.add(href);
    for (const g of groups) check(near.has(typePath(g)) && near.has(pricePath(g)), "far from the board: " + g);
    for (const w of weightPages) check(near.has(weightPath(w.slug)), "far from the board: " + w.slug);
    for (const m of mints) check(near.has(mintPath(m)), "far from the board: " + m);
  }
  console.log(
    "Gold static HTML audit",
    pages.length,
    "URLs:",
    [...new Set(pages.map((p) => p.kind))].map((k) => k + " " + count(k)).join(", "),
  );
}, 120000);

it("says plainly where the record starts, and shows a state carried from an earlier check without a time or a price", async () => {
  state.data = empty();
  const bare = unescape(renderToStaticMarkup(await Page(props(restockRoot))).replace(/<[^>]+>/g, " "));
  expect(bare).toContain("No restock is on record yet. RestockWire began reading Costco gold on Jan 1, 2027.");
  expect(bare).not.toMatch(/\d+ restocks? on record/);
  const data = sample();
  state.data = data;
  const l = listings.find((x) => data.current.get(x.key)!.observed === 0 && data.current.get(x.key)!.state === "sold-out")!;
  const html = renderToStaticMarkup(await Page(props(itemPath(l))));
  const facts = unescape(html.split('id="faq"')[0].replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
  const own = facts.slice(facts.indexOf("This listing"), facts.indexOf("Alerts are set per group"));
  expect(own).toContain("Status Out of stock Costco’s price — Per troy ounce —");
  expect(own).not.toMatch(/\$\d| ET\b/);
  expect(facts.split("Set up alerts")[0]).not.toContain("Latest public check");
});

it("lists the section in both text files for AI readers, without a word on refunds or on how Costco is read", () => {
  const short = goldLinks(false),
    full = goldLinks(true);
  for (const text of [short, full]) {
    expect(text).toContain(goldBase + "/gold");
    expect(text).toContain(goldBase + pricing);
    expect(text).toContain("$10");
    expect(text).not.toMatch(banned);
    expect(text).not.toMatch(/refund/i);
    for (const url of text.matchAll(/https:\/\/restockwire\.com(\/gold[^\s)]*)/g)) check(pageFor(url[1]), url[1]);
  }
  expect(full.length).toBeGreaterThan(short.length);
  for (const g of groups) expect(full).toContain(goldBase + typePath(g));
});
