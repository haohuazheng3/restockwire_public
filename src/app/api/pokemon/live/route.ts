import { publicBoard } from "@/lib/pokemon/publicBoard";
import { publicHeaders } from "@/lib/pokemon/publicCycle";
import { publication } from "@/lib/pokemon/publicRead";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [board, data] = await Promise.all([publicBoard(), publication()]);
    // An absent delayed snapshot yields only unknown rows, never current data.
    return Response.json(board, { headers: publicHeaders(data?.revisions.until ?? 0) });
  } catch {
    return Response.json({ error: "Try again" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
