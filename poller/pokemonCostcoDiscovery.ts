import type { Listing } from "../src/lib/pokemon/catalog";
import { retryAt } from "./pokemonHealth";

// Costco publishes this index in robots.txt. It may lag launches by days.
// A sitemap entry is a lead for manual review, never a listing or stock signal.
const index = "https://www.costco.com/sitemap_lw_index.xml";
const productMap = /^https:\/\/www\.costco\.com\/sitemap_lw_p(_mod)?_(\d{3})\.xml$/;
const hour = 3_600_000;
type Snapshot = { validator: Record<string, string>; entries: Map<string, string> };

function product(loc: string, entries: Map<string, string>) {
  // The newer website drops the accented é from many slugs. The legacy
  // .product.ID.html sitemap URL-encodes it instead.
  const match = /^https:\/\/www\.costco\.com\/p\/-\/([^/?#]+)\/(\d{7,11})$/.exec(loc)
    ?? /^https:\/\/www\.costco\.com\/([^/?#]+)\.product\.(\d{7,11})\.html$/.exec(loc);
  if (!match || !/pok/i.test(match[1])) return;
  let name: string;
  try {
    name = decodeURIComponent(match[1]).toLowerCase().replaceAll("é", "e").replace(/[^a-z0-9]+/g, " ");
  } catch {
    return;
  }
  if (!/\bpoke?mon\b/.test(name)) return;
  if (/\b(warehouse|in store|store only|pickup|same day|lego|switch|game console|plush|puzzle|vinyl|dog toys?|pinball)\b/.test(name)) return;
  if (!/\b(tcg|trading cards?|elite trainer|etb|upc|booster|promo cards?|tins?|ex box(?:es)?|premium collection|figure collection)\b/.test(name)) return;
  entries.set(match[2], name.trim().replaceAll(" ", "-").slice(0, 120));
}

// Read one bounded chunk at a time. Do not retain XML or non-TCG inventory
// on the small stock worker, even for a multi-megabyte decompressed sitemap.
async function readMap(body: ReadableStream<Uint8Array>, isIndex: boolean) {
  const entries = new Map<string, string>();
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const limit = isIndex ? 256 * 1024 : 12 * 1024 * 1024;
  let bytes = 0, head = "", tail = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > limit) throw new Error("oversize");
      const part = decoder.decode(value, { stream: true });
      if (head.length < 1024) head += part.slice(0, 1024 - head.length);
      const text = tail + part;
      // Overlap split tags, including a URL spanning two network buffers.
      // Map keys also collapse duplicate entries in the overlap.
      for (const [, raw] of text.matchAll(/<loc>([^<]{1,2048})<\/loc>/g)) {
        const loc = raw.trim();
        if (isIndex) {
          const shard = productMap.exec(loc);
          if (shard && (shard[1] || !entries.has(shard[2]))) entries.set(shard[2], loc);
        } else product(loc, entries);
        if (entries.size > (isIndex ? 4 : 128)) throw new Error("too many entries");
      }
      tail = text.slice(-2100);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const root = isIndex ? "sitemapindex" : "urlset";
  if (!new RegExp("^\\s*(?:<\\?xml[^>]*>\\s*)?<" + root + "\\b").test(head) || !tail.trimEnd().endsWith("</" + root + ">"))
    throw new Error("invalid sitemap");
  return entries;
}

export function createCostcoDiscovery(catalog: readonly Pick<Listing, "store" | "url" | "sku">[], shutdown: AbortSignal) {
  const known = new Map<string, string>();
  for (const l of catalog) {
    if (l.store !== "costco") continue;
    known.set(l.sku, l.sku);
    known.set(new URL(l.url).pathname.split("/").pop()!, l.sku);
  }
  let cache = new Map<string, Snapshot>();
  const seen = new Set<string>();
  let blockedUntil = 0, failures = 0, lastReport = -Infinity;

  return async () => {
    if (!known.size || shutdown.aborted || Date.now() < blockedUntil) return;
    const signal = AbortSignal.any([shutdown, AbortSignal.timeout(15_000)]);
    const next = new Map<string, Snapshot>();
    let reason = "network";
    async function load(url: string) {
      const old = cache.get(url);
      reason = "network";
      const response = await fetch(url, {
        headers: { "user-agent": "RestockWire/1.0 (+https://restockwire.com)", ...old?.validator },
        redirect: "error",
        signal,
      });
      if (response.status === 304 && old) {
        next.set(url, old);
        return old.entries;
      }
      if (response.status !== 200 || !response.body) {
        reason = "http-" + response.status;
        const now = Date.now();
        blockedUntil = retryAt(response.status, response.headers.get("retry-after"), failures + 1, now);
        if ([401, 403, 429].includes(response.status)) blockedUntil = Math.max(blockedUntil, now + hour);
        await response.body?.cancel();
        throw new Error(reason);
      }
      reason = "invalid-sitemap";
      const entries = await readMap(response.body, url === index);
      // Costco rotates ETags across servers even when Last-Modified is identical.
      const modified = response.headers.get("last-modified");
      const tag = response.headers.get("etag");
      const validator: Record<string, string> = {};
      if (modified && Number.isFinite(Date.parse(modified))) validator["if-modified-since"] = modified;
      else if (tag) validator["if-none-match"] = tag;
      next.set(url, { entries, validator });
      return entries;
    }

    try {
      const shards = await load(index);
      const matched = new Set<string>();
      const candidates = new Map<string, string>();
      // A 304 on the index says nothing about the contents of individual shards.
      for (const url of shards.values()) {
        for (const [id, name] of await load(url)) {
          const sku = known.get(id);
          if (sku) matched.add(sku);
          else candidates.set(id, name);
        }
      }
      reason = "no-catalog-match";
      if (!matched.size) throw new Error(reason);
      const initial = !cache.size;
      const added = [...candidates].filter(([id]) => !seen.has(id));
      if (initial || failures || added.length || Date.now() - lastReport >= 24 * hour) {
        const action = initial ? "baseline" : added.length ? "review" : "summary";
        const ids = added.map(([id, name]) => initial || added.length > 20 ? id : id + "/" + name);
        console.info("pokemon costco-discovery", action, "matched", matched.size, "candidates", candidates.size, ids.join(","));
        lastReport = Date.now();
      }
      cache = next;
      // A lagging CDN edge can return an older list. Do not flag the same
      // product again just because it briefly vanished from the sitemap.
      for (const [id] of added) {
        seen.add(id);
        if (seen.size > 1024) seen.delete(seen.values().next().value!);
      }
      failures = 0;
    } catch {
      if (shutdown.aborted) return;
      if (!failures || Date.now() - lastReport >= 6 * hour) {
        console.warn("pokemon costco-discovery paused", reason);
        lastReport = Date.now();
      }
      blockedUntil = Math.max(blockedUntil, Date.now() + Math.min(6 * hour, 300_000 * 2 ** Math.min(7, failures++)));
    }
  };
}
