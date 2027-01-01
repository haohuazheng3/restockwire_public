import assert from "node:assert/strict";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as guide } from "@/app/llms.txt/route";
import { GET as fullGuide } from "@/app/llms-full.txt/route";
import robots from "@/app/robots";
import { GET as sitemap } from "@/app/sitemap-costco.xml/route";
import { base } from "@/lib/pokemon/catalog";
import {
  bundles, cities, costcoPath, costcoPaths, costcoRoot, description, directoryPath,
  heading, methods, regions, resolveCostco, warehouses, type Method, type Warehouse,
} from "@/lib/pokemon/costcoDirectory";
import { setupEntry } from "@/lib/pokemon/entry";
import { paths as catalogPaths } from "@/lib/pokemon/pages";
import { setupState } from "@/lib/pokemon/setup";
import { publicRouteCheck } from "@/lib/seo/routes";

// The Apple section normally reads site-wide statistics. Keep both real
// route handlers and the Pokémon sections, without needing a live database.
vi.mock("@/lib/content/llms", () => ({ llmsTxt: async () => "", llmsFullTxt: async () => "" }));
afterEach(() => vi.unstubAllEnvs());

const paths = [...costcoPaths()];
const canonical = new Set(paths);
const skuList = ["2007493", "2007495", "2007497", "2007498", "2007501"];
const irvine = "/pokemon/us/retailers/costco/warehouses/california/irvine/454";

describe("US Costco Pokémon directory", () => {
  it("preserves unique official warehouse IDs and groups locations under their actual region and city", () => {
    expect(warehouses).toHaveLength(660);
    expect(new Set(warehouses.map((w) => w.id)).size).toBe(660);
    expect(regions.size).toBe(49);
    expect(cities.size).toBe(577);
    expect(resolveCostco(directoryPath)?.geo?.sites).toBe(warehouses);
    expect(resolveCostco(irvine)?.site).toMatchObject({ id: "454", state: "CA", city: "Irvine" });
    expect(resolveCostco(directoryPath + "/puerto-rico/bayamon")?.geo?.sites.map((s) => s.id)).toEqual(["363", "364"]);
    for (const site of warehouses) {
      const url = new URL(site.url);
      assert.equal(url.origin, "https://www.costco.com");
      assert(url.pathname.startsWith("/warehouse-locations/"));
      assert(url.pathname.endsWith("-" + site.state.toLowerCase() + "-" + site.id + ".html"));
      assert(resolveCostco(site.regionPath)?.geo?.sites.includes(site), site.regionPath);
      assert(resolveCostco(site.cityPath)?.geo?.sites.includes(site), site.cityPath);
    }
  });

  it("covers 9,900 location × method × item pages, plus every directory, geographic and product hub", () => {
    expect(methods).toEqual(["online", "in-store", "queue"]);
    expect(bundles.map((l) => l.sku).sort()).toEqual(skuList);
    expect(paths).toHaveLength(16_485);
    expect(canonical.size).toBe(paths.length);
    expect(catalogPaths.filter((path) => canonical.has(path))).toEqual([]);
    const check = (site?: Warehouse, method?: Method, item?: (typeof bundles)[number]) => {
      const path = [site?.path ?? costcoRoot, method, item?.sku].filter(Boolean).join("/");
      assert.equal(costcoPath(site, method, item), path);
      assert(canonical.has(path), path);
      const page = resolveCostco(path);
      assert(page, path);
      assert.equal(page.site?.id, site?.id, path);
      assert.equal(page.method, method, path);
      assert.equal(page.item?.sku, item?.sku, path);
    };
    for (const site of [undefined, ...warehouses]) {
      if (site) {
        check(site);
        for (const item of bundles) check(site, undefined, item);
      }
      for (const method of methods) {
        check(site, method);
        for (const item of bundles) check(site, method, item);
      }
    }
  });

  it("resolves each discoverable path to one unique heading and description, keeping setup focused on the right bundle", () => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    const setup = new Set<string>();
    for (const path of paths) {
      assert.match(path, /^\/pokemon(?:\/[a-z0-9-]+)+$/);
      assert.equal(publicRouteCheck(path), null, path);
      const page = resolveCostco(path);
      assert(page && page.path === path, path);
      const title = heading(page);
      const summary = description(page);
      assert(title && !titles.has(title), path);
      assert(summary && !descriptions.has(summary), path);
      titles.add(title);
      descriptions.add(summary);
      const link = setupEntry(path);
      const product = page.item?.product.id;
      assert.equal(link, "/pokemon/setup?" + (product ? "add=" + product + "&" : "") + "focus=costco", path);
      if (!setup.has(link)) {
        const state = setupState(Object.fromEntries(new URL(link, base).searchParams));
        assert.deepEqual(state.ids, product ? [product] : []);
        assert.equal(state.focus, "costco");
        assert.equal(state.step, 1);
        assert.equal(state.eventsEnabled, false);
        setup.add(link);
      }
    }
    expect(setup.size).toBe(6);
  });

  it("rejects bogus locations, mixed dimensions, unsupported pickup, control SKUs and alternate URL spellings before rendering", () => {
    for (const path of [
      directoryPath + "/wyoming",
      directoryPath + "/california/irvine/1",
      directoryPath + "/california/irvine/0454",
      directoryPath + "/california/irvine/999999/online/2007495",
      directoryPath + "/California/irvine/454",
      directoryPath + "/california/irvine/online/2007495",
      costcoRoot + "/2007495",
      costcoRoot + "/online/2022357",
      costcoRoot + "/queue/1511996",
      irvine + "/pickup/2007495",
      irvine + "/2007495/queue",
      irvine + "/online//2007495",
      irvine + "/in-store/2007495/extra",
      irvine + "/online/4201046749",
      irvine + "/queue/2007495%2Fonline",
      irvine + "/../online",
    ]) {
      expect(resolveCostco(path), path).toBeNull();
      expect(publicRouteCheck(path), path).toEqual({ notFound: true });
    }
    expect(publicRouteCheck(costcoRoot)).toBeNull();
  });
});

describe("Costco search and answer engine discovery", () => {
  it("publishes each canonical path exactly once in the dedicated production sitemap", async () => {
    vi.stubEnv("NEXT_PUBLIC_INDEXABLE", "1");
    expect(publicRouteCheck("/sitemap-costco.xml")).toBeNull();
    expect(robots().sitemap).toContain(base + "/sitemap-costco.xml");
    const response = sitemap();
    expect(response.headers.get("content-type")).toContain("application/xml");
    const xml = await response.text();
    expect(xml).not.toContain("<lastmod>");
    const urls = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1]);
    expect(urls).toEqual(paths.map((path) => base + path));
    expect(Buffer.byteLength(xml)).toBeLessThan(4 * 1024 * 1024);
  });

  it("omits the sitemap and its locations on non-indexable deployments", async () => {
    vi.stubEnv("NEXT_PUBLIC_INDEXABLE", "0");
    expect(robots().sitemap).toBeUndefined();
    expect(await sitemap().text()).not.toContain("<loc>");
  });

  it("makes the three paths and sitemap discoverable from both AI guides, and identifies online-only member alerts", async () => {
    vi.stubEnv("NEXT_PUBLIC_INDEXABLE", "1");
    for (const handler of [guide, fullGuide]) {
      const text = await (await handler()).text();
      const links = new Set(Array.from(text.matchAll(/\]\((https?:\/\/[^)]+)\)/g), (m) => m[1]));
      for (const path of [directoryPath, "/sitemap-costco.xml", ...methods.map((m) => costcoRoot + "/" + m)])
        assert(links.has(base + path), path);
      expect(text).toContain("In-store alerts cover Ascended Heroes item 2007495 only");
      expect(text).toContain("2007495");
      expect(text).toContain("We check warehouses through the day");
      expect(text).not.toMatch(/online every \d+|signals every \d+|warehouses about every/);
      expect(text).toContain("manual verification of the waiting room for the exact item");
      expect(text).toContain("each Costco item online on a fixed schedule, with or without subscribers");
      expect(text).toContain("queue signals through the day");
      if (handler === fullGuide) {
        for (const path of [...regions.keys(), ...warehouses.map((s) => s.path)]) assert(links.has(base + path), path);
        for (const m of methods) for (const item of bundles) assert(links.has(base + costcoPath(undefined, m, item)));
      }
    }
  });
});
