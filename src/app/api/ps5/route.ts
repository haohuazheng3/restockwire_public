import { sql } from "drizzle-orm";
import { z } from "zod";
import { ensureUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { psCheckout, psConfirm, psPortal, updatePS5 } from "@/lib/ps5/billing";
import { type Rules, normalizeRules, validRules, standardOnly, matchesPlan } from "@/lib/ps5/rules";
import { selectionError } from "@/lib/ps5/selection";
import { psAccount } from "@/lib/ps5/catalog";
import { verifyStores } from "@/lib/ps5/nearby";
import { member, entitled } from "@/lib/ps5/store";
import { sendPsMail } from "@/lib/ps5/delivery";
import { enabledSubscriptionsForUser } from "@/lib/push/server";
import { randomUUID } from "node:crypto";
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
const reply = (data: unknown, status = 200) => Response.json(data, { headers, status });
const error = (error: string, status = 400) => reply({ error }, status);
const input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("checkout"),
    usd: z.union([z.literal(5), z.literal(8)]),
    rules: z.custom<Rules>(validRules),
  }),
  z.object({ action: z.literal("save"), rules: z.custom<Rules>(validRules) }),
  z.object({ action: z.literal("upgrade"), rules: z.custom<Rules>(validRules) }),
  z.object({ action: z.literal("notify"), channel: z.enum(["email", "push", "pause"]), enabled: z.boolean() }),
  z.object({ action: z.enum(["confirm", "portal", "cancel", "resume", "downgrade", "keep", "email-test", "status"]) }),
]);
export async function POST(req: Request) {
  if (
    req.headers.get("origin") !== new URL(req.url).origin ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return error("Invalid request.", 403);
  if (Number(req.headers.get("content-length")) > 8192) return error("Request too large.", 413);
  const result = input.safeParse(await req.json().catch(() => null));
  if (!result.success) return error("Check the selected models and options.");
  const cmd = result.data;
  try {
    if (!(await rateLimit("ps5-access:" + clientIp(req), 120, 60000))) return error("Please wait a minute.", 429);
    const user = await ensureUser();
    if (!user?.email) return error("Sign in to manage alerts.", 401);
    if (!(await rateLimit("ps5:" + user.id, 40, 60000))) return error("Please wait a minute.", 429);
    const { sub, settings } = await member(user.id);
    if (cmd.action === "status")
      return reply({ member: !!sub && !["canceled", "incomplete_expired"].includes(sub.status) });
    if (cmd.action === "confirm") return reply({ active: entitled(sub) || (await psConfirm(user.id)) });
    if (cmd.action === "portal" && sub) return reply({ url: await psPortal(sub.customer) });
    if (cmd.action === "checkout" || cmd.action === "save" || cmd.action === "upgrade") {
      if (cmd.action !== "checkout" && !entitled(sub)) return error("Refresh your membership.", 409);
      if (cmd.action === "upgrade" && sub?.usd !== 5) return error("Refresh your membership.", 409);
      const usd = cmd.action === "checkout" ? cmd.usd : cmd.action === "upgrade" ? 8 : sub!.usd;
      const r = normalizeRules(cmd.rules);
      if (!matchesPlan(r, usd)) return error("Check retailers, alert types and stores for this plan.");
      if (cmd.action === "save" && sub?.next_usd === 5 && !matchesPlan(standardOnly(r), 5))
        return error("Choose shipping for the upcoming Standard plan.");
      // A plan opens, saves and upgrades on the selection alone, whatever the poller last read.
      if (!(await verifyStores(r))) return error("Check your ZIP and the selected stores.");
      const problem = selectionError(r, usd);
      if (problem) return error(problem);
      if (cmd.action === "checkout") {
        const url = await psCheckout(user, usd, r);
        return reply({ url: url || psAccount + "?paid=1" });
      }
      if (cmd.action === "upgrade") await updatePS5(user.id, sub!, "upgrade");
      const saved = await db().execute(sql`insert into ps5_settings(user_id,rules)
      select ${user.id},${JSON.stringify(r)}::jsonb where exists(
      select from ps5_subscriptions where user_id=${user.id} and id=${sub!.id} and status='active' and until_at>now() and usd=${usd})
     on conflict(user_id) do update set rules=excluded.rules,updated_at=now() returning user_id`);
      if (!saved.rows.length) return error("Reopen My alerts and check your selections.", 409);
      return reply({ ok: true });
    }
    if (!sub) return error("Subscription not found.", 404);
    if (cmd.action === "notify" || cmd.action === "email-test") {
      if (!settings || !entitled(sub)) return error("Refresh your membership.", 409);
      if (cmd.action === "email-test") {
        if (!(await rateLimit("ps5-mail:" + user.id, 2, 60000))) return error("Try again in a minute.", 429);
        await sendPsMail(
          user.email,
          {
            title: "RestockWire · PS5 email test",
            body: "Your PS5 email alerts can reach this inbox.",
            path: psAccount,
            cta: "My alerts",
          },
          randomUUID(),
        );
      } else if (cmd.action === "notify" && cmd.channel === "email") {
        // Email is the layer under every alert (owner, 2026-12-29): always on, never switched off. The dashboard has
        // no switch for it; a request from an older page only ever leaves it on.
        await db().execute(sql`update ps5_settings set email_on=true,updated_at=now() where user_id=${user.id} and not email_on`);
      } else if (cmd.action === "notify") {
        const key = cmd.channel === "email" ? sql`email_on` : cmd.channel === "push" ? sql`push_on` : sql`paused`;
        if (
          ((cmd.channel === "push" && cmd.enabled) || (cmd.channel === "email" && !cmd.enabled && settings.push_on)) &&
          !(await enabledSubscriptionsForUser(user.id)).length
        )
          return error("Connect Phone Push on a device first.");
        // Prevent two simultaneous requests from switching both channels off.
        const other = cmd.channel === "email" ? sql`push_on` : sql`email_on`;
        const change = await db()
          .execute(sql`update ps5_settings set ${key}=${cmd.enabled},updated_at=now() where user_id=${user.id}
      and (${cmd.channel === "pause" || cmd.enabled} or ${other}) returning user_id`);
        if (!change.rows.length) return error("Keep one notification method on, or pause your alerts.");
      }
      return reply({ ok: true });
    }
    if (cmd.action === "portal") return error("Billing unavailable.", 409);
    if (cmd.action === "downgrade" && (!settings || !matchesPlan(standardOnly(settings.rules), 5)))
      return error("Select at least one shipping retailer before switching to Standard.");
    await updatePS5(user.id, sub, cmd.action);
    return reply({ ok: true });
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "card_declined" || code === "invoice_payment_intent_requires_action")
      return error("Payment incomplete. Update your card in Billing.", 402);
    console.warn("[ps5] action unavailable", cmd.action, e instanceof Error ? e.name : "error");
    return error("Couldn’t confirm the change. Refresh My alerts before trying again.", 503);
  }
}
