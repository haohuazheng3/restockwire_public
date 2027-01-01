import { goldBase } from "@/lib/gold/catalog";
import { searchHold } from "@/lib/gold/hold";
import { allPages } from "@/lib/gold/pages";
export const dynamic = "force-static";
export function GET() {
  const urls =
    process.env.NEXT_PUBLIC_INDEXABLE === "1" && !searchHold
      ? Array.from(allPages(), (p) => "<url><loc>" + goldBase + p.path + "</loc></url>")
      : [];
  return new Response(
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...urls,
      "</urlset>",
    ].join("\n"),
    {
      headers: {
        "content-type": "application/xml; charset=utf-8",
        "cache-control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
      },
    },
  );
}
