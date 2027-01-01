import { sql } from "drizzle-orm";
import { z } from "zod";
import { ensureUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { goldCheckout, goldConfirm, goldPortal, updateGold } from "@/lib/gold/billing";
import { type Rules, normalizeRules, validRules, matchesPlan } from "@/lib/gold/rules";
import { goldAccount } from "@/lib/gold/catalog";
import { member, entitled } from "@/lib/gold/store";
import { sendGoldMail } from "@/lib/gold/delivery";
import { enabledSubscriptionsForUser } from "@/lib/push/server";
import { randomUUID } from "node:crypto";
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
const reply = (data: unknown, status = 200) => Response.json(data, { headers, status });
const error = (error: string, status = 400) => reply({ error }, status);
const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("checkout"), usd: z.literal(10), rules: z.custom<Rules>(validRules) }),
  z.object({ action: z.literal("save"), rules: z.custom<Rules>(validRules) }),
  z.object({ action: z.literal("notify"), channel: z.enum(["email", "push", "pause"]), enabled: z.boolean() }),
  z.object({ action: z.enum(["confirm", "portal", "cancel", "resume", "email-test", "status"]) }),
]);
export async function POST(req: Request) {
  if (
    req.headers.get("origin") !== new URL(req.url).origin ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return error("Invalid request.", 403);
  if (Number(req.headers.get("content-length")) > 8192) return error("Request too large.", 413);
  const result = input.safeParse(await req.json().catch(() => null));
  if (!result.success) return error("Check the selected groups and price limits.");
  const cmd = result.data;
  try {
    if (!(await rateLimit("gold-access:" + clientIp(req), 120, 60000))) return error("Please wait a minute.", 429);
    const user = await ensureUser();
    if (!user?.email) return error("Sign in to manage alerts.", 401);
    if (!(await rateLimit("gold:" + user.id, 40, 60000))) return error("Please wait a minute.", 429);
    const { sub, settings } = await member(user.id);
    if (cmd.action === "status")
      return reply({ member: !!sub && !["canceled", "incomplete_expired"].includes(sub.status) });
    if (cmd.action === "confirm") return reply({ active: entitled(sub) || (await goldConfirm(user.id)) });
    if (cmd.action === "portal" && sub) return reply({ url: await goldPortal(sub.customer) });
    if (cmd.action === "checkout" || cmd.action === "save") {
      if (cmd.action === "save" && !entitled(sub)) return error("Refresh your membership.", 409);
      const usd = cmd.action === "checkout" ? cmd.usd : sub!.usd;
      const r = normalizeRules(cmd.rules);
      // A plan opens and saves on the selection alone, whatever the poller last read.
      if (!matchesPlan(r, usd)) return error("Check the selected groups and price limits.");
      if (cmd.action === "checkout") {
        const url = await goldCheckout(user, usd, r);
        return reply({ url: url || goldAccount + "?paid=1" });
      }
      const saved = await db().execute(sql`insert into gold_settings(user_id,rules)
      select ${user.id},${JSON.stringify(r)}::jsonb where exists(
      select from gold_subscriptions where user_id=${user.id} and id=${sub!.id} and status='active' and until_at>now() and usd=${usd})
     on conflict(user_id) do update set rules=excluded.rules,updated_at=now() returning user_id`);
      if (!saved.rows.length) return error("Reopen My alerts and check your selections.", 409);
      return reply({ ok: true });
    }
    if (!sub) return error("Subscription not found.", 404);
    if (cmd.action === "notify" || cmd.action === "email-test") {
      if (!settings || !entitled(sub)) return error("Refresh your membership.", 409);
      if (cmd.action === "email-test") {
        if (!(await rateLimit("gold-mail:" + user.id, 2, 60000))) return error("Try again in a minute.", 429);
        await sendGoldMail(
          user.email,
          {
            title: "RestockWire · Costco gold email test",
            body: "Your gold email alerts can reach this inbox.",
            path: goldAccount,
            cta: "My alerts",
          },
          randomUUID(),
        );
      } else if (cmd.action === "notify" && cmd.channel === "email") {
        // Email is the layer under every alert: always on, never switched off. The dashboard has no switch for
        // it; a request only ever leaves it on.
        await db().execute(
          sql`update gold_settings set email_on=true,updated_at=now() where user_id=${user.id} and not email_on`,
        );
      } else if (cmd.action === "notify") {
        const key = cmd.channel === "push" ? sql`push_on` : sql`paused`;
        if (cmd.channel === "push" && cmd.enabled && !(await enabledSubscriptionsForUser(user.id)).length)
          return error("Connect Phone Push on a device first.");
        await db().execute(
          sql`update gold_settings set ${key}=${cmd.enabled},updated_at=now() where user_id=${user.id}`,
        );
      }
      return reply({ ok: true });
    }
    if (cmd.action === "portal") return error("Billing unavailable.", 409);
    await updateGold(user.id, sub, cmd.action);
    return reply({ ok: true });
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "card_declined" || code === "invoice_payment_intent_requires_action")
      return error("Payment incomplete. Update your card in Billing.", 402);
    console.warn("[gold] action unavailable", cmd.action, e instanceof Error ? e.name : "error");
    return error("Couldn’t confirm the change. Refresh My alerts before trying again.", 503);
  }
}
