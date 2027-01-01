import { NextResponse } from "next/server";
import { ensureUser } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { enabledSubscriptionsForUser, sendPushToRows, pushConfigured } from "@/lib/push/server";
import { deviceLabel, testPayload } from "@/lib/push/payload";
import { endpointHash } from "@/lib/push/policy";
import { userById } from "@/lib/auth";
import { langOfUser } from "@/lib/i18n/notify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The Pokémon dashboard tests this installation only. The original account / install
 * test explicitly checks every connected device.
 */
export async function POST(req: Request) {
  const u = await ensureUser();
  if (!u) return NextResponse.json({ error: "sign in first" }, { status: 401 });
  if (!pushConfigured()) return NextResponse.json({ error: "push is not configured on the server" }, { status: 503 });
  if (!(await rateLimit(`push-test:${u.id}`, 10, 60 * 60 * 1000))) return NextResponse.json({ error: "too many tests — try again in an hour" }, { status: 429 });
  const body = (await req.json().catch(() => null)) as { delaySec?: unknown; testFor?: unknown; device?: unknown } | null;
  if (!body || typeof body !== "object" || Array.isArray(body) || (body.device !== undefined && !body.testFor)) {
    return NextResponse.json({ error: "Invalid test." }, { status: 400 });
  }
  const pokemon = body?.testFor === "pokemon";
  const ps5 = body?.testFor === "ps5";
  const gpu = body?.testFor === "gpu";
  const gold = body?.testFor === "gold";
  const scoped = pokemon || ps5 || gpu || gold;
  if (body?.testFor !== undefined && !scoped) return NextResponse.json({ error: "Unknown test." }, { status: 400 });
  if (scoped && (typeof body.device !== "string" || body.device.length !== 12)) {
    return NextResponse.json({ error: "Refresh and test this device again." }, { status: 400 });
  }
  // iPhone shows no banner while the Home Screen app is open in front, so the test there waits a few seconds
  // (testDelaySec) for the person to go to the Home Screen or lock the phone. The wait is on the server: an app in
  // the background gets no timers, but a request already sent keeps going (FlowGlance 11-07: 28 people pressed the
  // test 3+ times inside the iPhone app, seeing nothing).
  const delaySec = testDelaySec(body?.delaySec);
  if (delaySec) await new Promise((r) => setTimeout(r, delaySec * 1000));
  const enabled = await enabledSubscriptionsForUser(u.id);
  // Match only active rows owned by this account. Never broadcast on a stale or ambiguous match.
  const rows = scoped ? enabled.filter((r) => endpointHash(r.endpoint) === body.device) : enabled;
  if (scoped && rows.length !== 1) {
    return NextResponse.json({ error: "Reconnect Phone Push on this device." }, { status: 409 });
  }
  if (!rows.length) return NextResponse.json({ error: "no device has notifications on" }, { status: 400 });
  if (scoped && !(await rateLimit(`pk-push-test:${u.id}:${rows[0].id}`, 1, 5000))) {
    return NextResponse.json({ error: "Wait a few seconds before testing again." }, { status: 429 });
  }
  const now = new Date();
  const lang = langOfUser((await userById(u.id))?.locale);
  const results = await Promise.all(
    rows.map(async (row) => {
      const device = deviceLabel(row, lang);
      // The graphics card test is written here: the shared payload file also ships to the poller hosts.
      const base = testPayload({ device, now, lang, pokemon, ps5 });
      const note = gpu
        ? { ...base, title: "RestockWire · Graphics card test", url: "/account/gpu#notifications", tag: "gpu-test" }
        : gold
          ? { ...base, title: "RestockWire · Costco gold test", url: "/account/gold#notifications", tag: "gold-test" }
          : base;
      const r = await sendPushToRows([row], note, { ttlSec: 60, source: "web" });
      return { device, ok: r.sent === 1, disabled: r.disabled === 1, error: r.errors[0] ?? null };
    }),
  );
  const sent = results.filter((r) => r.ok).length;
  return NextResponse.json({
    sent,
    failed: results.length - sent,
    disabled: results.filter((r) => r.disabled).length,
    sentAt: now.toISOString(),
    devices: results,
    errors: results.filter((r) => r.error).map((r) => r.error).slice(0, 3),
  });
}

/** 0–8 whole seconds; anything else is no wait. */
function testDelaySec(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(8, Math.max(0, n)) : 0;
}
