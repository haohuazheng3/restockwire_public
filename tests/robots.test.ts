import { afterAll, beforeAll, describe, expect, it } from "vitest";
import robots, { NAMED_AGENTS } from "@/app/robots";
import sitemap from "@/app/sitemap";
import { paths as pokemonPaths } from "@/lib/pokemon/pages";
import { costcoPaths } from "@/lib/pokemon/costcoDirectory";
import { retiredPath } from "@/lib/publicSurface";

/** Google's robots.txt matching: `*` is any run of characters, `$` anchors the end; the longest matching rule wins, allow wins a tie. */
function allowed(rules: { allow: string[]; disallow: string[] }, url: string): boolean {
  const re = (p: string) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$")}`);
  const best = (list: string[]) => Math.max(-1, ...list.filter((p) => re(p).test(url)).map((p) => p.length));
  return best(rules.allow) >= best(rules.disallow);
}

describe("robots.txt once the site is indexable", () => {
  const before = process.env.NEXT_PUBLIC_INDEXABLE;
  beforeAll(() => { process.env.NEXT_PUBLIC_INDEXABLE = "1"; });
  afterAll(() => { process.env.NEXT_PUBLIC_INDEXABLE = before; });

  const group = (ua: string) => {
    const r = robots().rules;
    const g = (Array.isArray(r) ? r : [r]).find((x) => (Array.isArray(x.userAgent) ? x.userAgent.includes(ua) : x.userAgent === ua))!;
    const list = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
    return { allow: list(g.allow), disallow: list(g.disallow) };
  };

  it("keeps all published URLs open and lets crawlers see retired pages return 410", () => {
    const urls = [...sitemap().map((e) => new URL(e.url).pathname), ...costcoPaths()];
    expect(urls.length).toBeGreaterThan(16000);
    expect(urls.filter((url) => retiredPath(url) || !allowed(group("*"), url))).toEqual([]);
    for (const path of ["/ca/apple-stores", "/in-stock/iphone-duo", "/live-map?model=duo", "/blog"]) {
      expect(allowed(group("*"), path)).toBe(true);
    }
  });

  it("exposes all public Pokémon pages and feeds under the same policy for every crawler", () => {
    const rules = group("*");
    const urls = ["/sitemap-pokemon.xml", "/llms.txt", "/llms-full.txt", ...pokemonPaths];
    expect(urls.filter((u) => !allowed(rules, u))).toEqual([]);
    for (const ua of NAMED_AGENTS) expect(group(ua), ua).toEqual(rules);
    for (const u of ["/account/pokemon", "/api/pokemon"]) expect(allowed(rules, u), u).toBe(false);
  });

  it("does not invite crawlers into account and notification controls", () => {
    const closed = ["/phone-alerts", "/admin", "/account", "/api/search-index", "/checkout/success", "/pokemon/sso-callback"];
    for (const ua of ["*", ...NAMED_AGENTS]) {
      expect(closed.filter((u) => allowed(group(ua), u)), ua).toEqual([]);
    }
    expect(NAMED_AGENTS).toEqual(expect.arrayContaining(["Googlebot", "Google-InspectionTool", "Bingbot", "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "PerplexityBot"]));
  });
});
