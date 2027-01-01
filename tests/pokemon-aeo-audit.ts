// Reused by the offline renderer and the live smoke check. Next bundles this HTML
// parser, so the audit needs no browser, external parser service or client JS.
import { createRequire } from "node:module";
import { strict as assert } from "node:assert";
import { setupPath, setupState } from "../src/lib/pokemon/setup";

type Tag = {
  text: string;
  rawText: string;
  getAttribute(key: string): string | undefined;
  querySelectorAll(query: string): Tag[];
  remove(): void;
};
const { parse } = createRequire(import.meta.url)("next/dist/compiled/node-html-parser") as {
  parse: (s: string) => Tag;
};
const normalize = (s: string) => s.replace(/\s+/g, " ").trim();

export function sitemapUrls(xml: string, base: string) {
  assert(xml.includes("<urlset ") && xml.includes("</urlset>"), "Missing sitemap");
  const urls = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g), ([, url]) => {
    const path = new URL(url).pathname;
    assert(url === base + path && /^\/pokemon(?:\/[a-z0-9-]+)*$/.test(path), "Noncanonical sitemap URL " + url);
    return path;
  });
  assert(urls.length > 0 && urls.length === new Set(urls).size, "Empty or duplicate sitemap entries");
  return urls;
}

export function pageFacts(html: string, url: string, live = false) {
  const dom = parse(html);
  const [main] = live ? dom.querySelectorAll("main") : [dom];
  assert(main, "Missing main content at " + url);
  const [h1, extra] = main.querySelectorAll("h1");
  assert(h1?.text.trim() && !extra, "Expected one H1 at " + url);
  const types = new Set<string>();
  let breadcrumb = false;
  const faq: string[] = [];
  for (const block of dom.querySelectorAll('script[type="application/ld+json"]')) {
    const data = JSON.parse(block.rawText);
    for (const d of data["@graph"] ?? [data]) {
      assert(d["@type"], "Untyped structured data at " + url);
      types.add(d["@type"]);
      if (d["@type"] === "BreadcrumbList") {
        const list = d.itemListElement;
        assert(
          list.at(-1)?.item === url && list.every((v: { position: number }, i: number) => v.position === i + 1),
          "Invalid breadcrumb at " + url,
        );
        breadcrumb = true;
      }
      if (d["@type"] === "FAQPage") {
        for (const q of d.mainEntity) faq.push(q.name, q.acceptedAnswer.text);
      }
    }
  }
  const root = new URL(url).pathname === "/";
  if (root) {
    assert(types.has("WebPage") && types.has("Service"), "Missing tracker or service at " + url);
    assert(main.querySelectorAll("[data-pokemon-verdict]").length > 0, "Missing tracker summary at " + url);
  } else {
    assert(breadcrumb, "Missing breadcrumb at " + url);
  }
  for (const tag of main.querySelectorAll("script,style,svg,template,noscript")) tag.remove();
  const body = normalize(main.text);
  assert(
    body.length > 100 && !/\b(?:TODO|FIXME|lorem ipsum|TBD|application error|retry_after|operator_mail)\b/i.test(body),
    "Check visible content at " + url,
  );
  for (const fact of faq) assert(fact && body.includes(normalize(fact)), "FAQ differs from HTML at " + url);
  const origin = new URL(url).origin;
  const links = main.querySelectorAll("a[href]").flatMap((a) => {
    const target = new URL(a.getAttribute("href")!, url);
    if (target.origin !== origin || !/^\/pokemon(?:\/|$)/.test(target.pathname)) return [];
    if (target.pathname === setupPath) {
      const q = Object.fromEntries(target.searchParams);
      const state = setupState(q);
      assert(!q.add || state.ids.includes(q.add), "Lost setup product at " + url);
      assert(!q.picks || state.ids.join(",") === q.picks, "Lost setup list at " + url);
      assert(!q.focus || state.focus === q.focus, "Lost retailer or series at " + url);
      assert(!q.plan || String(state.usd) === q.plan, "Invalid plan at " + url);
      assert(!q.msrp || state.caps[q.add], "Missing MSRP at " + url);
    }
    return [target.pathname + target.hash];
  });
  const ids = new Set(main.querySelectorAll("[id]").map((tag) => tag.getAttribute("id")));
  if (live) {
    const canonical = dom.querySelectorAll('link[rel="canonical"]');
    const href = canonical[0]?.getAttribute("href");
    // Production metadata may omit the final slash on the bare origin.
    assert(canonical.length === 1 && (href === url || (root && href === origin && url === origin + "/")), "Incorrect canonical at " + url);
    for (const tag of dom.querySelectorAll('meta[name="robots"],meta[name="googlebot"],meta[name="bingbot"]'))
      assert(
        !/\b(?:noindex|nofollow|none|nosnippet)\b/i.test(tag.getAttribute("content") ?? ""),
        "Indexing restricted at " + url,
      );
  }
  return {
    body,
    links,
    ids,
    heading: normalize(h1.text),
    types: [...types].sort(),
    title: dom.querySelectorAll("title")[0]?.text,
    description: dom.querySelectorAll('meta[name="description"]')[0]?.getAttribute("content"),
  };
}
