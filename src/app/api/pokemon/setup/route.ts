import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { ensureUser } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { areaOnly } from "@/lib/pokemon/local";
import { parseSelection } from "@/lib/pokemon/draft";
import { readPokemonDraft, savePokemonDraft } from "@/lib/pokemon/draftStore";
import { listings, plans } from "@/lib/pokemon/catalog";
import { membership } from "@/lib/pokemon/store";
import type { SetupAccess } from "@/lib/pokemon/setup";

// The surrounding stock page can be shared in the CDN. Load only this
// visitor's setup options on demand, without creating or updating an account.
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

export async function GET() {
  try {
    const { userId } = await auth();
    const member = userId ? await membership(userId) : null;
    const draft = member && !member.sub && userId ? await readPokemonDraft(userId) : undefined;
    return NextResponse.json<SetupAccess>({
      // Setup never reads stock. Every listing is sent so a tab opened before this release keeps working.
      verifiedListingKeys: listings.map((l) => l.key),
      account: member ? {
        draft,
        nearby: member.nearby,
        subscribed: !!member.sub,
        limit: member.limit,
        renewalLimit: !member.sub?.canceling ? plans.find((p) => p.usd === member.sub?.next_usd)?.limit : undefined,
        ids: member.ids,
        caps: member.caps,
        excludedRetailers: member.excludedRetailers,
        excludedRoutes: member.excludedRoutes,
      } : null,
    }, { headers });
  } catch {
    // A failed account lookup must never put an existing member into checkout.
    return NextResponse.json({ error: "Could not load alerts." }, { status: 503, headers });
  }
}

// An explicit sign-in or a member's Next click can save a draft, never a
// subscription. An old tab belonging to a paid member is ignored.
export async function POST(req: Request) {
  const reply = (status: number, saved = false) => NextResponse.json({ saved }, { status, headers });
  if (req.headers.get("origin") !== new URL(req.url).origin ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json") return reply(403);
  if (Number(req.headers.get("content-length")) > 8192) return reply(413);
  const input = await req.json().catch(() => null);
  const state = parseSelection(input?.selection);
  if (!state) return reply(400);
  if (state.local) {
    state.nearby = areaOnly(input.nearby);
    if (!state.nearby) return reply(400);
  }
  try {
    const user = await ensureUser();
    if (!user) return reply(401);
    if (!(await rateLimit("pokemon-draft:" + user.id, 30, 60_000))) return reply(429);
    return reply(200, await savePokemonDraft(user.id, state));
  } catch {
    return reply(503);
  }
}
