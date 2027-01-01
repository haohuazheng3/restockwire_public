import { publicSnapshot } from "@/lib/pokemon/publicSnapshot";
import { publicHeaders } from "@/lib/pokemon/publicCycle";

export const dynamic = "force-dynamic";

// One anonymous revision feed for the whole US catalog. Only warehouse pages
// request the location clocks. Keep every clock and revision behind the same embargo.
export async function GET(req: Request) {
  const data = await publicSnapshot();
  // Without a released snapshot the server render can only show unknowns.
  if (!data) return new Response(null, { status: 204, headers: publicHeaders(0) });
  const { at, until, listings, stores } = data.revisions;
  const local = new URL(req.url).searchParams.get("stores") === "1";
  return Response.json({ at, until, listings, stores: local ? stores : {} }, { headers: publicHeaders(until) });
}
