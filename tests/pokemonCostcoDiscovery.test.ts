import { afterEach, expect, it, vi } from "vitest";
import { createCostcoDiscovery } from "../poller/pokemonCostcoDiscovery";

const root = "https://www.costco.com/";
const index = root + "sitemap_lw_index.xml";
const first = root + "sitemap_lw_p_mod_001.xml";
const second = root + "sitemap_lw_p_mod_002.xml";
const known = root + "p/-/pokmon-tcg-30th-celebration-elite-trainer-box-and-booster-bundle-2-pack/4201053980";
const catalog = [{ store: "costco", sku: "2007497", url: root + "p/-/4201053980" }] as const;
const modified = "Thu, 17 Dec 2026 23:09:28 GMT";
const candidate = root + "p/-/pokemon-5-mini-tins--5-promo-cards---ascended-heroes-2-pack/4201046749";
const xml = (tag: string, entries: string[]) => {
  const row = tag === "urlset" ? "url" : "sitemap";
  return '<?xml version="1.0"?>\n<' + tag + ' xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
    + entries.map((s) => "<" + row + "><loc>" + s + "</loc></" + row + ">").join("") + "</" + tag + ">";
};
const maps = (...urls: string[]) => new Response(xml("sitemapindex", urls), { headers: { etag: '"index"' } });
const items = (...urls: string[]) => new Response(xml("urlset", urls), { headers: { "last-modified": modified, etag: '"rotating"' } });
const unchanged = () => new Response(null, { status: 304 });

function setup() {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const ctl = new AbortController();
  return { request, info, warn, ctl, run: createCostcoDiscovery(catalog, ctl.signal) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("checks only official product shards, deduplicating candidates and excluding tracked, foreign, warehouse and non-card items", async () => {
  const { request, info, warn, run } = setup();
  request
    .mockResolvedValueOnce(maps(first, root + "sitemap_lw_p_001.xml", second, "https://example.org/map.xml", root + "sitemap_lw_i_001.xml"))
    .mockResolvedValueOnce(items(candidate, candidate, root + "p/-/pokemon-pikachu-lego-tcg/4200001234",
      root + "p/-/pokemon-trading-cards-warehouse-only/4200001235", root + "p/-/pokemon-pikachu-puzzle/4200001236",
      root + "p/-/baseball-trading-cards/4200001237", candidate.replace(".com/", ".ca/")))
    .mockResolvedValueOnce(items(known, candidate, known.replace("4201053980", "2007497")));
  await run();
  expect(request.mock.calls.map(([url]) => url)).toEqual([index, first, second]);
  expect(info).toHaveBeenCalledWith("pokemon costco-discovery", "baseline", "matched", 1, "candidates", 1, "4201046749");
  expect(warn).not.toHaveBeenCalled();
});

it("checks shard freshness even on an unchanged index and only reports new IDs once", async () => {
  const { request, info, run } = setup();
  request.mockResolvedValueOnce(maps(first)).mockResolvedValueOnce(items(known))
    .mockResolvedValueOnce(unchanged()).mockResolvedValueOnce(items(known, candidate))
    .mockResolvedValueOnce(unchanged()).mockResolvedValueOnce(unchanged())
    .mockResolvedValueOnce(unchanged()).mockResolvedValueOnce(items(known))
    .mockResolvedValueOnce(unchanged()).mockResolvedValueOnce(items(known, candidate));
  for (let i = 0; i < 5; i++) await run();
  expect(request.mock.calls[2][1]?.headers).toMatchObject({ "if-none-match": '"index"' });
  expect(request.mock.calls[3][1]?.headers).toMatchObject({ "if-modified-since": modified });
  expect(request.mock.calls[3][1]?.headers).not.toHaveProperty("if-none-match");
  expect(request.mock.calls[3][1]?.redirect).toBe("error");
  expect(info).toHaveBeenCalledTimes(2);
  expect(info).toHaveBeenLastCalledWith("pokemon costco-discovery", "review", "matched", 1, "candidates", 1,
    "4201046749/pokemon-5-mini-tins-5-promo-cards-ascended-heroes-2-pack");
});

it("bounds decompressed data and the number of requests per scan", async () => {
  vi.useFakeTimers();
  const { request, info, warn, run } = setup();
  request.mockResolvedValueOnce(new Response(xml("sitemapindex", [first]) + " ".repeat(256 * 1024)))
    .mockResolvedValueOnce(maps(...[1, 2, 3, 4, 5].map((n) => first.replace("001", "00" + n))));
  await run();
  vi.advanceTimersByTime(300_000);
  await run();
  expect(request.mock.calls.map(([url]) => url)).toEqual([index, index]);
  expect(info).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledOnce();
});

it("can read a legacy shard split across buffers without retaining the entire sitemap", async () => {
  const { request, info, run } = setup();
  const text = xml("urlset", [
    root + "pok%c3%a9mon-tcg-elite-trainer-box.product.4201053980.html",
    root + "pok%c3%a9mon-tcg-new-bundle.product.4201070000.html",
  ]);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < text.length; i += 17) controller.enqueue(new TextEncoder().encode(text.slice(i, i + 17)));
      controller.close();
    },
  });
  request.mockResolvedValueOnce(maps(root + "sitemap_lw_p_001.xml")).mockResolvedValueOnce(new Response(body));
  await run();
  expect(info).toHaveBeenCalledWith("pokemon costco-discovery", "baseline", "matched", 1, "candidates", 1, "4201070000");
});

it("rejects a partial snapshot without losing the last good IDs or validators", async () => {
  vi.useFakeTimers();
  const { request, info, warn, run } = setup();
  request.mockResolvedValueOnce(maps(first)).mockResolvedValueOnce(items(known))
    .mockResolvedValueOnce(maps(first, second)).mockResolvedValueOnce(items(candidate))
    .mockResolvedValueOnce(new Response("<html>challenge</html>"))
    .mockResolvedValueOnce(unchanged()).mockResolvedValueOnce(unchanged());
  await run();
  await run();
  expect(warn).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(300_000);
  await run();
  expect(request).toHaveBeenCalledTimes(7);
  expect(info).toHaveBeenLastCalledWith("pokemon costco-discovery", "summary", "matched", 1, "candidates", 0, "");
});

it("requires an existing catalog reference across the collected shards", async () => {
  const { request, warn, info, run } = setup();
  request.mockResolvedValueOnce(maps(first)).mockResolvedValueOnce(items(candidate));
  await run();
  expect(warn).toHaveBeenCalledWith("pokemon costco-discovery paused", "no-catalog-match");
  expect(info).not.toHaveBeenCalled();
});

it("backs off on rate limits, respects longer Retry-After, suppresses repeated failures and stops on shutdown", async () => {
  vi.useFakeTimers();
  const { request, warn, ctl, run } = setup();
  request.mockResolvedValueOnce(new Response(null, { status: 429, headers: { "retry-after": "7200" } }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  await run();
  vi.advanceTimersByTime(3_600_000);
  await run();
  expect(request).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(3_600_000);
  await run();
  expect(warn).toHaveBeenCalledOnce();
  ctl.abort();
  vi.advanceTimersByTime(3_600_000);
  await run();
  expect(request).toHaveBeenCalledTimes(2);
});
