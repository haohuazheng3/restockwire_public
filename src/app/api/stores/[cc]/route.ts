import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { userPlan } from "@/lib/billing";
import { isCountryCode } from "@/lib/apple/countries";
import { pickerStores } from "@/components/alerts/catalog";

/** Country switcher in the private pickup dashboard. No stock data. */
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

export async function GET(_req: Request, { params }: { params: Promise<{ cc: string }> }) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in first" }, { status: 401, headers });
  if ((await userPlan(userId)).plan.key === "free") return NextResponse.json({ error: "Active pickup plan required" }, { status: 403, headers });
  const { cc } = await params;
  if (!isCountryCode(cc)) return NextResponse.json({ error: "unknown country" }, { status: 404, headers });
  return NextResponse.json({ country: cc, stores: pickerStores(cc) }, { headers });
}
