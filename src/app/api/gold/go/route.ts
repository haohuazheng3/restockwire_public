import { byKey } from "@/lib/gold/listings";
export function GET(req: Request) {
  const o = byKey.get(new URL(req.url).searchParams.get("offer") ?? "");
  const headers = {
    "X-Robots-Tag": "noindex, nofollow",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
  };
  if (!o) return new Response("Listing not found", { status: 404, headers });
  return new Response(null, { status: 302, headers: { ...headers, Location: o.url } });
}
