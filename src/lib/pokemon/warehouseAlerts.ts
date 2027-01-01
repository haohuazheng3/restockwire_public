import { sql } from "drizzle-orm";
import { db } from "../db";
import { costcoPath, warehouses } from "./costcoDirectory";
import { base } from "./catalog";
import { localListing, localProduct, warehouseItem } from "./local";
import { covered } from "./store";
import { listedPrice } from "./prices";

const localSites = new Map(warehouses.filter(w => w.type === "Warehouse").map(w => [w.id, w]));

// Require both a fresh snapshot and an out-to-in history entry. Neither an
// unknown status nor a replay of a historical report can authorize a send.
const verified = sql`
  h.restocked and h.status in ('LOWSTOCK','INSTOCK')
  and h.checked_at between now()-interval '1 minute' and now()
  and s.value->>'warehouse'=h.warehouse and s.value->>'sku'=${warehouseItem}
  and s.value->>'status'=h.status and (s.value->>'checkedAt')::timestamptz=h.checked_at
  and c.product=${localProduct} and c.created_at<=h.checked_at and c.max_price_cents is null
  and 'costco'<>all(c.excluded_retailers) and (c.nearby->'warehouses') ? h.warehouse`;
const current = sql`join poller_state s on s.key=('pokemon:costco:warehouse:2007495:' || h.warehouse)`;
const budget = sql`not exists (
  select 1 from pokemon_deliveries prior where prior.user_id=c.user_id and prior.warehouse_id is not null
    and prior.appeared<h.checked_at and prior.appeared>now()-interval '25 hours'
    and greatest(prior.push_sent_at,prior.email_sent_at)>now()-interval '24 hours'
  having count(*)>=3 or max(greatest(prior.push_sent_at,prior.email_sent_at))>now()-interval '30 minutes')`;

export async function enqueueWarehouse(id: string, at: number) {
  if (!localSites.has(id) || !Number.isSafeInteger(at) || at > Date.now() || Date.now() - at >= 60000) return false;
  const jobs = await db().execute(sql`
    insert into pokemon_deliveries(user_id, listing, warehouse_id, appeared, email_attempts)
    select c.user_id,${localListing.key},h.warehouse,h.checked_at,case when c.email_enabled then 0 else 3 end
    from pokemon_warehouse_history h ${current} cross join (${covered}) c
    where h.warehouse=${id} and h.checked_at=${new Date(at).toISOString()} and ${verified} and ${budget}
      and not exists (select 1 from pokemon_deliveries active where active.user_id=c.user_id and
        active.warehouse_id is not null and active.appeared>=now()-interval '1 minute' and active.sent_at is null)
    on conflict do nothing returning id`);
  return jobs.rows.length > 0;
}

export async function resolveWarehouseJob(job: { id: string; user_id: string; warehouse_id: string }, email: boolean) {
  const site = localSites.get(job.warehouse_id);
  if (!site) return;
  const result = await db().execute<{ email: string | null; appeared: string; status: string }>(sql`
    select ${email ? sql`u.email` : sql`null`} as email, j.appeared, h.status
    from pokemon_deliveries j
    join pokemon_warehouse_history h on h.warehouse=j.warehouse_id and h.checked_at=j.appeared
    ${current} join (${covered}) c on c.user_id=j.user_id
    ${email ? sql`join users u on u.id=c.user_id` : sql``}
    where j.id=${job.id} and j.user_id=${job.user_id} and j.listing=${localListing.key}
      and j.warehouse_id=${site.id} and j.event_id is null and j.sent_at is null
      and ${email ? sql`c.email_enabled and j.email_sent_at is null and j.email_attempts<3` : sql`j.push_sent_at is null and j.attempts<3`}
      and ${verified} and ${budget} limit 1`);
  const row = result.rows[0];
  if (!row) return;
  const path = costcoPath(site, "in-store", localListing);
  const online = listedPrice(localProduct);
  return {
    appeared: new Date(row.appeared), email: row.email, path,
    message: {
      title: "In store · " + localListing.product.title,
      body: "Costco " + site.label + " · " + (row.status === "LOWSTOCK" ? "Low stock" : "In stock") + " · Item " + warehouseItem +
        (online ? " · " + online + " at Costco.com" : ""),
      note: "In-person purchase only. The warehouse price can differ from Costco.com. Stock can lag. Call the warehouse before you go.",
      link: base + path, action: "Check this warehouse",
    },
  };
}
