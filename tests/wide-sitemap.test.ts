import { describe, expect, it } from "vitest";
import sitemap from "@/app/sitemap";
import { GET as pokemonSitemap } from "@/app/sitemap-pokemon.xml/route";
import { paths as pokemonPaths } from "@/lib/pokemon/pages";
import { publicRouteCheck } from "@/lib/seo/routes";
import { SITEMAPS } from "@/lib/gsc";
import robots from "@/app/robots";
import { retiredPath } from "@/lib/publicSurface";

describe("the active feeds", () => {
  it("uses the same sitemap list in robots and Search Console, with no retired feed or page", () => {
    const before = process.env.NEXT_PUBLIC_INDEXABLE;
    try {
      process.env.NEXT_PUBLIC_INDEXABLE = "1";
      expect(robots().sitemap).toEqual(SITEMAPS);
      expect(SITEMAPS.map((u) => new URL(u).pathname)).toEqual(["/sitemap.xml", "/sitemap-pokemon.xml", "/sitemap-costco.xml", "/sitemap-ps5.xml", "/sitemap-gpu.xml", "/sitemap-gold.xml"]);
      expect(sitemap().filter((entry) => retiredPath(new URL(entry.url).pathname))).toEqual([]);
    } finally {
      if (before === undefined) delete process.env.NEXT_PUBLIC_INDEXABLE;
      else process.env.NEXT_PUBLIC_INDEXABLE = before;
    }
  });
});

describe("/sitemap-pokemon.xml", () => {
  it("lists each canonical public Pokémon page once, matching the main feed", async () => {
    const before = process.env.NEXT_PUBLIC_INDEXABLE;
    try {
      process.env.NEXT_PUBLIC_INDEXABLE = "1";
      expect(publicRouteCheck("/sitemap-pokemon.xml")).toBeNull();
      const response = pokemonSitemap();
      expect(response.headers.get("content-type")).toContain("application/xml");
      const xml = await response.text();
      expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
      const urls = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1]);
      expect(urls).toEqual(pokemonPaths.map((path) => "https://restockwire.com" + path));
      expect(new Set(urls).size).toBe(urls.length);
      expect(pokemonPaths).toEqual(expect.arrayContaining(["/pokemon", "/pokemon/us", "/pokemon/pricing"]));
      expect(pokemonPaths.filter((path) => !/^\/pokemon(?:\/[a-z0-9-]+)*$/.test(path) || publicRouteCheck(path))).toEqual([]);
      const main = (await sitemap()).map((entry) => entry.url).filter((url) => new URL(url).pathname.startsWith("/pokemon"));
      expect(main.sort()).toEqual(urls.sort());
    } finally {
      if (before === undefined) delete process.env.NEXT_PUBLIC_INDEXABLE;
      else process.env.NEXT_PUBLIC_INDEXABLE = before;
    }
  });

  it("does not advertise the Pokémon feed or its URLs on a private deployment", async () => {
    const before = process.env.NEXT_PUBLIC_INDEXABLE;
    try {
      process.env.NEXT_PUBLIC_INDEXABLE = "0";
      expect(robots().sitemap).toBeUndefined();
      expect(await pokemonSitemap().text()).not.toContain("<loc>");
    } finally {
      if (before === undefined) delete process.env.NEXT_PUBLIC_INDEXABLE;
      else process.env.NEXT_PUBLIC_INDEXABLE = before;
    }
  });
});
