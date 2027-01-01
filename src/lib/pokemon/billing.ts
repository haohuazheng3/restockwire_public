import type Stripe from "stripe";
import { sql } from "drizzle-orm";
import { stripe } from "../stripe";
import { db } from "../db";
import { env } from "../env";
import { plans, base, byId, listings, type Retailer } from "./catalog";
import { encodeCaps, decodeCaps, validCaps, type AlertOptions } from "./options";
import { decodePriceRule } from "./priceLimits";
import { restoredExclusions, normalizeExclusions, validRetailerSelection } from "./retailerFilter";
import { alertRoutes, hasEventRoutes, matchesRoutes, normalizeRouteExclusions, validRoutes, type AlertRoute } from "./alertRoutes";
import { allowsLocal, isArea, localProduct, sameArea, type VerifiedArea } from "./local";
import { type Membership, allowance, membership, paidLimit } from "./store";

export const pokemonApp = "restockwire-pokemon";
export const isPrice = (usd: number) => plans.some((p) => p.usd === usd);

type Selection = string | string[] | undefined;

export function validSelection(usd: number, selection: Selection) {
  if (!isPrice(usd)) return false;
  if (selection === undefined) return true; // Legacy checkout without a preselected product.
  const ids = typeof selection === "string" ? [selection] : selection;
  return validPicks(usd, ids);
}

function validPicks(usd: number, ids: string[]) {
  return ids.length > 0 && ids.length <= paidLimit(usd) && new Set(ids).size === ids.length && ids.every((id) => byId.has(id));
}

/** Buying a plan never depends on the poller: this reads the catalogue only.
 * Each pick needs a listing at a retailer and an alert type that are left on. */
export function selectionError(usd: number, selection?: Selection, excluded: Retailer[] = [], routes: AlertRoute[] = [], local = false) {
  if (!validSelection(usd, selection)) return "Check the selected products and plan.";
  const ids = typeof selection === "string" ? [selection] : (selection ?? []);
  const hasLocal = local && allowsLocal(ids, excluded);
  const missing = ids.find((id) => !(hasLocal && id === localProduct) && !listings.some((l) => l.product.id === id && !excluded.includes(l.store) && matchesRoutes(l.store, routes)));
  return missing ? "Choose a retailer and an alert type for " + byId.get(missing)!.title + "." : null;
}

// Keep one stable product ID per metadata field. Twenty slugs can exceed the
// length of a single value, and catalog positions can change between releases.
function setupMetadata(ids: string[], expires: number, options: AlertOptions): Stripe.Metadata {
  const excluded = normalizeExclusions(options.excludedRetailers);
  const routes = options.excludedRoutes;
  return {
    setup_count: String(ids.length),
    setup_expires: String(expires),
    setup_caps: encodeCaps(ids, options.caps),
    setup_email: options.emailEnabled ? "1" : "0",
    setup_events: options.eventsEnabled ? "1" : "0",
    // Nonempty even for "all". An absent field identifies an older checkout.
    ...(routes ? { setup_routes: [...alertRoutes.filter((r) => !routes.includes(r)), ...(options.nearby ? ["in-store"] : [])].join(",") } : {}),
    ...(excluded.length ? { setup_excluded: excluded.join(",") } : {}),
    ...Object.fromEntries(ids.map((id, i) => ["pick_" + i, id])),
  };
}

function readSetup(metadata: Stripe.Metadata, usd: number): (AlertOptions & { ids: string[]; excludedRetailers: Retailer[]; eventsEnabled: boolean }) | null {
  const count = Number(metadata.setup_count);
  if (!Number.isInteger(count) || count < 1 || count > 20 || !Number.isSafeInteger(Number(metadata.setup_expires))) return null;
  const ids = Array.from({ length: count }, (_, i) => metadata["pick_" + i]);
  if (!validPicks(usd, ids)) return null;
  const excluded = restoredExclusions(metadata.setup_excluded === undefined ? [] : metadata.setup_excluded.split(","));
  if (!excluded || !validRetailerSelection(ids, excluded)) return null;
  if (metadata.setup_excluded !== undefined && metadata.setup_events === undefined) return null;
  const excludedRetailers = normalizeExclusions(excluded);
  let excludedRoutes: AlertRoute[] | undefined;
  if (metadata.setup_routes !== undefined) {
    const types = metadata.setup_routes.split(",");
    const enabled = types.filter(t => t !== "in-store");
    const local = types.includes("in-store");
    if (local && (!allowsLocal(ids, excludedRetailers) || types.length !== enabled.length + 1)) return null;
    if ((!enabled.length && !local) || normalizeRouteExclusions(enabled).length !== enabled.length) return null;
    excludedRoutes = alertRoutes.filter((r) => !enabled.includes(r));
    if (!validRoutes(ids, excludedRetailers, excludedRoutes, local) ||
        metadata.setup_events !== (hasEventRoutes(excludedRoutes) ? "1" : "0")) return null;
  }
  // Already-open sessions from before price and email options remain payable.
  if (metadata.setup_caps === undefined && metadata.setup_email === undefined) {
    if (metadata.setup_events !== undefined) return null;
    return { ids, caps: {}, emailEnabled: true, eventsEnabled: false, excludedRetailers };
  }
  if (!metadata.setup_caps || !["1", "0"].includes(metadata.setup_email)) return null;
  if (metadata.setup_events !== undefined && !["1", "0"].includes(metadata.setup_events)) return null;
  const caps = decodeCaps(ids, metadata.setup_caps);
  return caps && {
    ids, caps, excludedRetailers, excludedRoutes,
    emailEnabled: metadata.setup_email === "1",
    eventsEnabled: metadata.setup_events === "1",
  };
}

function sameSetup(metadata: Stripe.Metadata, usd: number, ids: string[], options: AlertOptions) {
  const saved = readSetup(metadata, usd);
  return (
    saved !== null &&
    saved.ids.length === ids.length &&
    saved.emailEnabled === options.emailEnabled &&
    saved.eventsEnabled === !!options.eventsEnabled &&
    saved.excludedRoutes?.join(",") === options.excludedRoutes?.join(",") &&
    saved.excludedRetailers.join(",") === normalizeExclusions(options.excludedRetailers).join(",") &&
    ids.every((id, i) => id === saved.ids[i] && saved.caps[id] === options.caps[id])
  );
}

type Transaction = Parameters<Parameters<ReturnType<typeof db>["transaction"]>[0]>[0];

// Older subscriptions and plan-only checkouts have no selection to save.
// Initialize their email preference only after activation. Never overwrite an opt-out.
async function ensurePaidPreferences(tx: Transaction, uid: string, metadata?: Stripe.Metadata | null) {
  // A legacy checkout can have an explicit "off" even if no local row exists.
  const enabled = metadata?.setup_email === undefined || metadata.setup_email === "1";
  await tx.execute(sql`insert into pokemon_preferences(user_id,email_enabled) values(${uid},${enabled})
    on conflict(user_id) do nothing`);
}

// The paid activation and its original ordered watches commit together. Taking
// the pending checkout here is the one-time marker, even if a customer later
// clears every watch. Renewals and retries cannot replay the old selection.
async function finishCheckout(tx: Transaction, uid: string, usd: number, metadata: Stripe.Metadata) {
  if (metadata.app !== pokemonApp || metadata.userId !== uid) return;
  if (metadata.setup_count === undefined) {
    const legacy = await tx.execute(sql`delete from pokemon_checkouts where user_id=${uid} and usd=${usd} returning session_id`);
    await ensurePaidPreferences(tx, uid, metadata);
    if (legacy.rows.length && metadata.setup_default_email === "1") {
      await tx.execute(sql`delete from pokemon_setup_drafts where user_id=${uid}`);
    }
    return;
  }
  // Check the pending record before validating the old list. Its original
  // quota and catalog may no longer apply on a later downgrade or renewal.
  const expires = Number(metadata.setup_expires);
  if (!Number.isSafeInteger(expires)) throw new Error("Invalid setup reference");
  const claim = await tx.execute<{ nearby: VerifiedArea | null }>(sql`delete from pokemon_checkouts where user_id=${uid} and usd=${usd}
    and expires_at=to_timestamp(${expires}) returning session_id,nearby`);
  if (!claim.rows.length) return ensurePaidPreferences(tx, uid, metadata);
  const setup = readSetup(metadata, usd);
  if (!setup) throw new Error("Invalid checkout selection");
  const { ids, caps, emailEnabled, eventsEnabled, excludedRetailers } = setup;
  const nearby = claim.rows[0].nearby;
  const local = !!metadata.setup_routes?.split(",").includes("in-store");
  if (local !== !!nearby || (nearby && (!isArea(nearby) || !nearby.warehouses?.length || !allowsLocal(ids, excludedRetailers))))
    throw new Error("Invalid checkout area");
  await tx.execute(sql`delete from pokemon_setup_drafts where user_id=${uid}`);
  await tx.execute(sql`delete from pokemon_watches where user_id=${uid}`);
  const rows = ids.map((id, i) => sql`(${uid},${id},${caps[id] ?? null},now()+${i} * interval '1 microsecond')`);
  await tx.execute(sql`insert into pokemon_watches(user_id,product,max_price_cents,created_at) values ${sql.join(rows, sql`,`)}`);
  if (setup.excludedRoutes !== undefined) {
    // The confirmed selection changes delivery types, never email consent.
    await tx.execute(sql`insert into pokemon_preferences(user_id,email_enabled,events_enabled,excluded_retailers,excluded_routes,nearby)
      values(${uid},${emailEnabled},${eventsEnabled},string_to_array(${excludedRetailers.join(",")},','),
        string_to_array(${setup.excludedRoutes.join(",")},','),${nearby ? JSON.stringify(nearby) : null}::jsonb)
      on conflict(user_id) do update set excluded_retailers=excluded.excluded_retailers,
        excluded_routes=excluded.excluded_routes,events_enabled=excluded.events_enabled,nearby=excluded.nearby`);
  } else if (metadata.setup_events !== undefined && metadata.setup_email !== undefined) {
    await tx.execute(sql`insert into pokemon_preferences(user_id,email_enabled,events_enabled,excluded_retailers)
      values(${uid},${emailEnabled},${eventsEnabled},string_to_array(${excludedRetailers.join(",")},','))
      on conflict(user_id) do update set excluded_retailers=excluded.excluded_retailers`);
  } else {
    await tx.execute(sql`insert into pokemon_preferences(user_id,email_enabled) values(${uid},${emailEnabled})
      on conflict(user_id) do nothing`);
  }
}

export function subFields(s: Stripe.Subscription) {
  const item = s.items.data[0];
  const price = item?.price;
  if (
    s.metadata?.app !== pokemonApp ||
    !s.metadata.userId ||
    !price ||
    s.items.data.length !== 1 ||
    item.quantity !== 1 ||
    price.currency !== "usd" ||
    price.recurring?.interval !== "month" ||
    price.recurring.interval_count !== 1
  )
    return null;
  const amount = (price.unit_amount ?? 0) / 100;
  if (!paidLimit(amount)) return null;
  const paid = Number(s.metadata.paid_usd);
  const deferred = paidLimit(paid) > 0 && paid > amount && Number(s.metadata.paid_until) === item.current_period_end;
  return {
    uid: s.metadata.userId,
    customer: typeof s.customer === "string" ? s.customer : s.customer.id,
    usd: deferred ? paid : amount,
    next: deferred ? amount : null,
    until: new Date(item.current_period_end * 1000).toISOString(),
    canceling: !!(s.cancel_at_period_end || s.cancel_at),
  };
}
export async function syncPokemon(s: Stripe.Subscription, created: number) {
  const f = subFields(s);
  if (!f) return;
  await db().transaction(async (tx) => {
    const owner = await tx.execute(sql`select id from users where id=${f.uid} for update`);
    if (!owner.rows.length) return;
    if (s.metadata.setup_count !== undefined) {
      // A previously unseen setup must correspond to the checkout still held for
      // this account. Known subscriptions continue to sync after their claim is gone.
      const expires = Number(s.metadata.setup_expires);
      if (!Number.isSafeInteger(expires)) throw new Error("Invalid setup reference");
      const match = await tx.execute(sql`select 1 from pokemon_subscriptions where id=${s.id} and user_id=${f.uid}
        union all select 1 from pokemon_checkouts where user_id=${f.uid} and usd=${f.usd} and expires_at=to_timestamp(${expires})`);
      if (!match.rows.length) return;
    }
    const applied =
      await tx.execute(sql`insert into pokemon_subscriptions(id,user_id,customer,status,usd,until_at,canceling,next_usd,synced_at)
   values (${s.id},${f.uid},${f.customer},${s.status},${f.usd},${f.until},${f.canceling},${f.next},${created})
   on conflict(id) do update set status=excluded.status,usd=excluded.usd,until_at=excluded.until_at,canceling=excluded.canceling,
    next_usd=excluded.next_usd,synced_at=excluded.synced_at
   where pokemon_subscriptions.user_id=excluded.user_id and pokemon_subscriptions.status not in ('canceled','incomplete_expired')
    and pokemon_subscriptions.synced_at<=excluded.synced_at
    and (excluded.status<>'incomplete' or pokemon_subscriptions.status='incomplete') returning id`);
    if (s.status === "active" && applied.rows.length) await finishCheckout(tx, f.uid, f.usd, s.metadata);
  });
}
export async function pokemonWebhook(e: Stripe.Event) {
  switch (e.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      await syncPokemon(e.data.object, e.created);
      break;
    case "invoice.paid":
    case "invoice.payment_failed": {
      const ref = e.data.object.parent?.subscription_details?.subscription;
      if (!ref) break;
      const id = typeof ref === "string" ? ref : ref.id;
      const end = Math.max(
        0,
        ...e.data.object.lines.data
          .filter((l) => l.parent?.subscription_item_details?.subscription === id && !l.parent.subscription_item_details.proration)
          .map((l) => l.period.end),
      );
      // A failed prorated upgrade must not suspend the existing paid plan.
      // Only a complete recurring line can change the renewal period.
      if (!end) break;
      const paid = e.type === "invoice.paid";
      const meta = e.data.object.parent?.subscription_details?.metadata;
      await db().transaction(async (tx) => {
        const applied = await tx.execute<{
          user_id: string;
          usd: number;
        }>(sql`update pokemon_subscriptions set status=${paid ? "active" : "past_due"},synced_at=${e.created},
   until_at=greatest(until_at,to_timestamp(${paid ? end : 0})),
   usd=case when next_usd is not null and to_timestamp(${paid ? end : 0})>until_at then next_usd else usd end,
   next_usd=case when to_timestamp(${paid ? end : 0})>until_at then null else next_usd end
   where id=${id} and status in ('active','past_due','incomplete') and synced_at<=${e.created}
   and (status<>'incomplete' or user_id=${meta?.app === pokemonApp ? meta.userId : null}) returning user_id,usd`);
        const row = applied.rows[0];
        if (paid && row) {
          if (meta?.setup_count) await finishCheckout(tx, row.user_id, row.usd, meta);
          else await ensurePaidPreferences(tx, row.user_id, meta);
        }
      });
    }
  }
}

/** Resolve only the session pinned to this signed-in user. URL parameters never grant access.
 * Stripe's signed subscription webhooks remain the fallback if the key cannot expand the session. */
export async function confirmCheckout(uid: string) {
  const found = await db().execute<{ session_id: string; usd: number }>(
    sql`select session_id, usd from pokemon_checkouts where user_id=${uid}`,
  );
  const pending = found.rows[0];
  if (!pending) return false;
  const session = await stripe().checkout.sessions.retrieve(pending.session_id, { expand: ["subscription"] });
  const sub = session.subscription;
  // A zero balance alone can also be a trial or a deferred charge. Require
  // Stripe to account for the entire plan price as a discount.
  const fullyDiscounted =
    session.payment_status === "no_payment_required" &&
    (session.allow_promotion_codes === true || session.discounts?.some((discount) => !!discount.promotion_code)) &&
    session.currency === "usd" &&
    session.amount_total === 0 &&
    session.amount_subtotal === pending.usd * 100 &&
    session.total_details?.amount_discount === pending.usd * 100;
  if (
    session.status !== "complete" ||
    (session.payment_status !== "paid" && !fullyDiscounted) ||
    session.mode !== "subscription" ||
    session.metadata?.app !== pokemonApp ||
    session.metadata.userId !== uid ||
    session.client_reference_id !== uid ||
    !sub ||
    typeof sub === "string" ||
    sub.status !== "active"
  )
    return false;
  if (session.metadata.setup_count !== undefined || sub.metadata.setup_count !== undefined) {
    const picked = readSetup(session.metadata, pending.usd);
    if (
      !picked ||
      session.metadata.setup_expires !== sub.metadata.setup_expires ||
      session.metadata.setup_routes !== sub.metadata.setup_routes ||
      !sameSetup(sub.metadata, pending.usd, picked.ids, picked)
    )
      return false;
  }
  const fields = subFields(sub);
  if (
    !fields ||
    fields.uid !== uid ||
    fields.usd !== pending.usd ||
    fields.customer !== (typeof session.customer === "string" ? session.customer : session.customer?.id)
  )
    return false;
  await syncPokemon(sub, Math.floor(Date.now() / 1000));
  return (await membership(uid)).limit > 0;
}

// Checkout creates a separate customer. Never put this customer on users.stripeCustomerId.
export async function checkout(
  user: { id: string; email: string },
  usd: number,
  selection?: Selection,
  requested: Omit<AlertOptions, "emailEnabled" | "nearby"> & { emailEnabled?: boolean; limits?: string; nearby?: VerifiedArea | null } = { caps: {} },
) {
  const plan = plans.find((p) => p.usd === usd);
  if (!plan || !validSelection(usd, selection)) throw new Error("Invalid selection");
  const ids = Array.isArray(selection) ? selection : undefined;
  // Only a new paid account defaults to email. Legacy clients can still pass
  // explicit choices, but a stored dashboard preference always wins.
  const options: AlertOptions = { ...requested, emailEnabled: requested.emailEnabled ?? !!ids };
  const excluded = options.excludedRetailers ?? [];
  const nearby = requested.nearby;
  if (nearby && (!isArea(nearby) || !ids || !allowsLocal(ids, excluded) || !nearby.warehouses.length || !requested.excludedRoutes))
    throw new Error("Invalid local selection");
  if (requested.excludedRoutes !== undefined) {
    if (!ids || !validRoutes(ids, excluded, requested.excludedRoutes, !!nearby)) throw new Error("Invalid alert routes");
    options.excludedRoutes = normalizeRouteExclusions(requested.excludedRoutes);
    options.eventsEnabled = hasEventRoutes(options.excludedRoutes);
  }
  if (
    !validCaps(ids ?? [], options.caps) ||
    (requested.limits !== undefined && (!ids || !decodePriceRule(ids, options.caps, requested.limits))) ||
    !validRetailerSelection(ids ?? [], excluded) ||
    (!ids && (options.emailEnabled || options.eventsEnabled || excluded.length))
  ) throw new Error("Invalid alert options");
  const add = typeof selection === "string" ? selection : undefined;
  const success = base + "/account/pokemon?paid=1" + (add ? "&add=" + encodeURIComponent(add) : "");
  return db().transaction(async (tx) => {
    await tx.execute(sql`select id from users where id=${user.id} for update`);
    const current = await tx.execute(
      sql`select id from pokemon_subscriptions where user_id=${user.id} and status not in ('canceled','incomplete_expired')`,
    );
    if (current.rows.length) return null;
    const [prefs] = (await tx.execute<{ email_enabled: boolean; events_enabled: boolean }>(
      sql`select email_enabled,events_enabled from pokemon_preferences where user_id=${user.id}`,
    )).rows;
    if (prefs && ids) {
      options.emailEnabled = prefs.email_enabled;
      if (options.excludedRoutes === undefined) options.eventsEnabled = prefs.events_enabled;
    }
    const cancel = ids
      ? base +
        "/pokemon/setup?cancelled=1&picks=" +
        ids.join(",") +
        "&plan=" +
        usd +
        (Object.keys(options.caps).length ? "&caps=" + encodeCaps(ids, options.caps) : "") +
        (requested.limits ? "&limits=" + requested.limits : "") +
        (excluded.length ? "&exclude=" + normalizeExclusions(excluded).join(",") : "") +
        (options.excludedRoutes?.length ? "&skip=" + options.excludedRoutes.join(",") : "") +
        (nearby ? "&near=1" : "") +
        (requested.emailEnabled && options.emailEnabled ? "&mail=1" : "") +
        (requested.eventsEnabled && options.eventsEnabled ? "&events=1" : "")
      : base + "/account/pokemon?checkout=cancelled&plan=" + usd + (add ? "&add=" + encodeURIComponent(add) : "");
    const pending = (
      await tx.execute<{ url: string; session_id: string; usd: number; nearby: VerifiedArea | null }>(
        sql`select * from pokemon_checkouts where user_id=${user.id} and expires_at>now()`,
      )
    ).rows[0];
    let expires = Math.floor(Date.now() / 1000) + 2100;
    if (pending) {
      const session = await stripe().checkout.sessions.retrieve(pending.session_id);
      if (session.metadata?.app !== pokemonApp || session.metadata.userId !== user.id || session.client_reference_id !== user.id)
        throw new Error("Unrelated checkout");
      if (session.status === "complete") return success;
      // Replacing a checkout in the same second must still give it a distinct
      // expiry, so a delayed signed event cannot claim the replacement.
      if (session.metadata.setup_expires) expires = Math.max(expires, session.expires_at + 1);
      if (session.status === "open") {
        const same = ids
          ? sameSetup(session.metadata, usd, ids, options)
          : session.metadata.setup_count === undefined && (session.metadata.product || "") === (add || "");
        // Replace stale checkout pages that lack the current quota or code entry.
        if (
          pending.usd === usd &&
          session.metadata.setup_limit === String(plan.limit) &&
          session.allow_promotion_codes === true &&
          session.payment_method_collection === "if_required" &&
          (!requested.limits || session.cancel_url === cancel) &&
          sameArea(pending.nearby, nearby) && same
        ) return pending.url;
        await stripe().checkout.sessions.expire(pending.session_id);
      }
    }
    const metadata = { app: pokemonApp, userId: user.id, setup_limit: String(plan.limit), ...(ids ? setupMetadata(ids, expires, options) : { setup_default_email: "1" }) };
    const session = await stripe().checkout.sessions.create({
      mode: "subscription",
      allow_promotion_codes: true,
      payment_method_collection: "if_required",
      client_reference_id: user.id,
      customer_email: user.email,
      metadata: ids ? metadata : { ...metadata, product: add || "" },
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
              name: "RestockWire Pokémon TCG alerts",
              description: plan.limit + " products · " + (excluded.length ? "Selected" : "All monitored") + " US retailers · Pokémon only",
            },
          },
        },
      ],
      custom_text: {
        submit: {
          message: ids
            ? "Renews monthly. " + ids.length + (ids.length === 1 ? " product" : " products") +
              " saved after payment. " + (options.emailEnabled ? "Email alerts on." : "Email alerts off.") +
              (options.eventsEnabled ? " Includes supported release alerts." : "")
            : "Renews monthly. Manage products and notifications in My alerts.",
        },
      },
      branding_settings: {
        display_name: "RestockWire",
        background_color: "#f5f5f7",
        button_color: "#0071e3",
        border_style: "rounded",
      },
      success_url: success,
      cancel_url: cancel,
      expires_at: expires,
    });
    if (!session.url) throw new Error("No checkout URL");
    if (ids && session.expires_at !== expires) {
      await stripe().checkout.sessions.expire(session.id);
      throw new Error("Invalid setup expiry");
    }
    await tx.execute(sql`insert into pokemon_checkouts(user_id,session_id,url,expires_at,usd,nearby) values(${user.id},${session.id},${session.url},to_timestamp(${session.expires_at}),${usd},${nearby ? JSON.stringify(nearby) : null}::jsonb)
  on conflict(user_id) do update set session_id=excluded.session_id,url=excluded.url,expires_at=excluded.expires_at,usd=excluded.usd,nearby=excluded.nearby`);
    return session.url;
  });
}
export async function updatePlan(uid: string, sub: Membership, action: "cancel" | "resume" | "change", usd?: number) {
  const client = stripe();
  if (action === "cancel") {
    // A renewal may already be set to a lower price. Keep the paid-through
    // entitlement and never create prorations when stopping renewal.
    const updated = await client.subscriptions.update(sub.id, { cancel_at_period_end: true, proration_behavior: "none" });
    await syncPokemon(updated, Math.floor(Date.now() / 1000));
    return;
  }
  const remote = await client.subscriptions.retrieve(sub.id);
  const current = subFields(remote);
  if (
    !current ||
    current.uid !== uid ||
    current.customer !== sub.customer ||
    current.usd !== sub.usd ||
    current.next !== sub.next_usd ||
    new Date(current.until).getTime() !== sub.until_at.getTime()
  )
    throw new Error("Refresh required");
  const item = remote.items.data[0];
  let params: Stripe.SubscriptionUpdateParams;
  if (action === "change") {
    if (!usd || !isPrice(usd) || !allowance(sub) || current.canceling || remote.status !== "active")
      throw new Error("Invalid change");
    if (usd === (current.next ?? current.usd)) return;
    const up = usd > current.usd;
    const product = typeof item.price.product === "string" ? item.price.product : item.price.product.id;
    // A two-step upgrade could silently remove a scheduled downgrade if the card
    // is declined. Ask for a separate, explicit "Keep plan" confirmation first.
    if (up && current.next) throw new Error("Scheduled downgrade");
    params = {
      items: [{ id: item.id, price_data: { currency: "usd", product, unit_amount: usd * 100, recurring: { interval: "month" } } }],
      proration_behavior: up ? "always_invoice" : "none",
      payment_behavior: "error_if_incomplete",
      metadata:
        usd < current.usd
          ? { paid_usd: String(current.usd), paid_until: String(item.current_period_end) }
          : { paid_usd: "", paid_until: "" },
    };
  } else {
    if (!current.canceling) return;
    params = { ...(remote.cancel_at_period_end ? { cancel_at_period_end: false } : { cancel_at: "" }), proration_behavior: "none" };
  }
  const updated = await client.subscriptions.update(
    sub.id,
    params,
    action === "change" ? { idempotencyKey: ["pk-change", sub.id, item.price.id, usd].join("-") } : undefined,
  );

  await syncPokemon(updated, Math.floor(Date.now() / 1000));
}

let portalConfig: string | undefined;
export async function pokemonPortal(customer: string) {
  const portal = stripe().billingPortal;
  const back = base + "/account/pokemon";
  if (!portalConfig) {
    const existing = (await portal.configurations.list({ limit: 100 })).data.find(
      (c) => c.active && c.metadata?.app === pokemonApp,
    );
    portalConfig =
      existing?.id ??
      (
        await portal.configurations.create({
          metadata: { app: pokemonApp },
          default_return_url: back,
          business_profile: {
            headline: "RestockWire Pokémon alerts",
            privacy_policy_url: base + "/privacy",
            terms_of_service_url: base + "/terms",
          },
          features: {
            invoice_history: { enabled: true },
            payment_method_update: { enabled: true },
            subscription_cancel: { enabled: true, mode: "at_period_end" },
            subscription_update: { enabled: false },
          },
        })
      ).id;
  }
  return (await portal.sessions.create({ customer, configuration: portalConfig, return_url: back })).url;
}
