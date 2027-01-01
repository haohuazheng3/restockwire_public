import { base } from "@/lib/pokemon/catalog";
import { costcoPaths } from "@/lib/pokemon/costcoDirectory";

export const dynamic = "force-static";

// Separate from the main catalog and client search. URLs are fixed slugs, never
// stock values, checkout parameters, or synthetic last-modified times.
export function GET() {
  const urls =
    process.env.NEXT_PUBLIC_INDEXABLE === "1"
      ? Array.from(costcoPaths(), (p) => "<url><loc>" + new URL(p, base).href + "</loc></url>")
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
