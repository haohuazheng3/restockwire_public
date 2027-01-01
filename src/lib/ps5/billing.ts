import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { stripe } from "../stripe";
import { env } from "../env";
import { type Plan, isPlan, psBase, psAccount, planName, consoles } from "./catalog";
import { normalizeRules, standardOnly, matchesPlan, validRules, type Rules } from "./rules";
import { member, entitled, type Membership } from "./store";

export const psApp = "restockwire-ps5";
type Person = { id: string; email: string };
type Tx = Parameters<Parameters<ReturnType<typeof db>["transaction"]>[0]>[0];
const expired = ["canceled", "incomplete_expired"];
const idOf = (obj: string | { id: string }) => (typeof obj === "string" ? obj : obj.id);
export function subscriptionInfo(s: Stripe.Subscription) {
  const item = s.items?.data?.[0],
    p = item?.price,
    m = s.metadata;
  if (
    m?.app !== psApp ||
    !m.userId ||
    !m.watch ||
    s.items.data.length !== 1 ||
    !p ||
    p.currency !== "usd" ||
    item.quantity !== 1 ||
    p.recurring?.interval !== "month" ||
    p.recurring.interval_count !== 1 ||
    !Number.isSafeInteger(item.current_period_end) ||
    !s.customer ||
    !s.id
  )
    return null;
  const usd = (p.unit_amount ?? 0) / 100;
  if (!isPlan(usd)) return null;
  const defer = usd === 5 && m.paid_usd === "8" && Number(m.paid_until) === item.current_period_end;
  return {
    uid: m.userId,
    watch: m.watch,
    usd: defer ? (8 as const) : usd,
    next: defer ? (5 as const) : null,
    customer: idOf(s.customer),
    until: item.current_period_end,
    canceling: !!(s.cancel_at_period_end || s.cancel_at),
  };
}
async function applySetup(tx: Tx, uid: string, watch: string, subId: string, price: Plan) {
  // A confirmed payment may activate its own selection exactly once. Neither
  // updates nor recurring invoices may restore an old set of watches.
  const result = await tx.execute<{ rules: Rules }>(sql`update ps5_checkouts set activated=${subId}
  where user_id=${uid} and token=${watch} and usd=${price} and activated is null returning rules`);
  const rules = result.rows[0]?.rules;
  if (rules && matchesPlan(rules, price)) {
    await tx.execute(sql`insert into ps5_settings(user_id,rules,email_on,push_on,paused)
    values(${uid},${JSON.stringify(rules)}::jsonb,true,false,false)
    on conflict(user_id)do update set rules=excluded.rules,paused=false,updated_at=now()`);
  }
  if (price === 5) {
    const old = (
      await tx.execute<{ rules: Rules }>(sql`select rules from ps5_settings where user_id=${uid} for update`)
    ).rows[0]?.rules;
    if (validRules(old) && old.stores.length) {
      const normal = standardOnly(old);
      await tx.execute(
        sql`update ps5_settings set rules=${JSON.stringify(normal)}::jsonb,updated_at=now() where user_id=${uid}`,
      );
    }
  }
}
export async function syncPS5(s: Stripe.Subscription, created: number) {
  const f = subscriptionInfo(s);
  if (!f) return false;
  return db().transaction(async (tx) => {
    const owner = await tx.execute(sql`select id from users where id=${f.uid} for update`);
    if (!owner.rows.length) return false; // Removed account.
    const result =
      await tx.execute(sql`insert into ps5_subscriptions as prior(id,user_id,customer,status,usd,next_usd,until_at,canceling,event_at)
  select ${s.id},${f.uid},${f.customer},${s.status},${f.usd}::int,${f.next}::int,to_timestamp(${f.until}),${f.canceling},${created}::bigint
  where exists(select from ps5_checkouts where user_id=${f.uid} and token=${f.watch} and (activated is null or activated=${s.id}))
     or exists(select from ps5_subscriptions where user_id=${f.uid} and customer=${f.customer} and id=${s.id})
  on conflict(id) do update set status=excluded.status,usd=excluded.usd,next_usd=excluded.next_usd,
   until_at=excluded.until_at,canceling=excluded.canceling,event_at=excluded.event_at,updated_at=now()
   where prior.user_id=excluded.user_id and prior.customer=excluded.customer and prior.status not in ('canceled','incomplete_expired')
    and prior.event_at<=excluded.event_at and (prior.status='incomplete' or excluded.status<>'incomplete')
    and (excluded.status in ('canceled','incomplete_expired') or prior.until_at<=excluded.until_at)
    returning id`);
    if (!result.rows.length) return false;
    if (s.status === "active") await applySetup(tx, f.uid, f.watch, s.id, f.usd);
    return true;
  });
}
export async function ps5Webhook(event: Stripe.Event) {
  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      await syncPS5(event.data.object, event.created);
      break;
    case "invoice.payment_failed":
    case "invoice.paid": {
      const inv = event.data.object,
        details = inv.parent?.subscription_details,
        metadata = details?.metadata;
      if (!details?.subscription || metadata?.app !== psApp || !metadata.userId || !metadata.watch) return;
      const id = idOf(details.subscription),
        uid = metadata.userId,
        watch = metadata.watch;
      const end = Math.max(
        0,
        ...inv.lines.data
          .filter(
            (line) =>
              line.parent?.subscription_item_details?.subscription === id &&
              !line.parent.subscription_item_details.proration,
          )
          .map((l) => l.period.end),
      );
      if (!end) return;
      const paid = event.type === "invoice.paid";
      await db().transaction(async (tx) => {
        await tx.execute(sql`select id from users where id=${uid} for update`);
        const { rows } = await tx.execute<{
          usd: Plan;
        }>(sql`update ps5_subscriptions set status=${paid ? "active" : "past_due"},updated_at=now(),event_at=${event.created},
     usd=case when next_usd=5 and to_timestamp(${paid ? end : 0})>until_at then 5 else usd end,
     next_usd=case when to_timestamp(${paid ? end : 0})>until_at then null else next_usd end,
     until_at=greatest(until_at,to_timestamp(${paid ? end : 0}))
    where id=${id} and user_id=${uid} and event_at<=${event.created} and status in ('active','past_due','incomplete')
      and until_at<=to_timestamp(${end}) returning usd`);
        if (paid && rows[0]) await applySetup(tx, uid, watch, id, rows[0].usd);
      });
    }
  }
}
export function psSession(
  user: Person,
  usd: Plan,
  rules: Rules,
  token: string,
  expires: number,
): Stripe.Checkout.SessionCreateParams {
  if (!matchesPlan(rules, usd)) throw new Error("Incorrect PS5 plan");
  const metadata = { app: psApp, userId: user.id, watch: token };
  return {
    mode: "subscription",
    customer_email: user.email,
    allow_promotion_codes: true,
    payment_method_collection: "if_required",
    client_reference_id: user.id,
    metadata,
    subscription_data: { metadata },
    payment_method_configuration: env.stripePmc() || undefined,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: usd * 100,
          recurring: { interval: "month" },
          product_data: {
            name: "RestockWire PS5 alerts",
            description:
              "Monthly stock alerts for your selected PS5 consoles. Manage alerts and billing in My PS5 alerts.",
          },
        },
      },
    ],
    custom_text: {
      submit: {
        message:
          planName(usd) +
          " · " +
          rules.models.map((k) => consoles[k].name).join(", ") +
          (usd === 8
            ? " · " + rules.stores.length + " local store" + (rules.stores.length === 1 ? "" : "s")
            : " · Online") +
          ". $" +
          usd +
          " USD per month. Renews automatically until canceled in My alerts. The console is sold separately.",
      },
    },
    // The checkout page carries the site's name. Without this Stripe prints the name of the account itself.
    branding_settings: {
      display_name: "RestockWire",
      background_color: "#f5f5f7",
      button_color: "#0071e3",
      border_style: "rounded",
    },
    success_url: psBase + psAccount + "?paid=1",
    cancel_url: psBase + "/ps5?setup=resume",
    expires_at: expires,
  };
}
export async function psCheckout(user: Person, usd: Plan, input: Rules) {
  const r = normalizeRules(input);
  if (!matchesPlan(r, usd)) throw new Error("Invalid PS5 setup");
  return db().transaction(async (tx) => {
    await tx.execute(sql`select id from users where id=${user.id} for update`);
    const current = await tx.execute(
      sql`select from ps5_subscriptions where user_id=${user.id} and status not in ('canceled','incomplete_expired')`,
    );
    if (current.rows.length) return null;
    const { rows } = await tx.execute<{
      token: string;
      session_id: string;
      usd: Plan;
      same: boolean;
    }>(sql`select token,session_id,usd,rules=${JSON.stringify(r)}::jsonb as same
    from ps5_checkouts where user_id=${user.id} and activated is null and session_id is not null`);
    const pending = rows[0];
    if (pending) {
      const session = await stripe().checkout.sessions.retrieve(pending.session_id);
      if (
        session.metadata?.app !== psApp ||
        session.metadata.userId !== user.id ||
        session.metadata.watch !== pending.token
      )
        throw new Error("Wrong checkout");
      // Stripe may have completed a session even if a webhook was delayed well
      // beyond its expiry. Never replace that pending purchase with a second bill.
      if (session.status === "complete") {
        const previous = session.subscription && idOf(session.subscription);
        if (!previous) return null;
        const done = await tx.execute(
          sql`select from ps5_subscriptions where user_id=${user.id} and id=${previous} and status in ('canceled','incomplete_expired')`,
        );
        if (!done.rows.length) return null;
      }
      if (session.status === "open") {
        if (pending.usd === usd && pending.same && session.url) return session.url;
        await stripe().checkout.sessions.expire(session.id);
      }
    }
    const token = randomUUID(),
      expires = Math.floor(Date.now() / 1000) + 3600;
    const session = await stripe().checkout.sessions.create(psSession(user, usd, r, token, expires), {
      idempotencyKey: "ps5-start-" + token,
    });
    try {
      if (!session.url) throw new Error("PS5 checkout not ready");
      await tx.execute(sql`insert into ps5_checkouts(user_id,token,session_id,usd,rules,expires_at)
    values(${user.id},${token},${session.id},${usd},${JSON.stringify(r)}::jsonb,to_timestamp(${session.expires_at}))
    on conflict(user_id) do update set token=excluded.token,session_id=excluded.session_id,usd=excluded.usd,rules=excluded.rules,
     expires_at=excluded.expires_at,activated=null,created_at=now()`);
      return session.url;
    } catch (error) {
      await stripe()
        .checkout.sessions.expire(session.id)
        .catch(() => {});
      throw error;
    }
  });
}
export function paidSession(s: Stripe.Checkout.Session, uid: string, token: string, usd: Plan) {
  const sub = s.subscription;
  const free =
    s.payment_status === "no_payment_required" &&
    s.allow_promotion_codes === true &&
    s.amount_total === 0 &&
    s.total_details?.amount_discount === usd * 100;
  if (
    !sub ||
    typeof sub === "string" ||
    s.mode !== "subscription" ||
    s.currency !== "usd" ||
    s.amount_subtotal !== usd * 100 ||
    s.status !== "complete" ||
    (s.payment_status !== "paid" && !free) ||
    s.metadata?.app !== psApp ||
    s.metadata.userId !== uid ||
    s.metadata.watch !== token ||
    s.client_reference_id !== uid ||
    sub.status !== "active" ||
    !s.customer ||
    idOf(s.customer) !== idOf(sub.customer)
  )
    return null;
  const f = subscriptionInfo(sub);
  return f?.uid === uid && f.watch === token && f.usd === usd ? sub : null;
}
export async function psConfirm(uid: string) {
  if (entitled((await member(uid)).sub)) return true;
  const { rows } = await db().execute<{ session_id: string; usd: Plan; token: string }>(
    sql`select session_id,usd,token from ps5_checkouts where user_id=${uid} and activated is null`,
  );
  const p = rows[0];
  if (!p?.session_id) return false;
  const session = await stripe().checkout.sessions.retrieve(p.session_id, { expand: ["subscription"] });
  const sub = paidSession(session, uid, p.token, p.usd);
  if (!sub) return false;
  await syncPS5(sub, Math.floor(Date.now() / 1000));
  return entitled((await member(uid)).sub);
}
export type BillingAction = "cancel" | "resume" | "downgrade" | "upgrade" | "keep";
export function planUpdate(s: Stripe.Subscription, action: BillingAction): Stripe.SubscriptionUpdateParams {
  const f = subscriptionInfo(s);
  if (!f || expired.includes(s.status)) throw new Error("Invalid subscription");
  if (action === "cancel") return { cancel_at_period_end: true, proration_behavior: "none" };
  if (action === "resume" && f.canceling)
    return {
      ...(s.cancel_at_period_end ? { cancel_at_period_end: false } : { cancel_at: "" as const }),
      proration_behavior: "none",
    };
  if (
    s.status !== "active" ||
    f.canceling ||
    action === "resume" ||
    (action === "upgrade" && f.usd !== 5) ||
    (action === "keep" && f.next !== 5) ||
    (action === "downgrade" && (f.usd !== 8 || f.next))
  )
    throw new Error("Plan changed");
  const item = s.items.data[0],
    down = action === "downgrade";
  // Keep paid Plus access to the exact old period end. A lower renewal price with
  // no proration creates no mid-period credit, even if subsequently canceled.
  return {
    items: [
      {
        id: item.id,
        price_data: {
          product: idOf(item.price.product),
          currency: "usd",
          unit_amount: down ? 500 : 800,
          recurring: { interval: "month" },
        },
      },
    ],
    proration_behavior: action === "upgrade" ? "always_invoice" : "none",
    payment_behavior: "error_if_incomplete",
    metadata: down ? { paid_usd: "8", paid_until: String(f.until) } : { paid_usd: "", paid_until: "" },
  };
}
export async function updatePS5(uid: string, sub: Membership, action: BillingAction) {
  if (action === "cancel") {
    // This ID comes from the signed-in user's PS5 membership, never the
    // request. End renewal even with a key limited to subscription updates.
    if (expired.includes(sub.status) || sub.canceling) return;
    const updated = await stripe().subscriptions.update(sub.id, {
      cancel_at_period_end: true,
      proration_behavior: "none",
    });
    const owner = subscriptionInfo(updated);
    if (!owner || owner.uid !== uid || owner.customer !== sub.customer || !owner.canceling)
      throw new Error("Refresh required");
    await syncPS5(updated, Math.floor(Date.now() / 1000));
    return;
  }
  const s = await stripe().subscriptions.retrieve(sub.id);
  const f = subscriptionInfo(s);
  if (
    !f ||
    f.uid !== uid ||
    f.customer !== sub.customer ||
    f.next !== sub.next_usd ||
    f.usd !== sub.usd ||
    f.until * 1000 !== sub.until_at.getTime() ||
    f.canceling !== sub.canceling
  )
    throw new Error("Refresh required");
  const params = planUpdate(s, action);
  const updated = await stripe().subscriptions.update(sub.id, params, {
    idempotencyKey: ["ps5", action, sub.id, s.items.data[0].price.id, sub.event_at].join("-"),
  });
  await syncPS5(updated, Math.floor(Date.now() / 1000));
}
let configuration: string | undefined;
export async function psPortal(customer: string) {
  const client = stripe().billingPortal,
    back = psBase + psAccount;
  if (!configuration) {
    const old = (await client.configurations.list({ limit: 100 })).data.find(
      (c) =>
        c.active &&
        c.metadata?.app === psApp &&
        c.features.subscription_cancel.mode === "at_period_end" &&
        c.features.subscription_cancel.enabled &&
        !c.features.subscription_update.enabled,
    );
    configuration =
      old?.id ??
      (
        await client.configurations.create(
          {
            metadata: { app: psApp },
            default_return_url: back,
            business_profile: {
              headline: "RestockWire PS5 alerts",
              privacy_policy_url: psBase + "/privacy",
              terms_of_service_url: psBase + "/terms",
            },
            features: {
              invoice_history: { enabled: true },
              payment_method_update: { enabled: true },
              subscription_cancel: { enabled: true, mode: "at_period_end" },
              subscription_update: { enabled: false },
            },
          },
          { idempotencyKey: "restockwire-ps5-portal-v1" },
        )
      ).id;
  }
  return (await client.sessions.create({ customer, configuration, return_url: back })).url;
}
