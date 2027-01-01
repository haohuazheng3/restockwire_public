import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { PICKUP_MODEL } from "@/lib/apple/offered";
import { userPlan } from "@/lib/billing";
import { deviceSummary } from "@/lib/devices";
import { cookieLang } from "@/lib/i18n/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIVATE = { "cache-control": "private, no-store" };

// Navigation only. A scheduled cancellation remains active through its paid period.
async function hasActivePokemon(userId: string): Promise<boolean> {
  try {
    const { rows } = await db().execute<{ active: boolean }>(sql`
      select exists (
        select 1 from pokemon_subscriptions
        where user_id = ${userId} and status = 'active' and until_at > now()
      ) as active
    `);
    return rows[0]?.active === true;
  } catch {
    // Keep the iPhone dashboard and sign-in usable if the separate Pokémon table is unavailable.
    return false;
  }
}

/**
 * What a static public page needs to fit its buttons to a signed-in reader: the plan they are on (the
 * pricing page labels it instead of offering to buy it), where their alerts go (the install guide says
 * so instead of starting the setup over), and whether they have ever paid (the sign-in page sends them to
 * their account if so, to the alert setup if not), and whether the plan is already cancelled and until when (the
 * contact and pricing pages offer the way out instead of a letter, 2026-11-22). Signed out → { signedIn: false }.
 */
export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ signedIn: false }, { headers: PRIVATE });
  const w = schema.watches;
  const [{ plan, sub }, devices, [used], [subs], [me], pokemonActive] = await Promise.all([
    userPlan(userId),
    deviceSummary(userId, await cookieLang()),
    db().select({ n: sql<number>`count(*)::int` }).from(w).where(and(eq(w.userId, userId), eq(w.active, true), eq(w.model, PICKUP_MODEL))),
    db().select({ n: sql<number>`count(*)::int` }).from(schema.subscriptions).where(eq(schema.subscriptions.userId, userId)),
    db().select({ locale: schema.users.locale }).from(schema.users).where(eq(schema.users.id, userId)).limit(1),
    hasActivePokemon(userId),
  ]);
  const pokemonOnly = plan.key === "free" && pokemonActive;
  return NextResponse.json({ signedIn: true, pokemonOnly, plan: { key: plan.key, limit: plan.limit, used: used?.n ?? 0, cancelAtPeriodEnd: Boolean(sub?.cancelAtPeriodEnd), endsAt: sub?.currentPeriodEnd?.toISOString() ?? null }, devices, everPaid: (subs?.n ?? 0) > 0, locale: me?.locale ?? "en" }, { headers: PRIVATE });
}
