import { sql } from "drizzle-orm";
import { Resend } from "resend";
import { createHash } from "node:crypto";
import { db } from "../db";
import { env } from "../env";
import { SUPPORT_REPLY_TO } from "../mail/resend";
import { sendPushToRows, enabledSubscriptionsForUser } from "../push/server";
import { cards, money, shopNames, gpuAccount, gpuBase, type Plan } from "./catalog";
import { byKey } from "./listings";
import { type Reading, sameSignal } from "./signals";
import { validRules, type Rules } from "./rules";
import { matches } from "./match";
import { identityOf, recent } from "./store";
export type Notice = { title: string; body: string; path: string; cta: string };
/** The card and what happened in the title, the exact model, the retailer and the price in the body. */
export function notice(r: Reading): Notice {
  const o = byKey.get(r.key)!;
  const queue = r.route === "queue";
  return {
    title: cards[o.model].name + " \u00b7 " + (queue ? "Queue open" : "In stock") + " at " + shopNames[o.shop],
    body:
      o.name +
      (r.price === null ? "" : " \u00b7 " + money(r.price)) +
      (queue ? " \u00b7 Entry doesn\u2019t reserve a card." : ""),
    path: "/api/gpu/go?offer=" + encodeURIComponent(o.key),
    cta: queue ? "Check queue" : "View listing",
  };
}
const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
export async function sendGpuMail(to: string, n: Notice, dedup: string) {
  const url = new URL(n.path, gpuBase).href,
    manage = gpuBase + gpuAccount;
  const res = await new Resend(env.resendKey()).emails.send(
    {
      from: env.alertsFrom(),
      to,
      replyTo: SUPPORT_REPLY_TO,
      subject: n.title,
      text: [n.title, n.body, n.cta + "  " + url, "Availability and price can change. Manage alerts at " + manage].join(
        "\n\n",
      ),
      html: `<div style="font:16px/1.5 system-ui,sans-serif;color:#101826;max-width:510px;margin:auto;padding:24px">
   <strong style="color:#224cce">RestockWire &nbsp; / &nbsp; Graphics cards</strong>
   <h2>${escapeHtml(n.title)}</h2><p>${escapeHtml(n.body)}</p>
   <a href="${escapeHtml(url)}" style="display:inline-block;background:#1646ca;border-radius:14px;padding:12px 18px;color:white;text-decoration:none">${escapeHtml(n.cta)}</a>
   <p style="font-size:13px;color:#5f6b7e">Availability and price can change. <a href="${manage}">Manage alerts</a></p></div>`,
      tags: [{ name: "kind", value: "gpu" }],
    },
    { idempotencyKey: "restockwire-gpu/" + dedup, signal: AbortSignal.timeout(7000) },
  );
  if (res.error || !res.data?.id) throw new Error("graphics card mail rejected");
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
  const { rows } = await db().execute<{ rules: Rules; usd: Plan; email: string; data: Reading }>(sql`
   select p.rules,s.usd,u.email,f.data
   from gpu_settings p join gpu_subscriptions s using(user_id) join users u on u.id=p.user_id
   join gpu_live f on f.id=${identityOf(job.data)} and f.valid
   where p.user_id=${job.user_id} and not p.paused and s.status='active' and s.until_at>now()
    and ${job.channel === "email" ? sql`p.email_on` : sql`p.push_on`} and p.updated_at<=to_timestamp(${job.appeared}::bigint/1000.0)
   limit 1`);
  const m = rows[0],
    now = Date.now();
  if (
    !m ||
    !validRules(m.rules) ||
    !matches(m.rules, m.usd, m.data) ||
    !sameSignal(m.data, job.data) ||
    !recent(m.data, now) ||
    job.until_at.getTime() <= now
  )
    return;
  const msg = notice(job.data);
  const id = createHash("sha256").update([job.id, job.appeared, job.user_id].join("|")).digest("hex").slice(0, 30);
  if (job.channel === "email") return sendGpuMail(m.email, msg, id);
  const devices = await enabledSubscriptionsForUser(job.user_id);
  const ttlSec = Math.min(30, Math.floor((job.until_at.getTime() - Date.now()) / 1000));
  if (!devices.length || ttlSec < 1) return;
  const response = await sendPushToRows(
    devices,
    {
      v: 1,
      kind: "restock",
      title: msg.title,
      body: msg.body,
      url: msg.path,
      tag: "gpu-" + id,
      at: new Date(Number(job.appeared)).toISOString(),
    },
    { ttlSec, source: "poller" },
  );
  if (!response.sent && response.failed) throw new Error("graphics card push failed");
}
export async function dispatchGpu() {
  const { rows } = await db().execute<Job>(sql`with queue as (
   select user_id,id,channel,appeared from gpu_delivery
   where finished_at is null and attempts<3 and retry_at<=now() and until_at>now()
   order by appeared asc limit 8 for update skip locked
 ) update gpu_delivery j set attempts=j.attempts+1,retry_at=now()+interval '15 seconds' from queue q
 where j.id=q.id and j.user_id=q.user_id and j.appeared=q.appeared and j.channel=q.channel returning j.*`);
  for (const job of rows) {
    try {
      await send({ ...job, until_at: new Date(job.until_at) });
      await db().execute(sql`update gpu_delivery set finished_at=now() where user_id=${job.user_id} and id=${job.id}
      and channel=${job.channel} and appeared=${job.appeared}`);
    } catch {
      console.warn("gpu delivery retry", job.channel, job.attempts);
    }
  }
  return rows.length;
}
