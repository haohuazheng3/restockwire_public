// Every public graphics card URL: one registry, one sitemap, one page component. The audit renders each page the way
// the route does, with no readings and with a sample of readings, and follows every internal link.
import { strict as check } from "node:assert";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { type Snapshot } from "../src/lib/gpu/snapshot";
import Page, { generateMetadata } from "../src/app/gpu/[[...parts]]/page";
import { liveKind } from "../src/components/gpu/Content";
import { GET as feed } from "../src/app/sitemap-gpu.xml/route";
import { POST as search } from "../src/app/api/gpu/search/route";
import {
  type Kind,
  type PageSpec,
  type Topic,
  allPages,
  brandCardPath,
  cardBrands,
  cardLines,
  corePages,
  crumbs,
  pageFor,
  topics as topicTitles,
} from "../src/lib/gpu/pages";
import { brands, cards, gpuBase, models, routes, sellers } from "../src/lib/gpu/catalog";
import { lines, listed, offers } from "../src/lib/gpu/listings";
import {
  brandPath,
  brandRoot,
  cardBrandPath,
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
  us,
} from "../src/lib/gpu/paths";
import { pageDescription } from "../src/lib/gpu/seo";
import { searchCatalog } from "../src/lib/gpu/search";
import { boardForPath } from "../src/lib/liveBoards";
import { retiredPath } from "../src/lib/publicSurface";
import { empty, sample } from "./gpuSample";

const state = vi.hoisted(() => ({ data: undefined as Snapshot | undefined, reads: 0 }));
vi.mock("@/lib/gpu/snapshot", async (original) => ({
  ...(await original<typeof import("../src/lib/gpu/snapshot")>()),
  snapshot: async () => {
    state.reads++;
    return state.data!;
  },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => "/gpu",
  notFound: () => {
    throw Error("404");
  },
}));
const pages = [...allPages()];
const topics = Object.keys(topicTitles) as Topic[];
const props = (path: string) => ({ params: Promise.resolve({ parts: path.split("/").slice(2) }) });
const count = (kind: Kind) => pages.filter((p) => p.kind === kind).length;
// The same selection narrowed to one retailer keeps its kind and carries the retailer.
const atShop = (kind: Kind) => pages.filter((p) => p.kind === kind && p.seller).length;

it("registers the whole section once: unique paths, titles, headings and descriptions", () => {
  const paths = new Set<string>(),
    titles = new Set<string>(),
    headings = new Set<string>(),
    descriptions = new Set<string>();
  expect(pages).toEqual(corePages);
  for (const p of pages) {
    check(/^\/gpu(?:\/[a-z0-9-]+)*$/.test(p.path), p.path);
    check(!paths.has(p.path), "path twice " + p.path);
    check(!titles.has(p.title), "title twice " + p.title);
    check(!headings.has(p.heading), "heading twice " + p.heading);
    const text = pageDescription(p);
    check(!descriptions.has(text), "description twice " + p.path);
    check(text.length >= 45 && text.length < 190, "description length " + p.path + " " + text.length);
    check(!/\b(?:undefined|NaN|null)\b|!| {2}|fastest/i.test(p.title + p.heading + text), "wording " + p.path);
    check(p.title.length >= 15 && p.title.length <= 70, "title length " + p.title);
    paths.add(p.path);
    titles.add(p.title);
    headings.add(p.heading);
    descriptions.add(text);
    check(!retiredPath(p.path) && boardForPath(p.path) === "gpu", p.path);
    check(pageFor(p.path) === p, "resolution " + p.path);
    const trail = crumbs(p);
    check(trail[0].href === "/" && trail.at(-1)!.href === p.path, "trail " + p.path);
    for (const c of trail.slice(1)) check(pageFor(c.href) && c.name, "trail link " + c.href);
    check(new Set(trail.map((c) => c.name)).size === trail.length, "trail names " + p.path);
  }
  expect(boardForPath("/account/gpu")).toBe("gpu");
});

it("has the pages of the brief and none for a combination without listings", () => {
  const has = (path: string) => pageFor(path) !== undefined;
  for (const path of ["/gpu", us, catalogPath, retailPath, brandRoot, routeRoot, historyRoot, priceRoot, compareRoot])
    check(has(path), path);
  check(has(helpRoot) && has(pricing));
  for (const m of models) {
    check(has(cardPath(m)) && has(pricePath(m)) && has(historyPath(m)), m);
    for (const s of sellers) {
      const n = listed(s, m).length;
      expect(has(listingPath(m, s)), m + " " + s).toBe(n > 0);
      expect(has(historyPath(m, s)), m + " " + s).toBe(n > 0);
    }
    for (const b of brands) {
      const own = offers.filter((o) => o.model === m && o.brand === b);
      const families = new Set(own.map((o) => o.line));
      // A maker with one product line of a card has that line's page: a second page would repeat it.
      expect(has(cardBrandPath(m, b)), m + " " + b).toBe(families.size > 1);
      expect(cardBrands(m).includes(b)).toBe(own.length > 0);
      if (own.length) check(has(brandCardPath(m, b)), "brand link " + m + " " + b);
    }
    for (const line of lines) {
      const n = offers.filter((o) => o.model === m && o.line === line.slug).length;
      expect(has(linePath(m, line.slug)), m + " " + line.slug).toBe(n > 0);
      // A product line at one retailer has its own page once a second retailer lists the line.
      const shops = sellers.filter((s) => offers.some((o) => o.model === m && o.line === line.slug && o.shop === s));
      for (const s of sellers)
        expect(has(lineShopPath(m, line.slug, s)), m + " " + line.slug + " " + s).toBe(
          shops.length > 1 && shops.includes(s),
        );
    }
    expect(cardLines(m).length).toBe(new Set(offers.filter((o) => o.model === m).map((o) => o.line)).size);
  }
  for (const s of sellers) check(has(retailerPath(s)) && has(historyPath(undefined, s)), s);
  for (const b of brands) expect(has(brandPath(b))).toBe(offers.some((o) => o.brand === b));
  for (const r of routes) check(has(methodPath(r)), r);
  models.forEach((a, i) => models.forEach((b, j) => expect(has(compareModels(a, b)), a + b).toBe(i < j)));
  sellers.forEach((a, i) => sellers.forEach((b, j) => expect(has(compareShops(a, b)), a + b).toBe(i < j)));
  for (const t of topics) {
    const guide = pageFor(helpRoot + "/" + t);
    check(guide?.topic === t && guide.heading === topicTitles[t], t);
  }

  expect(count("live") + count("country") + count("catalog") + count("retailers") + count("brands")).toBe(5);
  expect(count("model")).toBe(models.length);
  expect(count("offer")).toBe(models.length * sellers.length);
  expect(count("seller")).toBe(sellers.length);
  expect(count("brand") - atShop("brand")).toBe(brands.length);
  expect(count("line") - atShop("line")).toBe(models.reduce((n, m) => n + cardLines(m).length, 0));
  expect(count("line") - atShop("line")).toBeGreaterThan(55);
  expect(count("card-brand") - atShop("card-brand")).toBeGreaterThan(9);
  expect(atShop("line")).toBeGreaterThan(150);
  expect(atShop("card-brand")).toBeGreaterThan(30);
  expect(atShop("brand")).toBeGreaterThan(10);
  // Every page narrowed to a retailer shows only that retailer's listings.
  for (const p of pages.filter((x) => x.seller && !x.otherSeller && x.brand))
    check(
      offers.some(
        (o) =>
          o.shop === p.seller &&
          o.brand === p.brand &&
          (!p.model || o.model === p.model) &&
          (!p.line || o.line === p.line),
      ),
      p.path,
    );
  expect(count("route-index") + count("method")).toBe(1 + routes.length);
  expect(count("history")).toBe(1 + models.length + sellers.length + models.length * sellers.length);
  expect(count("prices")).toBe(1 + models.length);
  expect(count("compare")).toBe(1 + 3 + 15);
  expect(count("guides") + count("guide")).toBe(1 + topics.length);
  expect(topics.length).toBeGreaterThanOrEqual(9);
  expect(count("pricing")).toBe(1);
  // Nothing about a physical store: the section is online only.
  for (const p of pages) check(!/\/stores|pickup|in-store|near-|zip|costco|target/.test(p.path), p.path);
  for (const m of models) expect(cards[m].slug).toMatch(/^rtx-50[789]0$/);
});

it("publishes exactly the registered pages to its own sitemap", async () => {
  const old = process.env.NEXT_PUBLIC_INDEXABLE;
  try {
    process.env.NEXT_PUBLIC_INDEXABLE = "0";
    expect(await feed().text()).not.toContain("<loc>");
    process.env.NEXT_PUBLIC_INDEXABLE = "1";
    const xml = await feed().text();
    const values = Array.from(xml.matchAll(/<loc>(.*?)<\/loc>/g), (m) => m[1]);
    expect(values).toEqual(pages.map((p) => gpuBase + p.path));
    expect(xml.slice(xml.indexOf("<urlset"))).not.toMatch(/\/account|\/api\/|[?&]|\bundefined\b|<lastmod>/);
    const meta = await generateMetadata(props("/gpu/us/cards/rtx-5090"));
    expect(meta.robots).toMatchObject({ index: true, follow: true });
    process.env.NEXT_PUBLIC_INDEXABLE = "0";
    expect((await generateMetadata(props("/gpu/us/cards/rtx-5090"))).robots).toBeUndefined();
  } finally {
    if (old == null) delete process.env.NEXT_PUBLIC_INDEXABLE;
    else process.env.NEXT_PUBLIC_INDEXABLE = old;
  }
});

it("answers 404 for an unknown card, an empty combination and a malformed path", async () => {
  state.data = empty();
  for (const parts of [
    ["invalid"],
    ["us", "cards", "rtx-5060"],
    ["us", "cards", "RTX-5090"],
    ["us/cards"],
    ["us", "cards", "rtx-5090", "micro-center"],
    ["us", "cards", "rtx-5090", "brands", "nvidia"],
    ["us", "cards", "rtx-5090", "models", "asus-prime"],
    ["us", "cards", "rtx-5090", "brands"],
    ["us", "cards", "rtx-5090", "models"],
    ["us", "retailers", "gamestop"],
    ["us", "ways-to-buy", "in-store"],
    ["us", "ways-to-buy", "pickup"],
    ["us", "compare", "rtx-5080-vs-rtx-5090"],
    ["us", "compare", "newegg-vs-best-buy"],
    ["us", "compare", "rtx-5090-vs-rtx-5090"],
    ["us", "stores"],
    ["pricing", "1-month"],
    ["help", "refunds"],
    ["setup"],
    ["us", "", "cards"],
  ]) {
    await expect(Page({ params: Promise.resolve({ parts }) }), parts.join("/")).rejects.toThrow("404");
    await expect(generateMetadata({ params: Promise.resolve({ parts }) })).rejects.toThrow("404");
  }
});

it("finds a page by card, retailer, brand or line and a listing by its number", async () => {
  const first = async (text: string) => (await searchCatalog(text))[0]?.path;
  expect(await first("rtx 5090")).toBe(cardPath("5090"));
  expect(await first("RTX5080")).toBe(cardPath("5080"));
  expect(await first("5070 newegg")).toBe(listingPath("5070", "newegg"));
  expect(await first("rog astral 5090")).toBe(linePath("5090", "asus-rog-astral"));
  expect(await first("founders edition")).toBeDefined();
  expect(await first("best buy queue")).toBeDefined();
  expect(await searchCatalog("x")).toEqual([]);
  expect(await searchCatalog("playstation")).toEqual([]);
  for (const o of offers) {
    const found = await searchCatalog(o.sku);
    expect(found[0]?.path, o.key).toBe(listingPath(o.model, o.shop));
    expect(found).toHaveLength(1);
  }
  for (const text of ["5090", "asus", "zotac store", "price", "history", "compare", "msi 5080", "gigabyte"]) {
    const found = await searchCatalog(text);
    expect(found.length, text).toBeGreaterThan(0);
    expect(found.length).toBeLessThanOrEqual(12);
    for (const hit of found) check(pageFor(hit.path), hit.path);
    expect(new Set(found.map((x) => x.path)).size).toBe(found.length);
  }
  expect((await searchCatalog("stock", "5070"))[0].path).toContain("rtx-5070");
  // The route takes a short same-origin JSON body and nothing else.
  const ask = (body: string, headers: Record<string, string> = {}) =>
    search(
      new Request("https://restockwire.com/api/gpu/search", {
        method: "POST",
        body,
        headers: { "content-type": "application/json", origin: "https://restockwire.com", ...headers },
      }),
    );
  const good = await ask(JSON.stringify({ query: "rtx 5090 newegg" }));
  expect(good.status).toBe(200);
  expect(JSON.stringify(await good.json())).toContain(listingPath("5090", "newegg"));
  expect(good.headers.get("cache-control")).toContain("no-store");
  expect(await (await ask(JSON.stringify({ query: "stock", model: "5070" }))).json()).toEqual(
    await searchCatalog("stock", "5070"),
  );
  expect(await (await ask(JSON.stringify({ query: 5090 }))).json()).toEqual([]);
  expect((await ask(JSON.stringify({ query: "rtx 5090" }), { origin: "https://example.com" })).status).toBe(403);
  expect((await ask(JSON.stringify({ query: "rtx 5090" }), { "content-type": "text/plain" })).status).toBe(403);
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
async function audit(p: PageSpec, links: Map<string, Set<string>>) {
  const [page, meta] = await Promise.all([Page(props(p.path)), generateMetadata(props(p.path))]);
  const html = renderToStaticMarkup(page);
  const fail = (message: string) => p.path + ": " + message;
  check(
    !/\u0000|\b(?:TODO|FIXME|TBD|undefined|NaN)\b|\[object Object\]|lorem ipsum|[\u4e00-\u9fa5]/i.test(html),
    fail("placeholder"),
  );
  const main = html.split('<script type="application/ld+json"')[0];
  check((main.match(/<h1>/g) || []).length === 1 && main.includes("ps-answer"), fail("intro"));
  check(main.split('<div class="ps5 ps-main" lang="en-US">').length === 2, fail("root"));
  check(
    meta.title === p.title &&
      meta.alternates?.canonical === gpuBase + p.path &&
      meta.description === pageDescription(p),
    fail("metadata"),
  );
  const images = meta.openGraph?.images as { url: string }[] | undefined;
  if (p.model && !p.otherModel)
    check(images?.[0].url === gpuBase + "/gpu/" + cards[p.model].slug + ".webp", fail("picture"));
  else check(!images, fail("picture on a page without one card"));
  const graph = JSON.parse(html.split('<script type="application/ld+json">')[1].split("</script>")[0])[
    "@graph"
  ] as Node[];
  const body = unescape(main.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
  const [all, trail, faq] = graph as [Node, Node & { itemListElement: { item: string }[] }, Node];
  check(body.includes(p.heading), fail("heading"));
  check(body.includes(all.description as string) && all.url === gpuBase + p.path, fail("schema/body"));
  check(
    body.includes("Explore more") && body.includes("Common questions") && body.includes("Dec 30, 2026"),
    fail("visible update and related content"),
  );
  check(trail.itemListElement.at(-1)!.item === all.url, fail("breadcrumb"));
  const asked = faq.mainEntity as { name: string; acceptedAnswer: { text: string } }[];
  check(asked.length >= 2, fail("questions missing"));
  for (const q of asked) check(body.includes(q.name) && body.includes(q.acceptedAnswer.text), fail("hidden FAQ"));
  if (p.model && !p.otherModel) check(body.includes(cards[p.model].name), fail("model"));
  const to = new Set<string>();
  for (const match of html.matchAll(/ href="([^"]+)"/g)) {
    const href = unescape(match[1]);
    if (!href.startsWith("/gpu") || href.endsWith(".webp")) continue;
    const path = href.split(/[?#]/)[0];
    check(pageFor(path), fail("broken link " + path));
    to.add(path);
  }
  check(to.size >= 4 && body.length > 550, fail("missing detail"));
  // A page of one card at one retailer shows every listing it tracks, each through the redirect.
  if (p.kind === "offer") {
    const keys = [...html.matchAll(/href="\/api\/gpu\/go\?offer=([^"]+)"/g)].map((m) => decodeURIComponent(m[1]));
    check.deepEqual(
      keys.sort(),
      listed(p.seller!, p.model!)
        .map((o) => o.key)
        .sort(),
      fail("listings"),
    );
  }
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
      // With no reading nothing is in stock: no green or amber chip, no InStock in the markup.
      if (!data.current.size)
        check(
          !/InStock|data-tone="(?:ok|alert)"|>\d+ in stock<|Low stock|Queue open</.test(html),
          p.path + ": stock claim",
        );
    }
    // Guides without a live table, the plan page and the index of buying options never read the database.
    const still = pages.filter((p) => !liveKind(p));
    expect(state.reads).toBe(pages.length - still.length);
    expect(still.map((p) => p.path).sort()).toEqual(
      [
        helpRoot,
        pricing,
        routeRoot,
        ...["how-alerts-work", "stock-checks", "phone-push", "membership"].map((t) => helpRoot + "/" + t),
      ].sort(),
    );
    const reached = new Set(["/gpu"]);
    for (const from of reached) for (const href of links.get(from) ?? []) reached.add(href);
    check.equal(reached.size, links.size, "Orphans: " + [...links.keys()].filter((x) => !reached.has(x)).slice(0, 20));
    // Two clicks from the board reach every card, retailer and brand.
    const near = new Set(links.get("/gpu"));
    for (const hop of [...near]) for (const href of links.get(hop) ?? []) near.add(href);
    for (const m of models) check(near.has(cardPath(m)) && near.has(pricePath(m)), "far from the board: " + m);
    for (const s of sellers) check(near.has(retailerPath(s)), "far from the board: " + s);
    for (const b of brands) check(near.has(brandPath(b)), "far from the board: " + b);
  }
  console.log(
    "GPU static HTML audit",
    pages.length,
    "URLs:",
    [...new Set(pages.map((p) => p.kind))].map((k) => k + " " + count(k)).join(", "),
  );
}, 120000);
