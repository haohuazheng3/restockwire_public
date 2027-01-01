import { sql } from "drizzle-orm";
import { Resend } from "resend";
import { createHash } from "node:crypto";
import { db } from "../db";
import { env } from "../env";
import { SUPPORT_REPLY_TO } from "../mail/resend";
import { sendPushToRows, enabledSubscriptionsForUser } from "../push/server";
import { goldAccount, goldBase, groupInfo, money, shop } from "./catalog";
import { byKey } from "./listings";
import { type Reading, sameSignal } from "./signals";
import { validRules, type Rules } from "./rules";
import { baseOf, matches } from "./match";
import { alertWindow, identityOf } from "./store";
export type Notice = { title: string; body: string; path: string; cta: string };
/** What came back and where in the title, Costco's own name of the listing and its price in the body. */
export function notice(r: Reading): Notice {
  const l = byKey.get(r.key)!;
  return {
    title: groupInfo[l.group].short + " \u00b7 In stock at " + shop,
    body: l.name + (r.price === null ? "" : " \u00b7 " + money(r.price)),
    path: "/api/gold/go?offer=" + encodeURIComponent(l.key),
    cta: "View at " + shop,
  };
}
const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
export function mailOf(n: Notice) {
  const url = new URL(n.path, goldBase).href,
    manage = goldBase + goldAccount;
  return {
    subject: n.title,
    text: [n.title, n.body, n.cta + "  " + url, "Availability and price can change. Manage alerts at " + manage].join(
      "\n\n",
    ),
    html: `<div style="font:16px/1.5 system-ui,sans-serif;color:#101826;max-width:510px;margin:auto;padding:24px">
   <strong style="color:#224cce">RestockWire &nbsp; / &nbsp; Costco gold</strong>
   <h2>${escapeHtml(n.title)}</h2><p>${escapeHtml(n.body)}</p>
   <a href="${escapeHtml(url)}" style="display:inline-block;background:#1646ca;border-radius:14px;padding:12px 18px;color:white;text-decoration:none">${escapeHtml(n.cta)}</a>
   <p style="font-size:13px;color:#5f6b7e">Availability and price can change. <a href="${manage}">Manage alerts</a></p></div>`,
  };
}
export async function sendGoldMail(to: string, n: Notice, dedup: string) {
  const res = await new Resend(env.resendKey()).emails.send(
    { from: env.alertsFrom(), to, replyTo: SUPPORT_REPLY_TO, ...mailOf(n), tags: [{ name: "kind", value: "gold" }] },
    { idempotencyKey: "restockwire-gold/" + dedup, signal: AbortSignal.timeout(7000) },
  );
  if (res.error || !res.data?.id) throw new Error("gold mail rejected");
}
/** The push a phone receives for one reading. */
export function pushOf(n: Notice, id: string, appeared: number) {
  return {
    v: 1 as const,
    kind: "restock" as const,
    title: n.title,
    body: n.body,
    url: n.path,
    tag: "gold-" + id,
    at: new Date(appeared).toISOString(),
  };
}
type Job = {
  user_id: string;
  channel: "push" | "email";
  id: string;
  data: Reading;
  appeared: string;
  attempts: number;
  until_at: Date;
};
async function send(job: Job) {
  const { rows } = await db().execute<{ rules: Rules; email: string; data: Reading }>(sql`
   select p.rules,u.email,f.data
   from gold_settings p join gold_subscriptions s using(user_id) join users u on u.id=p.user_id
   join gold_live f on f.id=${identityOf(job.data)} and f.valid
   where p.user_id=${job.user_id} and not p.paused and s.status='active' and s.until_at>now()
    and ${job.channel === "email" ? sql`p.email_on` : sql`p.push_on`} and p.updated_at<=to_timestamp(${job.appeared}::bigint/1000.0)
   limit 1`);
  const m = rows[0],
    now = Date.now();
  if (!m || !validRules(m.rules) || !sameSignal(m.data, job.data) || job.until_at.getTime() <= now) return;
  if (now - m.data.observed > alertWindow + 60_000) return;
  const all = await db().execute<{ data: Reading }>(sql`select data from gold_live`);
  if (
    !matches(
      m.rules,
      m.data,
      baseOf(
        all.rows.map((r) => r.data),
        now,
      ),
    )
  )
    return;
  const msg = notice(job.data);
  const id = createHash("sha256").update([job.id, job.appeared, job.user_id].join("|")).digest("hex").slice(0, 30);
  if (job.channel === "email") return sendGoldMail(m.email, msg, id);
  const devices = await enabledSubscriptionsForUser(job.user_id);
  const ttlSec = Math.min(30, Math.floor((job.until_at.getTime() - Date.now()) / 1000));
  if (!devices.length || ttlSec < 1) return;
  const response = await sendPushToRows(devices, pushOf(msg, id, Number(job.appeared)), { ttlSec, source: "poller" });
  if (!response.sent && response.failed) throw new Error("gold push failed");
}
export async function dispatchGold() {
  const { rows } = await db().execute<Job>(sql`with queue as (
   select user_id,id,channel,appeared from gold_delivery
   where finished_at is null and attempts<3 and retry_at<=now() and until_at>now()
   order by appeared asc limit 8 for update skip locked
 ) update gold_delivery j set attempts=j.attempts+1,retry_at=now()+interval '15 seconds' from queue q
 where j.id=q.id and j.user_id=q.user_id and j.appeared=q.appeared and j.channel=q.channel returning j.*`);
  for (const job of rows) {
    try {
      await send({ ...job, until_at: new Date(job.until_at) });
      await db().execute(sql`update gold_delivery set finished_at=now() where user_id=${job.user_id} and id=${job.id}
      and channel=${job.channel} and appeared=${job.appeared}`);
    } catch {
      console.warn("gold delivery retry", job.channel, job.attempts);
    }
  }
  return rows.length;
}
