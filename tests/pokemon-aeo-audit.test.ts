// Full offline check: RW_POKEMON_FULL=1 npm test -- tests/pokemon-aeo-audit.test.ts --silent=false
// Exercises the actual server page components with no database or HTTP requests.
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { createHash } from "node:crypto";
import { strict as assert } from "node:assert";
import { expect, it, vi } from "vitest";
import { GET as pokemonXml } from "@/app/sitemap-pokemon.xml/route";
import { GET as costcoXml } from "@/app/sitemap-costco.xml/route";
import Page, { generateMetadata } from "@/app/pokemon/[[...parts]]/page";
import { publicRouteCheck } from "@/lib/seo/routes";
import { base, products, shops } from "@/lib/pokemon/catalog";
import { home, pages, paths } from "@/lib/pokemon/pages";
import { setupPath } from "@/lib/pokemon/entry";
import {
  bundles,
  costcoPaths,
  resolveCostco,
  cities,
  regions,
  warehouses,
  methods,
} from "@/lib/pokemon/costcoDirectory";
import { warehouseItem } from "@/lib/pokemon/costcoReadings";
import { pageFacts, sitemapUrls } from "./pokemon-aeo-audit";

vi.mock(import("@/lib/db"), async (original) => ({
  ...(await original()),
  hasDatabase: () => false,
  db: () => {
    throw new Error("Offline audit");
  },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => "/pokemon",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("Unexpected 404");
  },
}));
vi.mock("@/components/ui/PendingLink", () => ({
  PendingLink: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children),
}));

const costco = Array.from(costcoPaths());
const all = [...paths, ...costco];
const props = (path: string) => ({ params: Promise.resolve({ parts: path.split("/").slice(2) }) });

it("checks every Pokémon URL against both sitemap feeds, routing, metadata and the size of the inventory matrix", async () => {
  vi.stubEnv("NEXT_PUBLIC_INDEXABLE", "1");
  try {
    expect(sitemapUrls(await pokemonXml().text(), base)).toEqual(paths);
    expect(sitemapUrls(await costcoXml().text(), base)).toEqual(costco);
  } finally {
    vi.unstubAllEnvs();
  }
  const titles = new Set<string>(),
    descriptions = new Set<string>();
  const risk = { nationalOnline: 0, noConfirmedQueueFeed: 0, localItemMonitored: 0, noLocalItemFeed: 0 };
  for (const path of all) {
    assert.equal(publicRouteCheck(path), null, path);
    const meta = await generateMetadata(props(path));
    assert.equal(meta.alternates?.canonical, base + path);
    for (const [key, set] of [
      ["title", titles],
      ["description", descriptions],
    ] as const) {
      const text = meta[key];
      assert(typeof text === "string" && text.trim(), key + " missing at " + path);
      const value = text.toLowerCase().replace(/\s+/g, " ").trim();
      assert(!set.has(value), key + " repeated at " + path);
      set.add(value);
    }
    const p = resolveCostco(path);
    if (p?.site && p.item && p.method) {
      if (p.method === "online") risk.nationalOnline++;
      else if (p.method === "queue") risk.noConfirmedQueueFeed++;
      else if (p.item.sku === warehouseItem) risk.localItemMonitored++;
      else risk.noLocalItemFeed++;
    }
  }
  expect(Object.values(risk).reduce((a, b) => a + b, 0)).toBe(warehouses.length * bundles.length * methods.length);
  const retailer = pages.filter((p) => p.kind === "retailer");
  expect(retailer).toHaveLength(products.length * shops.length);
  console.info("Pokémon URL coverage", {
    catalog: paths.length,
    costco: costco.length,
    total: all.length,
    products: products.length,
    retailers: shops.length,
    monitored: retailer.filter((p) => p.listing).length,
    manual: retailer.filter((p) => !p.listing).length,
    regions: regions.size,
    cities: cities.size,
    locations: warehouses.length,
    localMatrix: risk,
  });
}, 30_000);

it.runIf(process.env.RW_POKEMON_FULL === "1")(
  "renders all public Pokémon pages offline, checks internal links, fragments, markup and reachability",
  async () => {
    const edges = new Map<string, Set<string>>();
    const ids = new Map<string, Set<string | undefined>>();
    const fragments: [string, string, string][] = [];
    let setupEntries = 0;
    const headings = new Map<string, number>();
    const exact = new Map<string, number>(),
      locationTemplates = new Map<string, number>();
    function track(map: Map<string, number>, text: string) {
      const key = createHash("sha256").update(text).digest("hex");
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    for (const path of all) {
      const stream = await renderToReadableStream(await Page(props(path)));
      await stream.allReady;
      const html = await new Response(stream).text();
      const facts = pageFacts(html, base + path);
      assert.doesNotMatch(facts.body, /(?:stock checks|costco online alerts) are temporarily unavailable|alerts paused until a fresh check|poller offline|offline audit|scrapely|HTTP (?:403|429|50\d)\b/i, path);
      assert.doesNotMatch(html, /game\s*stop|(?:five|5) US retailers/i, path);
      assert(html.includes("data-pokemon-delay") && html.includes("5+ min delay"), "Missing public delay on " + path);
      assert(html.includes("data-pokemon-verdict"), "Missing first-screen answer on "+path);
      if (!path.endsWith("/iphone-duo")) {
        assert(html.includes('id="offer-history"'), "Missing matching price history on "+path);
      }
      track(exact, facts.body);
      track(headings, facts.heading);
      const site = resolveCostco(path)?.site;
      if (site) {
        // This flags dependence on a common template, not a search engine's
        // duplicate classification. Local readings are intentionally absent.
        const neutral = facts.body
          .replaceAll("#" + site.id, "#ID")
          .replaceAll(site.city + ", " + site.state, "CITY, STATE")
          .replaceAll(site.city, "CITY")
          .replaceAll(site.region, "REGION");
        track(locationTemplates, neutral);
      }
      ids.set(path, facts.ids);
      const out = new Set<string>();
      for (const link of facts.links) {
        const [target, id] = link.split("#");
        if (target === setupPath) {
          setupEntries++;
          continue;
        }
        if (id) fragments.push([path, target, id]);
        if (target !== path) out.add(target);
      }
      edges.set(path, out);
    }
    const broken: string[] = [];
    for (const [from, links] of edges)
      for (const target of links) if (!edges.has(target)) broken.push(from + " → " + target);
    for (const [from, target, id] of fragments)
      if (!ids.get(target)?.has(id)) broken.push(from + " → " + target + "#" + id);
    const reachable = new Set([home]);
    for (const path of reachable)
      for (const target of edges.get(path) ?? []) if (edges.has(target)) reachable.add(target);
    const orphan = all.filter((p) => !reachable.has(p));
    console.info("Pokémon server HTML", {
      rendered: all.length,
      linkedFromHome: reachable.size,
      distinctEdges: [...edges.values()].reduce((n, set) => n + set.size, 0),
      fragments: fragments.length,
      setupEntries,
      broken: broken.length,
      unreachable: orphan.length,
      duplicateBodies: all.length - exact.size,
      largestSharedH1: Math.max(...headings.values()),
      locationTemplatesWithoutReadings: locationTemplates.size,
      largestSharedTemplate: Math.max(...locationTemplates.values()),
    });
    expect(broken.slice(0, 10)).toEqual([]);
    expect(orphan.slice(0, 10)).toEqual([]);
    expect(exact.size).toBe(all.length);
    expect(headings.size).toBe(all.length);
  },
  300_000,
);
