import { PendingLink as Link } from "@/components/ui/PendingLink";
import { StockIcon } from "@/components/stock/StockIcon";
import { localTimeline, type HistorySnapshot } from "@/lib/pokemon/history";
import {
  type Warehouse,
  type CostcoPage,
  regions,
  warehouses,
  costcoPath,
  bundles,
} from "@/lib/pokemon/costcoDirectory";
import { warehouseNeighbors, warehouseZip } from "@/lib/pokemon/warehouseNeighbors";
import { warehouseItem, type WarehouseReading } from "@/lib/pokemon/costcoReadings";
import { help } from "@/lib/pokemon/pages";
import { Stamp } from "./History";

const status = { INSTOCK: "In stock", LOWSTOCK: "Low stock", NOSTOCK: "Out of stock", UNKNOWN: "Tracking" };
const byId = new Map(warehouses.map((w) => [w.id, w]));
const tins = bundles.find((b) => b.sku === warehouseItem)!;
const link = "inline-flex items-center min-h-10 text-sm font-medium text-accent hover:underline";
function shop(w: Warehouse) {
  return costcoPath(w, "in-store", tins);
}
export function LocalHistory({
  page,
  data,
  local,
}: {
  page: CostcoPage;
  data: HistorySnapshot;
  local: Map<string, WarehouseReading>;
}) {
  const { site, geo } = page;
  const area = site ? regions.get(site.regionPath) : geo;
  if (!area) return null;
  const nearby = site ? warehouseNeighbors(site) : [];
  const selected = site ? [site] : area.sites;
  const stockCount = area.sites.filter((w) => ["LOWSTOCK", "INSTOCK"].includes(local.get(w.id)?.status ?? "")).length;
  const known = area.sites.some((w) => local.get(w.id) && local.get(w.id)?.status !== "UNKNOWN");
  const lastCheck = selected.reduce((latest, w) => {
    const at = local.get(w.id)?.checkedAt;
    return at ? Math.max(latest, Date.parse(at)) : latest;
  }, 0);
  const rows = data
    ? localTimeline(
        data.local,
        selected.map((w) => w.id),
        data.asOf,
      )
    : [];
  const returns = rows.filter((r) => r.restocked);
  const recent = site ? rows : returns;
  const latest = site ? returns[0] : undefined;
  return (
    <section className="pane space-y-3 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <StockIcon name="pin" className="text-accent" />
          Ascended Heroes Mini Tins · {warehouseItem}
        </h2>
        <Link className={link} href={help + "/costco-before-you-drive"}>
          Before you drive →
        </Link>
      </div>
      <p className="text-sm font-medium">
        {area.name} ·{" "}
        {known ? stockCount + " of " + area.sites.length + " locations reporting stock" : "Tracking local stock"}
        {site && warehouseZip(site) ? " · ZIP " + warehouseZip(site) : ""}
      </p>
      {!site && lastCheck > 0 && (
        <p className="text-xs text-ink-2">Latest warehouse check · <Stamp time={lastCheck} /> · Reports may lag.</p>
      )}
      {!!nearby.length && (
        <>
          <div className="grid gap-2 md:grid-cols-3">
            {nearby.map(({ site: w, miles }) => {
              const r = local.get(w.id);
              const state = r?.status ?? "UNKNOWN";
              return (
                <Link
                  prefetch={false}
                  href={shop(w)}
                  key={w.id}
                  className="space-y-1 rounded-xl bg-[var(--fill-1)] p-3 text-sm hover:ring-1 hover:ring-accent"
                >
                  <div className="flex flex-wrap justify-between gap-1">
                    <strong>{w.label} →</strong>
                    <span className="text-xs text-ink-2">
                      {miles !== null ? "~" + miles + " mi" : (warehouseZip(w) ?? "Same city")}
                    </span>
                  </div>
                  <p className={state === "INSTOCK" || state === "LOWSTOCK" ? "font-semibold text-ok" : "text-ink-2"}>
                    {status[state]} · {w.type}
                  </p>
                  {r?.checkedAt && (
                    <p className="text-xs text-ink-2">
                      <Stamp time={Date.parse(r.checkedAt)} />
                    </p>
                  )}
                </Link>
              );
            })}
          </div>
          <p className="text-xs text-ink-2">
            Nearby locations · Approximate straight-line miles between ZIP areas. Call before traveling.
          </p>
        </>
      )}
      <div className="border-t border-line pt-3">
        <h3 className="font-semibold">
          {site ? "Warehouse #" + site.id + " history" : area.name + " warehouse restocks"}
        </h3>
        {data ? (
          <p className="mt-1 text-xs text-ink-2">
            {returns.length} confirmed {returns.length === 1 ? "return" : "returns"} since <Stamp time={data.since} />
            {latest && (
              <>
                {" "}
                · Last return <Stamp time={Date.parse(latest.checked_at)} />
              </>
            )}
          </p>
        ) : (
          <p className="text-sm text-ink-2">No in-store restock on record.</p>
        )}
        {recent.length > 0 && (
          <ul className="mt-2 divide-y divide-line">
            {recent.slice(0, 4).map((r) => {
              const w = byId.get(r.warehouse)!;
              return (
                <li
                  key={r.warehouse + r.checked_at}
                  className="flex flex-wrap items-center justify-between gap-1 py-1.5 text-sm"
                >
                  <span>
                    {!site && (
                      <Link href={shop(w)} className="font-medium text-accent">
                        {w.label} →{" "}
                      </Link>
                    )}
                    {r.restocked ? "Returned · " : ""}
                    {status[r.status]}
                  </span>
                  <span className="text-xs text-ink-2">
                    <Stamp time={Date.parse(r.checked_at)} />
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-2 text-xs text-ink-2">
          RestockWire counts a return when an out-of-stock report changes to in stock or low stock. The first reading
          sets a baseline.
        </p>
      </div>
      {site && (
        <div className="flex flex-wrap gap-x-5">
          <Link className={link} href={site.regionPath}>
            All {site.region} locations →
          </Link>
          <Link className={link} href={site.cityPath}>
            Browse {site.city} →
          </Link>
        </div>
      )}
    </section>
  );
}
