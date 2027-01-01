#!/usr/bin/env node
/**
 * IndexNow (Bing, Yandex, Seznam, Naver...): push every sitemap URL, or the URLs given as arguments.
 * The key is public by design: it is served at https://restockwire.com/4bd1955b2d5e299065d307a1a903f28b.txt.
 *   node scripts/indexnow.mjs                 # every URL in the live sitemap
 *   node scripts/indexnow.mjs /pokemon/us   # just these paths
 */
const HOST = "restockwire.com";
const KEY = "4bd1955b2d5e299065d307a1a903f28b";
const base = `https://${HOST}`;
let urls = process.argv.slice(2).map((p) => (p.startsWith("http") ? p : base + p));
if (urls.length === 0) {
  const xml = (await Promise.all(["sitemap.xml", "sitemap-costco.xml", "sitemap-ps5.xml", "sitemap-gpu.xml", "sitemap-gold.xml"].map(async (name) => {
    const response = await fetch(base + "/" + name);
    if (!response.ok) throw new Error(name + " unavailable");
    return response.text();
  }))).join("\n");
  urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
}
urls = [...new Set(urls)];
for (let i = 0; i < urls.length; i += 10000) {
  const urlList = urls.slice(i, i + 10000);
  const r = await fetch("https://api.indexnow.org/indexnow", { method: "POST", headers: { "content-type": "application/json; charset=utf-8" }, body: JSON.stringify({ host: HOST, key: KEY, keyLocation: `${base}/${KEY}.txt`, urlList }) });
  console.log(`IndexNow ${urlList.length} URLs → ${r.status} ${r.statusText}`, (await r.text()).slice(0, 200));
  if (!r.ok) { process.exitCode = 1; break; }
}
