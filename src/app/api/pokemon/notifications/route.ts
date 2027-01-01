import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureUser } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { membership, setPokemonEmail, setPokemonEvents } from "@/lib/pokemon/store";
import { sendPokemonTestEmail } from "@/lib/pokemon/email";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("email"), enabled: z.boolean() }).strict(),
  z.object({ action: z.literal("events"), enabled: z.boolean() }).strict(),
  z.object({ action: z.literal("test") }).strict(),
]);
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

export async function POST(req: Request) {
  if (req.headers.get("origin") !== new URL(req.url).origin ||
    req.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
    return error("Invalid request.", 403);
  const user = await ensureUser();
  if (!user) return error("Sign in to manage your alerts.", 401);
  if (!(await rateLimit("pokemon-notifications:" + user.id, 20, 60000))) return error("Please wait a moment.", 429);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return error("Check your notification settings.", 400);
  const input = parsed.data;
  try {
    // Opting out always works, even when access has expired.
    if (input.action === "test" || input.enabled) {
      if (input.action !== "events" && !z.string().email().safeParse(user.email).success) return error("Add an email to your account first.", 400);
      const { limit, emailEnabled } = await membership(user.id);
      if (!limit) return error("An active Pokémon plan is required.", 403);
      if (input.action === "test") {
        if (!emailEnabled) return error("Turn on Pokémon email alerts first.", 409);
        if (!(await rateLimit("pokemon-test:" + user.id, 3, 3600000))) return error("Try another test in an hour.", 429);
        await sendPokemonTestEmail(user.email, crypto.randomUUID());
        return NextResponse.json({ ok: true });
      }
    }
    if (input.action === "events") await setPokemonEvents(user.id, input.enabled);
    // Email is the layer under every alert (owner, 2026-12-29): always on. A request to switch it off, from a page
    // opened before the switch was removed, leaves it on.
    else await setPokemonEmail(user.id, true);
    return NextResponse.json({ ok: true });
  } catch {
    return error("Could not confirm this action. Refresh and try again.", 502);
  }
}
