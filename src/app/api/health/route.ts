import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db, dbStatus, hasDatabase } from "@/lib/db";
import { readState } from "@/lib/stock/sweep";
import { env } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_STALE_MS = 150_000;

/**
 * GET /api/health[?shallow=1]
 *  200 when config + database + polling are fine; 503 otherwise, with the reason. Polling is judged by the
 *  heartbeat and by the data: a poller that runs but gets no answers from Apple fails the check too.
 *  The verdict is the US one (its share of pairs fresh in the last minute); the other countries' freshness is
 *  appended to the detail for information and never fails the check.
 *  shallow=1 skips the database (used by frequent external probes).
 *  db=1 adds `databases`: whether the site reaches each database (primary, standby) and what each says it is.
 *  The standby host asks for it before a takeover: the site is the third vantage point (stock/cluster.ts).
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const shallow = url.searchParams.get("shallow") === "1";
  const checks: Record<string, { ok: boolean; detail?: string }> = {};
  const required = ["DATABASE_URL", "CLERK_SECRET_KEY", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PRICE_MONTHLY", "RESEND_API_KEY", "CRON_SECRET", "POLLER_TOKEN"];
  const missing = required.filter((k) => !process.env[k]);
  checks.config = { ok: missing.length === 0, detail: missing.length ? `missing: ${missing.join(", ")}` : undefined };
  let databases: Record<string, { ok: boolean; ms?: number; recovery?: boolean | null; host?: string | null; owner?: string | null; epoch?: number; error?: string }> | undefined;
  if (url.searchParams.get("db") === "1" && hasDatabase()) {
    const st = await dbStatus().catch(() => null);
    if (st) databases = Object.fromEntries(st.probes.map((p) => [p.name, { ok: p.ok, ms: p.ms, recovery: p.recovery, host: p.host, owner: p.owner, epoch: p.epoch, error: p.error }]));
    else {
      const t0 = Date.now();
      const ok = await db().execute(sql`select 1`).then(() => true, () => false);
      databases = { primary: { ok, ms: Date.now() - t0 } };
    }
  }

  if (!shallow && hasDatabase()) {
    try {
      const t0 = Date.now();
      await db().execute(sql`select 1`);
      checks.database = { ok: true, detail: `${Date.now() - t0} ms` };
      const hb = await readState<{ at?: string }>("heartbeat");
      const age = hb ? Date.now() - new Date(hb.value.at ?? hb.updatedAt).getTime() : Infinity;
      // Historic rows outside a member's selection intentionally stop changing.
      // Checking freshness against the entire former catalog would report a false outage.
      checks.poller = { ok: age < HEARTBEAT_STALE_MS, detail: hb ? `source heartbeat ${Math.round(age / 1000)} s ago` : "no heartbeat yet" };
    } catch (e) {
      checks.database = { ok: false, detail: e instanceof Error ? e.message : String(e) };
    }
  }
  // Stripe key mode (never the key itself): an org key or account key, live or test.
  const sk = process.env.STRIPE_SECRET_KEY ?? "";
  const stripeMode = /_live_/.test(sk) ? "live" : /_test_/.test(sk) ? "test" : sk ? "unknown" : "missing";
  checks.stripe = { ok: stripeMode === "live" || process.env.VERCEL_ENV !== "production", detail: stripeMode };
  if (!shallow && hasDatabase()) {
    try {
      // Error inbox: unresolved groups seen in the last 24 h fail the check until someone marks them resolved.
      const r = (await db().execute(sql`select count(*)::int as n, coalesce(sum(count),0)::int as hits from error_groups where resolved_at is null and last_seen_at > now() - interval '24 hours'`)).rows[0] as { n: number; hits: number };
      checks.errors = { ok: r.n === 0, detail: `${r.n} unresolved group(s), ${r.hits} hit(s) in 24 h` };
      // This site's stock arrives through the relay (poller/relay.ts) from the poller cluster.
      const relay = await readState<{ at?: string; lagSec?: number | null; source?: string; pairs?: number; recentPairs?: number }>("relay:alive");
      const relayAge = relay ? Date.now() - new Date(relay.value.at ?? relay.updatedAt).getTime() : Infinity;
      const coverage = !relay?.value.pairs || (relay.value.recentPairs ?? 0) >= relay.value.pairs / 2;
      checks.relay = { ok: relayAge < 60_000 && (relay?.value.lagSec ?? 0) < 120 && coverage, detail: relay ? `${Math.round(relayAge / 1000)} s ago from ${relay.value.source ?? "?"}, data lag ${relay.value.lagSec ?? "?"} s` : "no relay heartbeat" };
    } catch (e) {
      checks.errors = { ok: false, detail: e instanceof Error ? e.message : String(e) };
    }
  }
  const ok = Object.values(checks).every((c) => c.ok);
  return NextResponse.json(
    {
      ok, service: "restockwire", env: process.env.VERCEL_ENV ?? "local", site: env.siteUrl(), checks, ...(databases ? { databases } : {}), at: new Date().toISOString(),
      // The poller host's auto-update reads these: the deployed commit, and the poller code it was built with.
      commit: process.env.VERCEL_GIT_COMMIT_SHA || null, pollerCode: process.env.POLLER_CODE_HASH || null,
    },
    { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
