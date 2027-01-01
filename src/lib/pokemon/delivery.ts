import { sql } from "drizzle-orm";
import { db } from "../db";
import { enabledSubscriptionsForUser, sendPushToRows } from "../push/server";
import { retailers } from "./catalog";
import { alertRoutes } from "./alertRoutes";
import { retailerListing } from "./destination";
import { localListing } from "./local";
import { resolveWarehouseJob } from "./warehouseAlerts";
import { resolveEventJob } from "./eventStore";
import { eventMessage, walmartEventSku } from "./events";
import { amazonSellerTip, PokemonMailError, sendPokemonAlertEmail, sendPokemonEventEmail } from "./email";
import { covered } from "./store";
import { listedPrice } from "./prices";

const channels = {
  push: { attempts: sql`attempts`, retry: sql`retry_at`, sent: sql`push_sent_at`, limit: 30 },
  email: { attempts: sql`email_attempts`, retry: sql`email_retry_at`, sent: sql`email_sent_at`, limit: 5 },
};
type Channel = keyof typeof channels;
type Job = { id: string; user_id: string; listing: string; event_id: string | null; warehouse_id: string | null };
type Outcome = "sent" | "skip" | "retry";
let emailPauseUntil = 0;

async function deliver(channel: Channel, job: Job): Promise<Outcome> {
  const listing = retailerListing(job.listing);
  if (!listing) return "skip";
  const mail = channel === "email";
  const devices = mail ? [] : await enabledSubscriptionsForUser(job.user_id);
  if (!mail && !devices.length) return "skip";

  if (job.warehouse_id !== null) {
    if (job.event_id !== null || listing.key !== localListing.key) return "skip";
    const item = await resolveWarehouseJob({ ...job, warehouse_id: job.warehouse_id }, mail);
    if (!item) return "skip";
    if (mail) {
      if (!item.email) return "skip";
      await sendPokemonEventEmail(item.email, item.message, String(job.id));
      return "sent";
    }
    const ttlSec = Math.min(30, Math.floor((item.appeared.getTime() + 60000 - Date.now()) / 1000));
    if (ttlSec <= 0) return "skip";
    const response = await sendPushToRows(devices, {
      v: 1, kind: "restock", title: item.message.title, body: item.message.body + " · Call ahead",
      url: item.path, tag: "pk-store-" + job.id, at: item.appeared.toISOString(),
    }, { ttlSec, source: "poller" });
    return response.sent ? "sent" : "retry";
  }

  if (job.event_id !== null) {
    const item = await resolveEventJob(job.id, mail);
    if (!item || item.event.listing !== listing.key) return "skip";
    // Both transports accept only member-selectable retail events. Operational
    // status and recovery notes must never become a message or a fallback.
    if (!alertRoutes.some(route => route !== "shipping" && route === item.event.kind)) return "skip";
    const message = eventMessage(item.event, item.phase);
    if (mail) {
      if (!item.email) return "skip";
      await sendPokemonEventEmail(item.email, message, String(job.id));
      return "sent";
    }
    const queue = item.event.kind === "queue" && listing.store === "walmart";
    const until = queue || item.phase === "scheduled" ? item.event.startsAt : item.event.endsAt;
    const cutoff = listing.store === "costco" ? item.event.checkedAt + 60000 : item.appeared.getTime() + 120000;
    const ttlSec = Math.min(90, Math.floor((Math.min(until ?? Infinity, cutoff) - Date.now()) / 1000));
    if (ttlSec <= 0) return "skip";
    const response = await sendPushToRows(devices, {
      v: 1, kind: "restock", title: message.title, body: message.body,
      url: "/api/pokemon/go?listing=" + encodeURIComponent(listing.key) +
        (queue ? "&queue=" + walmartEventSku(item.event) : item.event.kind === "drawing" ? "&drawing=1" : ""),
      tag: "pk-event-" + job.id, at: item.appeared.toISOString(),
    }, { ttlSec, source: "poller" });
    return response.sent ? "sent" : "retry";
  }

  // Recheck consent, entitlement, price and the exact restock immediately before
  // every attempt, even on a retry. Never consult the Apple email preference.
  const result = await db().execute<{ price: number | null; appeared: string; email: string | null }>(sql`
    select s.price, j.appeared, ${mail ? sql`u.email` : sql`null`} as email
    from pokemon_deliveries j
    join pokemon_stock s on s.listing=j.listing
    join (${covered}) c on c.user_id=j.user_id and c.product=${listing.product.id}
    ${mail ? sql`join users u on u.id=j.user_id and c.email_enabled` : sql``}
    where j.event_id is null and j.warehouse_id is null and 'shipping'<>all(c.excluded_routes) and not exists (select 1 from pokemon_retail_events e
      where e.listing=j.listing and e.source<>'costco' and e.kind in ('drawing','queue') and e.confirmed and e.valid_until>now())
      and j.id=${job.id} and j.user_id=${job.user_id} and j.listing=${listing.key} and ${listing.store}<>all(c.excluded_retailers)
      and j.sent_at is null and j.${channels[channel].sent} is null and j.${channels[channel].attempts}<3
      and j.appeared>now()-interval '1 minute' and
        ((j.price_from is null and s.last_restock=j.appeared) or
          (j.price_from is not null and s.price_changed_at=j.appeared and s.stable_price=s.price and c.max_price_cents<j.price_from))
      and s.state='available' and s.candidate=s.state and s.streak=2
      and s.checked_at>=j.appeared and s.checked_at>now()-interval '20 seconds'
      -- A newer eligible job supersedes a retry for the same listing.
      and not exists (select 1 from pokemon_deliveries newer
        where newer.user_id=j.user_id and newer.listing=j.listing and newer.event_id is null and newer.warehouse_id is null
          and newer.appeared>j.appeared)
      -- Only count accepted notifications. Push + email for the same job
      -- share a budget. Queue retries, skips and other products do not count.
      and not exists (
        select 1 from pokemon_deliveries prior
        where prior.user_id=j.user_id and prior.listing=j.listing and prior.id<>j.id
          and prior.event_id is null and prior.warehouse_id is null and prior.appeared>now()-interval '25 hours'
          and greatest(prior.push_sent_at,prior.email_sent_at)>now()-interval '24 hours'
        having count(*)>=3 or max(greatest(prior.push_sent_at,prior.email_sent_at))>now()-interval '30 minutes')
      and ((s.price>0 and s.price=s.stable_price and (c.max_price_cents is null or s.price<=c.max_price_cents))
        or (${listing.store === "costco"}::boolean and s.price is null and j.price_from is null and c.max_price_cents is null))
    limit 1`);
  const row = result.rows[0];
  if (!row) return "skip";
  if (mail) {
    if (!row.email) return "skip";
    await sendPokemonAlertEmail(row.email, listing, row.price, String(job.id));
    return "sent";
  }
  const appeared = new Date(row.appeared);
  const ttlSec = Math.min(30, Math.floor((appeared.getTime() + 60000 - Date.now()) / 1000));
  if (ttlSec <= 0) return "skip";
  // Costco reports stock without a price. Name the dated listing price as such.
  const listed = row.price == null && listing.store === "costco" ? listedPrice(listing.product.id) : undefined;
  const delivered = await sendPushToRows(
    devices,
    {
      v: 1,
      kind: "restock",
      title: listing.product.title + (listing.variant ? " · " + listing.variant : ""),
      body: retailers[listing.store] +
        (row.price == null ? (listed ? " · Last listed at " + listed : "") : " · $" + (row.price / 100).toFixed(2)) + " · Available online" +
        (listing.store === "amazon" ? ". " + amazonSellerTip : ""),
      url: "/api/pokemon/go?listing=" + encodeURIComponent(listing.key),
      tag: "pk-" + job.id,
      at: appeared.toISOString(),
    },
    { ttlSec, source: "poller" },
  );
  return delivered.sent ? "sent" : "retry";
}

// The singleton worker runs independent loops. A slow or throttled mail API
// must not hold up Web Push. Claim jobs before I/O and persist each result
// separately so a retry never repeats a channel that already succeeded.
export async function dispatchPokemon(channel: Channel) {
  const mail = channel === "email";
  if (mail && Date.now() < emailPauseUntil) return;
  if (mail) emailPauseUntil = 0;
  const { attempts, retry, sent, limit } = channels[channel];
  const other = channels[mail ? "push" : "email"];
  const jobs = await db().execute<Job>(sql`
    with ready as (
      select j.id from pokemon_deliveries j left join pokemon_stock s on s.listing=j.listing
      left join pokemon_preferences p on p.user_id=j.user_id
      where j.sent_at is null and j.${sent} is null and j.${attempts}<3 and j.${retry}<=now()
        and split_part(j.listing,'-',1)<>all(coalesce(p.excluded_retailers,'{}'::text[]))
        and ((j.warehouse_id is not null and (p.nearby->'warehouses') ? j.warehouse_id) or
          (j.warehouse_id is null and j.event_id is null and 'shipping'<>all(coalesce(p.excluded_routes,'{}'::text[]))) or
          (j.event_id is not null and p.events_enabled and exists (
            select 1 from pokemon_retail_events e where e.id=j.event_id and e.kind<>all(p.excluded_routes))))
        and j.appeared>now()-interval '2 minutes'
        and (j.warehouse_id is not null or j.event_id is not null or (((j.price_from is null and s.last_restock=j.appeared)
          or (j.price_from is not null and s.price_changed_at=j.appeared)) and s.state='available'
          and s.streak=2 and s.candidate=s.state and s.checked_at>now()-interval '20 seconds'))
      order by j.id limit ${limit} for update of j skip locked)
    update pokemon_deliveries j set ${retry}=now()+interval '60 seconds'
    from ready where j.id=ready.id returning j.id,j.user_id,j.listing,j.event_id,j.warehouse_id`);

  let failures = 0;
  async function processJob(job: Job) {
    const outcome = await deliver(channel, job).catch((error): Outcome => {
      if (mail && error instanceof PokemonMailError && error.retryAfterSec)
        emailPauseUntil = Math.max(emailPauseUntil, Date.now() + error.retryAfterSec * 1000);
      return "retry";
    });
    if (outcome === "retry") failures++;
    const delay = mail ? Math.max(20, Math.ceil((emailPauseUntil - Date.now()) / 1000)) : 20;
    // sent_at is the legacy queue completion marker. Only the per-channel
    // timestamps mean that a provider actually accepted that notification.
    await db().execute(sql`
      update pokemon_deliveries set
        ${attempts}=case when ${outcome === "skip"} then 3 else least(3,${attempts}+1) end,
        ${sent}=case when ${outcome === "sent"} then now() else ${sent} end,
        ${retry}=now()+${delay}*interval '1 second',
        sent_at=case when (${outcome !== "retry"} or ${attempts}>=2)
          and (${other.sent} is not null or ${other.attempts}>=3) then now() else sent_at end
      where id=${job.id} and ${sent} is null and sent_at is null`);
  }
  for (let i = 0; i < jobs.rows.length; i += 5) {
    await Promise.all(jobs.rows.slice(i, i + 5).map(processJob));
  }
  if (failures && process.env.NODE_ENV === "production") console.warn("Pokémon delivery attempts failed", channel, failures);
}
