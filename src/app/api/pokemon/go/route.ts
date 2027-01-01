import { drawingUrl, walmartEventUrl, walmartListing } from "@/lib/pokemon/events";
import { retailerListing } from "@/lib/pokemon/destination";

const headers = {
  "X-Robots-Tag": "noindex, nofollow",
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};

// The service worker and iOS declarative push both open a same-origin URL.
// Never accept a destination URL from the request, even for a known retailer.
export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const listing = retailerListing(params.get("listing") ?? "");
  const queue = params.get("queue");
  if (params.size === 2 && queue && listing && walmartListing(queue)?.key === listing.key)
    return new Response(null, { status: 302, headers: { ...headers, Location: walmartEventUrl("queue", queue) } });
  const drawing = params.size === 2 && params.get("drawing") === "1" && listing?.store === "walmart";
  if (!listing || (!drawing && params.size !== 1)) return new Response(null, { status: 404, headers });
  return new Response(null, { status: 302, headers: { ...headers, Location: drawing ? drawingUrl : listing.url } });
}
