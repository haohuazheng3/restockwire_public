// RW_PS5_FULL=1 npm test -- tests/ps5Pages.test.ts runs the same audit against
// every public URL, including each warehouse × console and seller × city.
import { strict as check } from "node:assert";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { it, expect, vi } from "vitest";
import { type Snapshot } from "../src/lib/ps5/snapshot";
import Page, { generateMetadata } from "../src/app/ps5/[[...parts]]/page";
import { GET as feed } from "../src/app/sitemap-ps5.xml/route";
import { allPages, pageFor, corePages, crumbs, type PageSpec } from "../src/lib/ps5/pages";
import cityAliases from "../src/lib/ps5/cityAliases.json";
import { regions, cities, geoIndex, storePath, scopedPath, localRetailerPath } from "../src/lib/ps5/directory";
import { places, placeByKey } from "../src/lib/ps5/places";
import { consoles, models, item, psBase, prices, targetKey, offers } from "../src/lib/ps5/catalog";
import { report, answer, questions } from "../src/lib/ps5/report";
import { reading, positive, type Reading } from "../src/lib/ps5/signals";
import type { Place } from "../src/lib/ps5/places";
import { pageDescription, schema } from "../src/lib/ps5/seo";
import { localPath, listingPath } from "../src/lib/ps5/paths";
import { searchCatalog } from "../src/lib/ps5/search";
import { boardForPath } from "../src/lib/liveBoards";
import { retiredPath } from "../src/lib/publicSurface";
const state = vi.hoisted(() => ({ sample: undefined as Snapshot | undefined, history: new Map<string, Reading[]>() }));
vi.mock("@/lib/ps5/snapshot", () => ({
  snapshot: (p?: Place) => {
    const base = state.sample ?? { at: 1798247000000, current: new Map(), past: [], localFinds: [] };
    return p ? { ...base, past: [...base.past, ...(state.history.get(p.key) ?? [])] } : base;
  },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => "/ps5",
  notFound: () => {
    throw Error("404");
  },
}));
const full = process.env.RW_PS5_FULL === "1";
const pages = [...allPages()];
const props = (path: string) => ({ params: Promise.resolve({ parts: path.split("/").slice(2) }) });
it("searches ZIP radii, one-digit store IDs, edition + location, retailer SKU and ASIN", async () => {
  const one = await searchCatalog("#1");
  expect(one.some((x) => x.path.endsWith("/costco-1"))).toBe(true);
  const local = await searchCatalog("PS5 Pro Richland WA");
  expect(local.some((x) => x.path.endsWith("/richland/ps5-pro"))).toBe(true);
  const nearby = await searchCatalog("99352", "digital");
  expect(nearby.some((x) => x.path.endsWith("/costco-1718/ps5-slim-digital"))).toBe(true);
  expect((await searchCatalog("PS5 Pro 99352", "digital")).every((x) => x.path.endsWith("/ps5-pro"))).toBe(true);
  for (const o of offers) {
    const found = await searchCatalog(o.sku.toLowerCase());
    expect(found[0]?.path).toBe(listingPath(o.model, o.shop));
  }
  for (const hit of [...nearby, ...local, ...one]) expect(pageFor(hit.path)).toBeDefined();
});
it("combines postal variants, keeps boroughs navigable and respects model and retailer searches", async () => {
  const ny = localPath + "/new-york/";
  const metro = geoIndex.get(ny + "new-york-city")!;
  expect(metro.children.map((c) => c.city).sort()).toEqual([
    "Bronx",
    "Brooklyn",
    "Manhattan",
    "Queens",
    "Staten Island",
  ]);
  expect(metro.sites).toHaveLength(46);
  expect(geoIndex.get(ny + "queens")?.sites).toHaveLength(10);
  for (const node of geoIndex.values()) {
    if (node.store) continue;
    check.deepEqual(
      node.children.flatMap((c) => c.sites.map((p) => p.key)).sort(),
      node.sites.map((p) => p.key).sort(),
      node.path,
    );
  }
  const astoria = pageFor(ny + "astoria/target-3289/ps5-pro")!;
  expect(crumbs(astoria).map((c) => c.name)).toEqual(
    expect.arrayContaining(["New York City", "Queens", "Astoria, NY"]),
  );
  for (const [old, canonical] of Object.entries(cityAliases)) {
    const root = localPath + "/" + old.split("/")[0] + "/" + canonical;
    expect(geoIndex.has(localPath + "/" + old)).toBe(false);
    expect(new Set(geoIndex.get(root)?.sites.map((t) => t.shop))).toEqual(new Set(["target", "costco"]));
    expect((await searchCatalog(old.split("/")[1]))[0].path).toBe(root);
  }
  const queries = [
    ["PS5 Pro NYC", "new-york/new-york-city/ps5-pro"],
    ["PS5 Manhattan", "new-york/new-york"],
    ["PS5 Manhattan KS", "kansas/manhattan"],
    ["PS5 Pro Target Queens", "new-york/queens/at-target/ps5-pro"],
    ["PS5 Pro Costco Saint Louis", "missouri/st-louis/at-costco/ps5-pro"],
    ["Target #5", "minnesota/bloomington/target-5"],
  ];
  for (const [term, rel] of queries) {
    const results = await searchCatalog(term);
    expect(results[0].path, term).toBe(localPath + "/" + rel);
    expect(results.every((r) => pageFor(r.path))).toBe(true);
    expect(new Set(results.map((r) => r.path)).size).toBe(results.length);
  }
});
it("isolates US PS5 routes, includes only real locations and covers every edition", () => {
  const paths = new Set<string>(),
    titles = new Set<string>(),
    headings = new Set<string>(),
    descriptions = new Set<string>();
  for (const p of pages) {
    check(/^\/ps5(?:\/[a-z0-9-]+)*$/.test(p.path), p.path);
    check(!paths.has(p.path) && !titles.has(p.title) && !headings.has(p.heading), "semantic duplicate " + p.path);
    const text = pageDescription(p);
    check(!descriptions.has(text) && text.length >= 45 && text.length < 190, "description " + p.path);
    descriptions.add(text);
    paths.add(p.path);
    titles.add(p.title);
    headings.add(p.heading);
    check(!retiredPath(p.path) && boardForPath(p.path) === "ps5", p.path);
    check(pageFor(p.path)?.title === p.title, "Resolution failed " + p.path);
    if (p.geo) {
      check(p.geo.sites.length && p.geo.sites.every((t) => placeByKey.has(t.key)), "unknown store " + p.path);
      if (p.geo.retailer) check(p.geo.sites.length > 1 && p.geo.sites.every((a) => a.shop === p.geo?.retailer), p.path);
    }
  }
  expect(paths.size).toBe(corePages.length + geoIndex.size * 4);
  expect(places.length).toBe(placeByKey.size);
  for (const site of places) {
    check(site.url.startsWith("https://www." + site.shop + ".com/"), site.url);
    check(site.address && site.city && site.region && /^\d{5}$/.test(site.zip), site.key);
    check(site.zone && /^(America|Pacific)\//.test(site.zone), site.key);
    check(site.lat > 10 && site.lat < 72 && site.lng < 0, site.key);
    for (const m of models) check(paths.has(scopedPath(storePath(site), m)), site.key);
  }
  for (const g of [...regions, ...cities]) {
    for (const shop of ["costco", "target"] as const) {
      const n = g.sites.filter((s) => s.shop === shop).length,
        url = localRetailerPath(g, shop);
      if (!n) {
        check(!url);
        continue;
      }
      check(url && paths.has(url) && pageFor(url)?.geo?.sites.length === n, "retailer filter " + g.path);
    }
  }
  for (const o of offers) {
    const listing = listingPath(o.model, o.shop);
    check(paths.has(listing));
    if (o.paths.length > 1) for (const route of o.paths) check(paths.has(listing + "/" + route));
  }
  expect(boardForPath("/account/ps5")).toBe("ps5");
  expect(boardForPath("/account/pokemon")).toBe("pokemon");
  expect(boardForPath("/account")).toBe("duo");
}, 25000);
it("publishes exactly the canonical set to the dedicated production sitemap", async () => {
  const old = process.env.NEXT_PUBLIC_INDEXABLE;
  try {
    process.env.NEXT_PUBLIC_INDEXABLE = "0";
    expect(await feed().text()).not.toContain("<loc>");
    process.env.NEXT_PUBLIC_INDEXABLE = "1";
    const xml = await feed().text();
    const values = Array.from(xml.matchAll(/<loc>(.*?)<\/loc>/g), (m) => m[1]);
    expect(values.length).toBeLessThan(50001);
    expect(values).toEqual(pages.map((p) => psBase + p.path));
    expect(xml.slice(xml.indexOf("<urlset"))).not.toMatch(/\/account|[?&]|\bundefined\b|<lastmod>/);
  } finally {
    if (old == null) delete process.env.NEXT_PUBLIC_INDEXABLE;
    else process.env.NEXT_PUBLIC_INDEXABLE = old;
  }
});
it("rejects invalid editions, unsupported methods, duplicate path segments and unknown locations", async () => {
  for (const parts of [
    ["invalid"],
    ["us", "stores", "missing"],
    ["us/consoles"],
    ["us", "consoles", "ps5-pro", "costco", "shipping"],
    ["pricing", "1-month"],
    ["us", "consoles", "PS5"],
    ["setup"],
  ]) {
    await expect(Page({ params: Promise.resolve({ parts }) })).rejects.toThrow("404");
  }
});
it("uses current route-specific observations and never propagates a national offer to store pages", () => {
  const store = placeByKey.get("costco-1718")!;
  const m = "disc",
    o = item("costco", m),
    t = item("target", m),
    s = item("gamestop", m),
    w = item("walmart", m);
  const at = 1798247000000;
  const on = reading(t, "shipping", at - 5000, "available", 64999, "Target");
  const warehouse = reading(o, "in-store", at - 8000, "available", null, "Costco", store.id);
  const quote = reading(w, "shipping", at - 18000, "marketplace", 105999, "Example merchant");
  const old = reading(s, "shipping", at - 18000, "sold-out", 64000, "GameStop");
  const data: Snapshot = {
    at,
    current: new Map([[targetKey(t, "shipping"), on]]),
    past: [quote, on, old, warehouse],
    localFinds: [warehouse],
  };
  const p = pageFor(scopedPath(storePath(store), m))!;
  const unknown = report(p, data);
  expect(unknown.onShelf).toHaveLength(0);
  expect(answer(unknown)).toContain("RestockWire tracks ");
  expect(answer(unknown)).not.toContain("cannot confirm");
  expect(unknown.history).toEqual([warehouse]);
  expect(unknown.lowest).toBe(0);
  data.current.set(targetKey(o, "in-store", store.id), warehouse);
  const yes = report(p, data);
  expect(yes.onShelf).toHaveLength(1);
  expect(answer(yes)).toContain(o.sku);
  expect(questions(yes).flat().join(" ")).toContain("#1718");
  const retail = report(pageFor("/ps5/us/prices/ps5-slim-disc")!, data);
  expect(retail.prices).toEqual([64999, 64000]);
  expect(retail.lowest).toBe(64000);
  const plan = report(pageFor("/ps5/pricing")!, data);
  expect(JSON.stringify(schema(plan))).toContain("P1M");
  for (const tier of prices) expect(answer(plan)).toContain("$" + tier);
});
const unescape = (s: string) =>
  s
    .replaceAll("&amp;", "&")
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&gt;", ">")
    .replaceAll("&lt;", "<");
async function audit(p: PageSpec, links: Map<string, Set<string>>) {
  const propsFor = props(p.path);
  const [page, meta] = await Promise.all([Page(propsFor), generateMetadata(propsFor)]);
  const html = renderToStaticMarkup(page);
  const fail = (message: string) => p.path + ": " + message;
  check(
    !/\u0000|\b(?:TODO|FIXME|TBD|undefined|NaN)\b|\[object Object\]|lorem ipsum|[\u4e00-\u9fa5]/i.test(html),
    fail("placeholder"),
  );
  const main = html.split('<script type="application/ld+json"')[0];
  check((main.match(/<h1>/g) || []).length === 1 && main.includes("ps-answer"), fail("intro"));
  check(
    meta.title === p.title && meta.alternates?.canonical === psBase + p.path && meta.description === pageDescription(p),
    fail("metadata"),
  );
  const graph = JSON.parse(html.split('<script type="application/ld+json">')[1].split("</script>")[0])["@graph"];
  const body = unescape(main.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
  const all = graph[0],
    trail = graph[1],
    faq = graph[2];
  check(body.includes(p.heading) && body.includes(all.description) && all.url === psBase + p.path, fail("schema/body"));
  check(
    body.includes("Explore more") && body.includes("Common questions") && body.includes("Dec 26, 2026"),
    fail("visible update and related content"),
  );
  check(trail.itemListElement.at(-1).item === all.url, fail("breadcrumb"));
  check(faq.mainEntity.length >= 2, fail("questions missing"));
  for (const q of faq.mainEntity)
    check(body.includes(q.name) && body.includes(q.acceptedAnswer.text), fail("hidden FAQ"));
  if (p.geo?.store) {
    const t = p.geo.store;
    check(body.includes(t.address) && body.includes(t.zip) && body.includes("#" + t.id), fail("store facts"));
    check(html.includes(t.url) && html.includes("maps/dir/"), fail("directions"));
    if (p.model) check(body.includes(item(t.shop, p.model).sku), fail("sku"));
  }
  if (p.model && !p.otherModel) check(body.includes(consoles[p.model].name), fail("model"));
  const to = new Set<string>();
  for (const match of html.matchAll(/ href="([^"]+)"/g)) {
    const href = unescape(match[1]);
    if (!href.startsWith("/ps5") || href.endsWith(".webp")) continue;
    const path = href.split(/[?#]/)[0];
    check(pageFor(path), fail("broken link " + path));
    to.add(path);
  }
  check(to.size >= 4 && body.length > 550, fail("missing detail"));
  if (p.kind === "geo" && p.geo && !p.geo.store) {
    const children = graph.find((g: { "@type": string }) => g["@type"] === "ItemList");
    check(children?.numberOfItems === p.geo.children.length, fail("wrong child count"));
    for (const entry of children.itemListElement)
      check(to.has(entry.url.slice(psBase.length)), fail("hidden structured location"));
  }
  links.set(p.path, to);
}
it(
  "audits server HTML, canonical metadata, store facts, matching structured data and internal links",
  async () => {
    // The optional offline sample contains only public readings. Never query a
    // live database from a test or include accounts and private watch activity.
    if (process.env.RW_PS5_PUBLIC_SAMPLE) {
      const { current, history, at } = JSON.parse(readFileSync(process.env.RW_PS5_PUBLIC_SAMPLE, "utf8")) as {
        current: [string, Reading][];
        history: Reading[];
        at: number;
      };
      const past = history.filter((x) => !x.store),
        localFinds = history.filter((x) => x.store && positive(x.state));
      for (const d of history)
        if (d.store) {
          const key = d.key.split(":")[0] + "-" + d.store;
          state.history.set(key, [...(state.history.get(key) ?? []), d]);
        }
      state.sample = { at, current: new Map(current), past, localFinds };
      console.log("PS5 observed sample", current.length, "public checks and", history.length, "dated changes");
    }
    const links = new Map<string, Set<string>>();
    const subset = new Set([
      ...corePages.map((p) => p.path),
      localPath,
      ...[...geoIndex.values()]
        .filter(
          (g) =>
            g.store?.id === "1718" ||
            g.city === "Richland" ||
            g.path === "/ps5/us/stores/washington/at-target" ||
            g.store?.id === "3412",
        )
        .map((g) => g.path),
    ]);
    for (const p of pages) if (full || subset.has(p.path)) await audit(p, links);
    if (full) {
      const reached = new Set(["/ps5"]);
      for (const from of reached) for (const href of links.get(from) ?? []) reached.add(href);
      check.equal(
        reached.size,
        links.size,
        "Orphans: " + [...links.keys()].filter((x) => !reached.has(x)).slice(0, 20),
      );
      console.log(
        "PS5 static HTML audit",
        links.size,
        "URLs",
        regions.length,
        "regions",
        cities.length,
        "cities",
        places.length,
        "stores",
      );
    }
  },
  full ? 1200000 : 30000,
);
