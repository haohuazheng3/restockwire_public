import { describe, expect, it, vi } from "vitest";
import { GET as searchFeed } from "@/app/api/search-index/route";
import { GET as pokemonSitemap } from "@/app/sitemap-pokemon.xml/route";
import { base, listings, monitoredShops, plans, products, retailers, sets, shops } from "@/lib/pokemon/catalog";
import { details, manual } from "@/lib/pokemon/details";
import { helpTopics, timing } from "@/lib/pokemon/guides";
import {
  account, ancestors, available, compare, formats, formatUrl, help, home, matrix, pageMap, pages,
  paths, planUrl, pokemonLinks, pokemonSearch, pricing, seriesUrl, shopUrl, stores, us,
  type PageInfo,
} from "@/lib/pokemon/pages";
import { searchIndex, type SearchEntry } from "@/lib/search";

// Keep the original requested editions independent of catalog order and newly added packs.
const original = [
  "30th-celebration/elite-trainer-box", "30th-celebration/booster-bundle",
  "ascended-heroes/elite-trainer-box", "prismatic-evolutions/elite-trainer-box",
  "ascended-heroes/booster-bundle", "30th-celebration/ultra-premium-collection",
  "destined-rivals/elite-trainer-box", "30th-celebration/poster-collection",
  "30th-celebration/ditto-premium-collection", "30th-celebration/mini-tin",
  "30th-celebration/ex-box", "30th-celebration/tin", "prismatic-evolutions/super-premium-collection",
].map((path) => "/pokemon/us/" + path);
const byKind = (kind: PageInfo["kind"]) => pages.filter((page) => page.kind === kind);
const retailerPages = byKind("retailer");
const index = pokemonSearch();

describe("US Pokémon page tree", () => {
  it("gives every page a unique address, title and description and a finite breadcrumb chain to the root", () => {
    expect(pageMap.size).toBe(pages.length);
    expect(pages.filter((p) => !p.parent).map((p) => p.path)).toEqual([home]);
    for (const field of ["path", "title", "description"] as const) {
      const values = pages.map((page) => page[field].trim().toLowerCase());
      expect(values).not.toContain("");
      expect(new Set(values).size, field).toBe(pages.length);
    }
    for (const page of pages) {
      const seen = new Set([page.path]);
      let current = page;
      while (current.parent) {
        expect(seen.has(current.parent), page.path).toBe(false);
        seen.add(current.parent);
        expect(pageMap.has(current.parent), current.parent).toBe(true);
        current = pageMap.get(current.parent)!;
      }
      expect(current.path).toBe(home);
      expect(ancestors(page).map((p) => p.path)).toEqual([...seen].reverse());
    }
    expect(paths).not.toContain(account);
  });

  it("covers every product across only the four active retailers", () => {
    expect(shops).toEqual(["target", "walmart", "amazon", "costco"]);
    expect(monitoredShops).toEqual(shops);
    expect(byKind("series")).toHaveLength(sets.length);
    expect(byKind("product")).toHaveLength(products.length);
    expect(retailerPages).toHaveLength(products.length * shops.length);
    for (const product of products) {
      expect(pageMap.get(product.path)).toMatchObject({ kind: "product", parent: seriesUrl(product.series) });
      for (const store of shops) {
        const page = pageMap.get(product.path + "/" + store);
        expect(page).toMatchObject({ kind: "retailer", parent: product.path, store });
        expect(page?.product?.id).toBe(product.id);
        expect(page?.title).toContain(retailers[store]);
      }
    }
    const requested = original.flatMap((path) => shops.map((store) => pageMap.get(path + "/" + store)));
    expect(new Set(requested.map((p) => p?.path))).toHaveLength(52);
    expect(requested.every((p) => p?.kind === "retailer")).toBe(true);
    expect(requested.filter((p) => p?.listing)).toHaveLength(38);
  });

  it("keeps the retired Perfect Order ETB and its retailer branches out of discovery", () => {
    // The standalone ETB stays retired. The Costco multipack path only shares its prefix.
    const root = seriesUrl("Perfect Order") + "/elite-trainer-box";
    const retired = (path: string) => path === root || path.startsWith(root + "/");
    expect(pages.some((p) => retired(p.path))).toBe(false);
    expect([...pageMap.keys()].some(retired)).toBe(false);
    expect(index.some((entry) => retired(entry.h))).toBe(false);
    expect(pokemonLinks(true)).not.toMatch(/perfect-order\/elite-trainer-box(?![-\w])/);
  });

  it("restores the Delta Reign and Pitch Black series with their product and retailer branches", () => {
    for (const series of ["Delta Reign", "Pitch Black"]) {
      const root = seriesUrl(series);
      expect(pageMap.get(root)).toMatchObject({ kind: "series", series });
      for (const name of ["elite-trainer-box", "booster-bundle", "booster-display-box"]) {
        expect(pageMap.get(root + "/" + name)).toMatchObject({ kind: "product" });
        for (const store of ["target", "walmart", "amazon"] as const)
          expect(pageMap.get(root + "/" + name + "/" + store)?.listing?.store, series + " " + name).toBe(store);
        expect(pageMap.get(root + "/" + name + "/costco")?.listing).toBeUndefined();
      }
      expect(pokemonLinks(true)).toContain(root);
    }
  });

  it("restores Perfect Order for the Costco multipack without reviving the retired single ETB", () => {
    const root = seriesUrl("Perfect Order");
    const box = root + "/elite-trainer-box";
    const multipack = box + "-and-booster-bundle-2-pack";
    expect(pageMap.get(root)?.kind).toBe("series");
    expect(pageMap.get(multipack + "/costco")?.listing?.sku).toBe("2007493");
    for (const path of [box, ...shops.map((store) => box + "/" + store)]) {
      expect(pageMap.has(path)).toBe(false);
      expect(index.some((entry) => entry.h === path)).toBe(false);
    }
  });

  it("attributes package contents and keeps guide destinations within the chosen retailer", () => {
    const reasons = new Set<string>();
    for (const product of products) {
      const info = details(product);
      expect(info.description.length).toBeGreaterThan(45);
      expect(Object.values(product.links)).toContain(info.source);
      for (const store of shops.filter((k) => !product.stores.includes(k))) {
        const guide = manual(product, store);
        const url = new URL(guide.url);
        expect(url.protocol).toBe("https:");
        expect(url.hostname).toBe("www." + store + ".com");
        expect(guide.reason.length).toBeGreaterThan(40);
        reasons.add(guide.reason);
        if (guide.alternative) {
          expect(guide.alternative).not.toBe(product.path);
          expect(pageMap.get(guide.alternative + "/" + store)?.listing?.store).toBe(store);
        }
      }
    }
    expect(reasons.size).toBeGreaterThan(35);
  });

  it("limits automatic stock claims and searchable item numbers to real listings", () => {
    const monitored = retailerPages.filter((p) => p.listing);
    const manual = retailerPages.filter((p) => !p.listing);
    expect(monitored).toHaveLength(113);
    expect(manual).toHaveLength(63);
    expect(monitored.map((p) => p.path).sort()).toEqual([...new Set(listings.map((l) => l.path))].sort());
    for (const listing of listings) {
      const p = pageMap.get(listing.path)!;
      expect(p.items).toContain(listing);
      expect(p.description).toContain(listing.sku);
      expect(searchIndex(index, listing.sku)[0]).toMatchObject({ h: p.path, s: expect.stringContaining("Monitored") });
    }
    for (const p of manual) {
      expect(p.title).toMatch(/buying guide/i);
      expect(p.description).toMatch(/manual/i);
      expect(p.description).toMatch(/no automatic alert/i);
      expect(index.find((item) => item.h === p.path)?.s).toMatch(/manual buying guide/i);
    }
  });

  it("keeps deactivated retailers and their SKU identifiers out of AI and search offers", () => {
    expect(paths).toHaveLength(325);
    expect(byKind("retailerHistory")).toHaveLength(4);
    expect(byKind("buyer")).toHaveLength(7);
    expect(byKind("buying")).toHaveLength(1);
    expect(paths).not.toContain("/pokemon/help/iphone-duo");
    expect(pageMap.get("/pokemon/us/msrp")?.kind).toBe("msrp");
    expect(pageMap.get("/pokemon/us/releases")?.kind).toBe("releases");
    const retired = /game\s*stop|\b(?:449048|452105|450768|452997)\b|macy[’']?s|2902962[45]|sam[’']?s\s*club|19170800669/i;
    expect(paths.filter((p) => retired.test(p))).toEqual([]);
    expect(JSON.stringify(index)).not.toMatch(retired);
    for (const full of [false, true]) {
      const ai = pokemonLinks(full);
      for (const name of Object.values(retailers)) expect(ai).toContain(name);
      expect(ai).not.toMatch(retired);
      expect(ai).not.toMatch(/(?:five|5|six|6|seven|7) US retailers/i);
    }
  });

  it("exposes coverage, stock, retailer comparisons, series and distinct package formats", () => {
    expect(pageMap.get(matrix)).toMatchObject({ kind: "coverage", parent: us });
    expect(pageMap.get(available)).toMatchObject({ kind: "available", parent: us });
    expect(pageMap.get(stores)).toMatchObject({ kind: "stores", parent: us });
    for (const store of shops) expect(pageMap.get(shopUrl(store))).toMatchObject({ kind: "shop", parent: stores, store });
    const pairs = byKind("pair").map((page) => {
      expect(page.parent).toBe(compare);
      return [page.pair!.a, page.pair!.b].sort().join("/");
    });
    expect(pairs.sort()).toEqual(shops.flatMap((a, i) => shops.slice(i + 1).map((b) => [a, b].sort().join("/"))).sort());
    for (const series of sets) {
      const path = seriesUrl(series);
      expect(pageMap.get(path)).toMatchObject({ kind: "series", series, parent: us });
      const branches = byKind("seriesShop").filter((page) => page.parent === path);
      expect(branches.map((p) => p.store)).toEqual(products.filter((p) => p.series === series).length > 1 ? shops : []);
    }
    for (const format of formats) {
      expect(pageMap.get(formatUrl(format.id))).toMatchObject({ kind: "format", parent: us });
      expect(products.some(format.match), format.id).toBe(true);
    }
    for (const p of products) expect(formats.filter((f) => f.match(p)), p.title).toHaveLength(1);
  });

  it("publishes three product-based plan pages and links support for timing, notifications and billing", () => {
    expect(pageMap.get(pricing)).toMatchObject({ kind: "plans", parent: home });
    expect(byKind("plan")).toHaveLength(3);
    expect(plans.map((p) => [p.limit, p.usd])).toEqual([[5, 5], [10, 10], [20, 20]]);
    for (const plan of plans) {
      const page = pageMap.get(planUrl(plan.limit));
      expect(page).toMatchObject({ kind: "plan", parent: pricing, plan });
      expect(page?.title).toContain("$" + plan.usd + " per month");
      expect(page?.title).toContain(plan.limit + " products");
    }
    expect(pageMap.get(help)).toMatchObject({ kind: "help", parent: home });
    expect(helpTopics.map((t) => t.slug)).toEqual(expect.arrayContaining([
      "getting-started", "coverage", "stock-status", "timing", "notifications", "manage-membership", "refunds",
    ]));
    for (const topic of helpTopics) {
      expect(pageMap.get(help + "/" + topic.slug)).toMatchObject({ kind: "topic", parent: help, title: topic.title, description: topic.answer });
    }
    expect(timing).toMatch(/as fast as every 5 seconds.*every 30 seconds.*delayed by at least 5 minutes.*two consecutive checks.*immediately start sending.*delivery times vary/);
    expect(timing).not.toMatch(/every (15|60|120) seconds/);
  });
});

describe("Pokémon discovery", () => {
  it("matches retailer, abbreviation and real SKU queries in the complete site search feed", async () => {
    const all: SearchEntry[] = await searchFeed().json();
    expect(all.filter((entry) => entry.h.startsWith("/pokemon"))).toEqual(index);
    expect(index.map((entry) => entry.h)).toEqual(paths);
    const top = (q: string) => searchIndex(all, q)[0]?.h;
    for (const query of ["pokemon polling frequency", "instant pokemon alerts", "pokemon alert speed", "pokemon polling interval"]) {
      expect(top(query), query).toBe(help + "/timing");
    }
    expect(top("151 BB Target")).toBe("/pokemon/us/151/booster-bundle/target");
    expect(top("phantasmal flames etb walmart")).toBe("/pokemon/us/phantasmal-flames/elite-trainer-box/walmart");
    expect(top("chaos rising bb target")).toBe("/pokemon/us/chaos-rising/booster-bundle/target");
    expect(top("Pokémon 30th ETB Target")).toBe(original[0] + "/target");
    expect(top("ETB Target 1010892076")).toBe(original[0] + "/target");
    expect(top("b0h78bb9ty")).toBe(original[0] + "/amazon");
    expect(top("30th UPC Target")).toBe(original[5] + "/target");
    expect(searchIndex(index, "GameStop")).toEqual([]);
    expect(searchIndex(index, "449048")).toEqual([]);
    expect(searchIndex(index, "29029625")).toEqual([]);
    expect(searchIndex(index, "19170800669")).toEqual([]);
    expect(searchIndex(index, "Macy's")).toEqual([]);
    expect(top("Prismatic Evolutions SPC Walmart")).toBe(original[12] + "/walmart");
    expect(top("Ascended Heroes BB Amazon")).toBe(original[4] + "/amazon");
    expect(top("Destined Rivals ETB Target")).toBe(original[6] + "/target");
  });

  it("keeps the full AI directory and the public XML feed in exact agreement with the canonical graph", async () => {
    const links = (full: boolean) => Array.from(pokemonLinks(full).matchAll(/^- \[.+?\]\((https?:\/\/[^)]+)\)/gm), (m) => m[1]);
    const absolute = paths.map((path) => base + path);
    for (const full of [false, true]) expect(pokemonLinks(full)).toContain(timing);
    expect(links(true)).toEqual(absolute);
    const short = links(false);
    expect(short).toEqual(expect.arrayContaining([home, matrix, pricing, help, ...original].map((path) => base + path)));
    expect(short.every((url) => absolute.includes(url))).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_INDEXABLE", "1");
    try {
      const xml = await pokemonSitemap().text();
      const listed = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1]);
      expect(listed).toEqual(absolute);
      expect(listed).toEqual(links(true));
      expect(xml).not.toMatch(/<lastmod>|\/account\/|\/api\//);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
