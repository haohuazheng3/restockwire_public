import { clientIp, rateLimit } from "@/lib/rate-limit";
import { isArea } from "@/lib/pokemon/local";
import { nearbyStores } from "@/lib/pokemon/nearby";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
const error = (message: string, status: number) => Response.json({ error: message }, { headers, status });

// POST keeps ZIPs out of referral links, browser history and access logs.
export async function POST(req: Request) {
  if (req.headers.get("origin") !== new URL(req.url).origin ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json") return error("Invalid request.", 403);
  if (Number(req.headers.get("content-length")) > 256) return error("Invalid request.", 413);
  const area = await req.json().catch(() => null);
  if (!isArea(area)) return error("Enter a 5-digit US ZIP.", 400);
  try {
    if (!await rateLimit("pk-zip:" + clientIp(req), 50, 60000)) return error("Please wait a minute and try again.", 429);
    const matches = await nearbyStores(area);
    return matches ? Response.json({ stores: matches }, { headers }) : error("ZIP not found. Try a nearby ZIP.", 400);
  } catch {
    return error("Can’t check nearby stores. Try again.", 503);
  }
}
