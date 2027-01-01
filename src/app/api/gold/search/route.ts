import { searchCatalog } from "@/lib/gold/search";
export async function POST(req: Request) {
  const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
  if (
    req.headers.get("origin") !== new URL(req.url).origin ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json" ||
    Number(req.headers.get("content-length")) > 300
  )
    return new Response(null, { status: 403, headers });
  const data = await req.json().catch(() => null);
  return Response.json(await searchCatalog(typeof data?.query === "string" ? data.query : ""), { headers });
}
