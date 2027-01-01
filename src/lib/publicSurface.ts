// These routes were public before the pickup service became member-only.
// Keep this list independent of the old catalog so a retired URL never starts
// Clerk, renders a page, queries inventory or triggers a second request.
const retiredRoots = new Set([
  "in-stock", "apple-stores", "live-map", "blog", "stock-check-timing", "timing-evidence",
  "stock-signal-guides", "how-restock-alerts-work", "apple-pickup-status", "restock-log",
  "restock-reports", "fastest-selling-apple-stores", "compare-apple-stores",
  "restock-alerts-on-apple-watch", "restock-alerts-in-focus-mode", "restock-alerts-on-android",
  "apple-store-pickup-explained", "does-apple-restock-iphones-on-weekends",
  "sitemap-wide", "sitemap-wide.xml",
]);
const retiredApis = new Set(["live", "stock", "map", "page-cache", "alert-catalog"]);
const countryRoot = /^[a-z]{2}(?:-[a-z]{2})?$/i;

export function retiredPath(pathname: string): boolean {
  let path: string;
  try { path = decodeURIComponent(pathname).toLowerCase().replace(/\/+$/, ""); }
  catch { return false; }
  const [, root, child] = path.split("/");
  if (root === "api") return retiredApis.has(child);
  if (root === "pokemon") return path === "/pokemon/help/iphone-duo";
  return retiredRoots.has(root) || /(?:^|-)iphone(?:s|-|$)/.test(root) || countryRoot.test(root);
}

// An installed app or an old sign-in email can still name a localized home.
export function oldLoginHome(path: string, query: URLSearchParams) {
  return query.get("signin") === "1" && countryRoot.test(path.slice(1));
}

export function gone(api: boolean, head = false): Response {
  const body = api ? '{"error":"gone"}' :
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page retired · RestockWire</title><main style="font:1rem system-ui;margin:12vh auto;max-width:32rem;padding:1.5rem"><h1>This page has retired.</h1><p>Existing members can still manage their alerts.</p><a href="/account">My alerts</a> &nbsp; <a href="/">RestockWire</a></main></html>';
  return new Response(head ? null : body, { status: 410, headers: {
    "Content-Type": (api ? "application/json" : "text/html") + "; charset=utf-8",
    "X-Robots-Tag": "noindex",
    "Cache-Control": "public, max-age=0, s-maxage=3600",
  } });
}
