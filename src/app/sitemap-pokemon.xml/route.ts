import { base } from "@/lib/pokemon/catalog";
import { paths } from "@/lib/pokemon/pages";

export const dynamic = "force-static";

// Only canonical public pages belong here. A stock check is not a page revision, so omit lastmod.
export function GET(): Response {
  const urls = process.env.NEXT_PUBLIC_INDEXABLE === "1" ? paths : [];
  const body = urls.map((path) => {
    const loc = new URL(path, base).href.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return `  <url><loc>${loc}</loc></url>`;
  }).join("\n");
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>
`, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
