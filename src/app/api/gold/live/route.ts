import { national } from "@/lib/gold/snapshot";
export const dynamic = "force-dynamic";
export async function GET() {
  const view = await national().catch(() => ({ time: Date.now(), data: [], base: {} }));
  return Response.json(view, {
    headers: {
      "Cache-Control": view.data.length ? "public, max-age=0, s-maxage=30" : "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
