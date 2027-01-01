import { national } from "@/lib/ps5/snapshot";
export const dynamic = "force-dynamic";
export async function GET() {
  const view = await national().catch(() => ({ time: Date.now(), data: [] }));
  return Response.json(view, {
    headers: {
      "Cache-Control": view.data.length ? "public, max-age=0, s-maxage=10" : "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
