import { clientIp, rateLimit } from "@/lib/rate-limit";
import { areaValid, localStores } from "@/lib/ps5/nearby";
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
const error = (error: string, status = 400) => Response.json({ error }, { headers, status });
export async function POST(req: Request) {
  if (
    req.headers.get("origin") !== new URL(req.url).origin ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return error("Invalid request.", 403);
  if (Number(req.headers.get("content-length")) > 256) return error("Invalid request.", 413);
  const body = await req.json().catch(() => null);
  if (!areaValid(body?.zip, body?.miles)) return error("Choose a 5-digit US ZIP and a radius.");
  try {
    if (!(await rateLimit("ps5-near:" + clientIp(req), 45, 60000))) return error("Please try again in a minute.", 429);
    const local = await localStores(body.zip, body.miles);
    return local ? Response.json({ stores: local }, { headers }) : error("ZIP not found. Try a nearby ZIP.");
  } catch {
    return error("Couldn’t check nearby stores. Try again.", 503);
  }
}
