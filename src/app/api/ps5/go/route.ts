import { byKey } from "@/lib/ps5/catalog";
import { placeByKey } from "@/lib/ps5/places";
export function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const o = byKey.get(p.get("offer") ?? "");
  const store = p.get("store"),
    place = store && o ? placeByKey.get(o.shop + "-" + store) : null;
  const headers = {
    "X-Robots-Tag": "noindex, nofollow",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
  };
  if (!o || (store && !place)) return new Response("Listing not found", { status: 404, headers });
  return new Response(null, {
    status: 302,
    headers: { ...headers, Location: place?.shop === "costco" ? place.url : o.url },
  });
}
