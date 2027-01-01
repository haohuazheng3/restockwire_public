import { buyerUrl } from "@/lib/pokemon/buying";
import { CheckClock } from "./StockRefresh";
import { PublicView } from "./PublicView";
import { offerHistory, offerTimeline, inventory, warehouseReadings, history } from "@/lib/pokemon/publicRead";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { recentCostcoQueues, type MarketData, type Timeline } from "@/lib/pokemon/offerHistory";
import { MarketIndex, OfferDetails } from "./OfferHistory";
import { PublicDelay } from "@/components/pokemon/PublicDelay";
import { JsonLd } from "@/components/seo/JsonLd";
import { Faq } from "@/components/seo/Faq";
import { StockIcon } from "@/components/stock/StockIcon";
import { CostcoFinder } from "@/components/pokemon/CostcoFinder";
import { base, type Listing } from "@/lib/pokemon/catalog";
import { details } from "@/lib/pokemon/details";
import { setupEntry } from "@/lib/pokemon/entry";

import type { Stock } from "@/lib/pokemon/signals";
import { warehouseItem, type WarehouseReading } from "@/lib/pokemon/costcoReadings";
import {
  bundles,
  regions,
  cities,
  warehouses,
  methods,
  methodLabels,
  shortNames,
  costcoRoot,
  directoryPath,
  costcoPath,
  resolveCostco,
  heading,
  type CostcoPage,
  type Method,
  type Warehouse,
} from "@/lib/pokemon/costcoDirectory";
import { type HistorySnapshot } from "@/lib/pokemon/history";
import { warehouseNeighbors, warehouseZip } from "@/lib/pokemon/warehouseNeighbors";
import { priceGuide, priceGuidePath } from "@/lib/pokemon/prices";
import { LocalHistory } from "./LocalHistory";
import { HistoryCard } from "./History";
import { fastSeconds, publicDelayMinutes, publicSeconds } from "@/lib/pokemon/guides";
import { TierNote } from "@/components/site/TierNote";
import { publicNow } from "@/lib/pokemon/publicCycle";
import { publicListing } from "./publicListing";

const icons = { online: "shop", "in-store": "storefront", queue: "time" } as const;
const labels = { INSTOCK: "In stock", LOWSTOCK: "Low stock", NOSTOCK: "Out of stock", UNKNOWN: "Tracking" };
const tone = (known?: string) =>
  known === "INSTOCK" || known === "LOWSTOCK" ? "text-ok" : !known ? "text-ink-2" : known === "UNKNOWN" ? "text-ink-2" : "text-ink";
const bundleName = (l: Listing) => shortNames[l.sku] ?? l.product.title;
const linkStyle = "inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-accent hover:underline";
const tile =
  "group flex min-h-14 items-center justify-between gap-2 rounded-2xl border border-line px-4 py-3 text-sm font-semibold hover:border-accent hover:bg-accent/5";
const arrow = (
  <span className="shrink-0 text-lg text-accent" aria-hidden>
    →
  </span>
);
const locations = warehouses.map((w) => [w.label, w.region, w.path] as [string, string, string]);
function Checked({ at, item, warehouse }: { at?: string | null; item?: string; warehouse?: string }) {
  return at ? <CheckClock className="block text-xs font-normal tabular-nums text-ink-2" label="Checked "
    at={Date.parse(at)} item={item} warehouse={warehouse} /> : null;
}
function Finder({ suffix }: { suffix?: string }) {
  return <CostcoFinder locations={locations} suffix={suffix} />;
}
export function CostcoNav({ item, directory = false }: { item?: Listing; directory?: boolean }) {
  return (
    <nav aria-label="Costco shopping options" className="grid grid-cols-2 gap-2 py-2 sm:grid-cols-4">
      {methods.map((m) => (
        <Link key={m} href={costcoPath(undefined, m, item)} className={tile + " !justify-start !px-3"}>
          <StockIcon name={icons[m]} className="text-accent" />
          {methodLabels[m]}
        </Link>
      ))}
      <Link href={directory ? costcoRoot : directoryPath} className={tile + " !justify-start !px-3"}>
        <StockIcon name={directory ? "cards" : "pin"} className="text-accent" />
        {directory ? "All bundles" : "Find a warehouse"}
      </Link>
    </nav>
  );
}

function LocalStatus({ row, id }: { row?: WarehouseReading; id: string }) {
  return (
    <div className="space-y-1">
      <span className={"text-sm font-semibold " + tone(row?.status)}>{labels[row?.status ?? "UNKNOWN"]}</span>
      <Checked at={row?.checkedAt} warehouse={id} />
    </div>
  );
}
function SiteList({ sites, local }: { sites: Warehouse[]; local: Map<string, WarehouseReading> }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {sites.map((w) => (
        <Link prefetch={false} key={w.id} href={w.path} className={tile}>
          <div className="space-y-1">
            <span className="block text-base">{w.label}</span>
            <span className="block text-xs font-medium text-ink-2">
              {w.type} · Item {warehouseItem}
            </span>
            <LocalStatus id={w.id} row={local.get(w.id)} />
          </div>
          {arrow}
        </Link>
      ))}
    </div>
  );
}
type Geo = NonNullable<CostcoPage["geo"]>;
function Directory({ geo, local, archive, online, market }: {
  archive: HistorySnapshot; geo: Geo; local: Map<string, WarehouseReading>; online: Map<string, Stock>; market:MarketData;
}) {
  const root = geo.kind === "directory";
  const entries = root ? [...regions.values()] : [...cities.values()].filter((c) => c.sites[0].regionPath === geo.path);
  const stock = geo.sites.filter((w) => ["INSTOCK", "LOWSTOCK"].includes(local.get(w.id)?.status ?? ""));
  return (
    <>
      <section className="pane space-y-4 p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-accent">
          <StockIcon name="pin" />
          Costco US · {geo.sites.length} {geo.sites.length === 1 ? "location" : "locations"}
        </div>
        <h1 className="display text-3xl text-balance sm:text-5xl">{heading({ path: geo.path, geo })}</h1>
        <p className="text-base font-semibold" data-pokemon-verdict="">{stock.length ? stock.length+" locations reported stock" : "No confirmed in-store offers"} · Item {warehouseItem}</p>
        <TierNote seconds={fastSeconds} stacked />
        <div>
          <Link className="btn btn-primary btn-sm" href={setupEntry(bundles.find((l) => l.sku === warehouseItem)!.path)! + "&near=1&step=2"}>
            <StockIcon name="bell" /> Set nearby alert · Item {warehouseItem}
          </Link>
        </div>
        {root && <Finder />}
        <p className="text-sm text-ink-2">
          Local checks cover{" "}
          <Link className="font-semibold text-accent hover:underline" href={costcoRoot + "/in-store/" + warehouseItem}>
            Ascended Heroes Mini Tins · {warehouseItem}
          </Link>
          . Check all five bundles for US delivery.
        </p>
        <CostcoNav directory={root} />
      </section>
      {stock.length > 0 && (
        <section className="pane space-y-3 p-5">
          <h2 className="text-lg font-semibold">Ascended Heroes · Reported in stock</h2>
          <p className="text-sm text-ink-2">
            Confirm with the location before traveling. Stock reports can be delayed.
          </p>
          <SiteList sites={stock} local={local} />
        </section>
      )}
      <LocalHistory page={{path:geo.path,geo}} data={archive} local={local} />
      {geo.kind !== "city" && (
        <section className="pane space-y-3 p-5">
          <h2 className="text-xl font-semibold">
            {root ? "Browse by state or territory" : "Cities and areas in " + geo.name}
          </h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {entries.map((g) => (
              <Link key={g.path} prefetch={false} href={g.path} className={tile}>
                {g.name}
                <span className="flex items-center gap-2">
                  <span className="text-xs font-medium text-ink-2">{g.sites.length}</span>
                  {arrow}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
      {!root && (
        <section className="pane space-y-3 p-5">
          <h2 className="text-xl font-semibold">{geo.name} locations</h2>
          <p className="text-sm text-ink-2">
            Choose a location for its five item guides. Some locations are specialty centers. Product selection varies.
          </p>
          <SiteList sites={geo.sites} local={local} />
        </section>
      )}
      <section className="pane space-y-2 p-5">
        <h2 className="text-lg font-semibold">Costco.com · US delivery</h2>
        <p className="text-xs text-ink-2">Separate from warehouse stock. Check your ZIP and price at Costco.</p>
        <Link href={buyerUrl("costco-restock-alerts")} className={linkStyle}>Compare Costco warehouse, shipping and queue alerts →</Link>
        <ul className="divide-y divide-line">
          {bundles.map((l) => {
            const r = answer("online", l, undefined, undefined, online);
            return (
              <li key={l.key}>
                <Link href={costcoPath(undefined, "online", l)} className="flex flex-wrap items-center justify-between gap-1 py-2 text-sm hover:text-accent">
                  <span className="font-medium">{bundleName(l)} · {l.sku} →</span>
                  <span className={tone(r.state)}>{r.label}<Checked at={r.at} item={l.key} /></span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
      <MarketIndex items={bundles} market={market} alertHref={setupEntry(geo.path)!}/>
      <HistoryCard data={archive} items={bundles} context="Costco US delivery" />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: heading({ geo, path: geo.path }),
          itemListElement: (geo.kind === "city"
            ? geo.sites.map((w) => ({ name: w.label, path: w.path }))
            : entries
          ).map((g, i) => ({ "@type": "ListItem", position: i + 1, name: g.name, url: base + g.path })),
        }}
      />
    </>
  );
}

type Answer = { label: string; note: string; at?: string | null; state?: WarehouseReading["status"] };
function answer(
  m: Method,
  l: Listing,
  site: Warehouse | undefined,
  local: WarehouseReading | undefined,
  stock: Map<string, Stock>,
): Answer {
  if (m === "queue")
    return {
      label: "Tracking queue",
      note: "Only Costco can verify entry. An online waiting room does not reserve an item or confirm local stock.",
    };
  if (m === "in-store") {
    if (l.sku !== warehouseItem)
      return {
        label: "Not tracked in stores",
        note:
          "Ask " +
          (site ? "location #" + site.id : "your warehouse") +
          " for item " +
          l.sku +
          ". Its online listing does not establish local availability.",
      };
    if (!site)
      return {
        label: "Check by warehouse",
        note: "Select a location to see the latest in-store reading for item " + l.sku + ".",
      };
    const state = local?.status ?? "UNKNOWN";
    return {
      label: labels[state],
      state,
      at: local?.checkedAt,
      note:
        state === "UNKNOWN"
          ? "RestockWire tracks item " + l.sku + " at #" + site.id + ". Confirm with the location before traveling."
          : "Location #" + site.id + " · Checked through the day. Reports may lag.",
    };
  }
  const { state, at } = publicListing(l, stock, publicNow());
  const verified = state === "available" || state === "unavailable";
  return {
    label: verified ? (state === "available" ? "In stock online" : "Out of stock online") : "Tracking online stock",
    at: verified ? at?.toISOString() : null,
    state: verified ? (state === "available" ? "INSTOCK" : "NOSTOCK") : "UNKNOWN",
    note:
      "US online order status" +
      (site ? " for shoppers in " + site.city + ", " + site.state : "") +
      ". Confirm shipping to your ZIP code and the final price at checkout.",
  };
}
function ShopTabs({ page }: { page: CostcoPage }) {
  const { site, item, method } = page;
  return (
    <nav aria-label="Purchase method" className="grid grid-cols-3 gap-1 rounded-2xl bg-[var(--fill-1)] p-1">
      {methods.map((m) => (
        <Link
          key={m}
          href={costcoPath(site, m, item)}
          aria-current={m === method ? "page" : undefined}
          className={
            "flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-center text-xs font-semibold sm:flex-row sm:gap-2 sm:text-sm " +
            (m === method ? "bg-pane text-accent shadow-sm" : "hover:bg-pane")
          }
        >
          <StockIcon name={icons[m]} />
          {methodLabels[m]}
        </Link>
      ))}
    </nav>
  );
}
function Board({
  page,
  stock,
  local,
  archive,
  market,
  timeline,
}: {
  market:MarketData;
  timeline:Timeline;
  archive: HistorySnapshot;
  page: CostcoPage;
  stock: Map<string, Stock>;
  local: Map<string, WarehouseReading>;
}) {
  const { site, item, method } = page;

  const location = site ? "Costco " + site.label : "Costco US";

  // Reuse the public, 30-second history cache. A generic Queue-it change
  // never creates one of these records or authorizes a product claim.
  const queues = recentCostcoQueues(market);
  const observed = (l: Listing) => queues.get(l.key);
  const queueItems = (item ? [item] : bundles).filter(l => observed(l));
  const queueSummary = queueItems.length
    ? "A US waiting room was observed for " + queueItems.map(l => "item " + l.sku).join(", ") + ". Check Costco for entry."
    : "No item-specific waiting room is confirmed.";
  const read = (m: Method, l: Listing): Answer => {
    const event = m === "queue" && observed(l);
    return event ? { label: "Waiting room observed", at: new Date(event.last).toISOString(),
      note: "Confirm entry at Costco. The waiting room may have closed since this check." }
      : answer(m, l, site, site ? local.get(site.id) : undefined, stock);
  };
  const focus = item && method ? read(method, item) : null;
  const online = item ? read("online", item) : null;
  const subject = item ? bundleName(item) + " (item " + item.sku + ")" : "these Pokémon bundles";
  const localItem = bundles.find((l) => l.sku === warehouseItem)!;
  const nearbyEntry = setupEntry(localItem.path)! + "&near=1&step=2";
  // What an alert covers when this bundle is not tracked in stores.
  const covered = item && method === "in-store" && item.sku !== warehouseItem ? "Alerts cover its Costco.com delivery restocks." : "";
  const nearbyLink = (!site || (site.type === "Warehouse" && local.get(site.id) && local.get(site.id)?.status !== "UNKNOWN")) &&
    (!item || item.sku === warehouseItem) && method !== "queue" && (
      <Link className={method === "in-store" || (site && !item) ? "btn btn-primary btn-sm" : linkStyle} href={nearbyEntry}>
        <StockIcon name="bell" /> Set nearby alert{!item ? " · Item 2007495" : ""}
      </Link>
    );
  // The alert for the bundle on the page: the setup opens with it picked. Where a nearby alert is on offer for this
  // very item and place, the button is that one.
  const nearHere = !!nearbyLink && !!item && method === "in-store";
  const itemEntry = item ? (nearHere ? nearbyEntry : setupEntry(item.path)!) : "";
  const localCard = site && (
    <Link className={tile + " bg-[var(--fill-1)]"} href={costcoPath(site, "in-store", localItem)}>
      <div className="space-y-1">
        <span className="block text-xs font-semibold text-accent">
          {item && item.sku !== warehouseItem ? "Other in-store item" : "In store"} · #{site.id} · Item {warehouseItem}
        </span>
        <span className="block text-base">{bundleName(localItem)}</span>
        <LocalStatus id={site.id} row={local.get(site.id)} />
      </div>
      {arrow}
    </Link>
  );
  const headline =
    method === "queue"
      ? queueItems.length ? "US waiting room observed" : "No verified US queue"
      : method === "in-store"
        ? site
          ? "In-store availability"
          : "Choose a location"
        : "US online ordering";
  const lead =
    method === "queue"
      ? "Only Costco can confirm entry. Follow the official product link if a waiting room appears."
      : method === "in-store"
        ? "The local check covers Ascended Heroes item 2007495. Other bundles need a direct check with Costco."
        : "One US result per item. Shipping eligibility depends on your address.";
  const question =
    method === "queue"
      ? "Is a Costco queue open for " + subject + (site ? " in " + site.city + ", " + site.state : "") + "?"
      : method === "in-store"
        ? "Can I buy " + subject + " at " + location + "?"
        : method === "online"
          ? "Can I order " + subject + " online from " + location + "?"
          : "Which stock checks apply to " + subject + " at " + location + "?";
  const report = (answer: Answer) => (answer.at ? `At the last check (${publicDelayMinutes}+ min ago) · ` : "") + answer.label + ". " + answer.note;
  const firstAnswer = focus
    ? report(focus)
    : method
      ? headline + ". " + lead
      : "US delivery and warehouse stock are separate. Only Ascended Heroes item 2007495 has a warehouse check. " + queueSummary;
  const onlineCount = bundles.filter((l)=>read("online",l).state==="INSTOCK").length;
  const shipping = item ? "US delivery at last check · "+online?.label : onlineCount
    ? onlineCount+" of "+bundles.length+" bundles showed US delivery stock" : "No confirmed US delivery offers";
  const localVerdict = site && (!item || item.sku === warehouseItem)
    ? "Warehouse #"+site.id+" · "+read("in-store",localItem).label+" for item "+warehouseItem
    : item && item.sku!==warehouseItem ? "No local feed for this bundle" : "Warehouse stock varies by location";
  const verdict = method==="queue" ? queueSummary+" "+shipping+"."
    : method==="in-store" ? localVerdict+". "+shipping+"." : shipping+". "+localVerdict+".";
  return (
    <>
      <section className="pane space-y-4 p-4 sm:space-y-5 sm:p-7">
        <h1 className="display max-w-4xl text-3xl text-balance sm:text-[2.6rem]">
          <span className="mb-2 flex flex-wrap items-center gap-1.5 text-sm font-semibold tracking-normal text-accent">
            <StockIcon name="pin" /> {location} · {method ? methodLabels[method] : "Buying options"}
          </span>
          {item ? "Pokémon " + bundleName(item) : "Pokémon cards"}
        </h1>
        <p className="max-w-3xl leading-relaxed" data-pokemon-verdict="">{verdict}{" "}
          <a className="text-sm font-semibold text-accent hover:underline" href="#offer-history">See history ↓</a>
        </p>
        <TierNote seconds={fastSeconds} stacked />
        {(item || (site && site.type !== "Warehouse")) && <p className="text-sm font-semibold text-ink-2">
          {site && site.type !== "Warehouse" && <span>{site.type} · </span>}
          {item && <>Item {item.sku} · <Link className="text-accent hover:underline" href={priceGuidePath+"#"+item.product.id}>
            Bundle reference ${(priceGuide(item.product.id).cents/100).toFixed(2)} ↗</Link> · Confirm price at Costco</>}
        </p>}
        {(!item || method) && <ShopTabs page={page} />}
        {focus && method && item ? (
          <div className="space-y-2 rounded-2xl bg-[var(--fill-1)] p-4 sm:p-5">
            <p className="text-sm font-medium text-ink-2">
              {method === "in-store"
                ? location
                : method === "queue"
                  ? "Costco US waiting room"
                  : "Costco.com · US delivery"}
            </p>
            <h2 className={"display text-2xl " + tone(focus.state)}>{focus.label}</h2>
            <Checked at={focus.at} item={method === "online" ? item?.key : undefined} warehouse={method === "in-store" ? site?.id : undefined} />
            <p className="max-w-2xl text-sm leading-relaxed text-ink-2">{focus.note}</p>
            {covered && <p className="text-sm font-medium">{covered}</p>}
            <div className="pt-1">
              <Link className="btn btn-primary btn-sm" href={itemEntry}>
                <StockIcon name="bell" /> {nearHere ? "Set nearby alert" : "Alert me for this bundle"}
              </Link>
            </div>
          </div>
        ) : item ? (
          <div className="grid gap-2 sm:grid-cols-3">
            {methods.map((m) => {
              const a = read(m, item);
              return (
                <Link key={m} className={tile} href={costcoPath(site, m, item)}>
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-ink-2">{methodLabels[m]}</p>
                    <p className={tone(a.state)}>{a.label}</p>
                    <Checked at={a.at} item={m === "online" ? item?.key : undefined} warehouse={m === "in-store" ? site?.id : undefined} />
                  </div>
                  {arrow}
                </Link>
              );
            })}
          </div>
        ) : method ? (
          <div className="space-y-1">
            <h2 className="text-xl font-semibold">{headline}</h2>
            <p className="text-sm text-ink-2">{lead}</p>
            {method !== "in-store" && (
              <div className="pt-2">
                <Link className="btn btn-primary btn-sm" href={setupEntry(page.path)!}>
                  <StockIcon name="bell" /> Set Costco alerts
                </Link>
              </div>
            )}
          </div>
        ) : null}
        {site && !item && localCard}
        {!item && (nearbyLink || (site && method !== "online" && method !== "queue" && (
          <Link className="btn btn-primary btn-sm" href={setupEntry(localItem.path)!}>
            <StockIcon name="bell" /> Alert me for this bundle
          </Link>
        )))}
        {site && item && method && method !== "online" && <div className="flex flex-wrap items-center gap-2 text-sm">
          <a href={method==="queue"?item.url:site.url} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-sm">
            {method==="queue"?"Check US waiting room ↗":"Contact warehouse #"+site.id+" ↗"}
          </a>
          {method==="in-store"&&<span className="text-ink-2">Ask about item {item.sku} before making the trip.</span>}
        </div>}
        {item && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              {!nearHere && nearbyLink}
              {!focus && !online?.at && (
                <Link className="btn btn-primary max-sm:w-full" href={itemEntry}>
                  <StockIcon name="bell" />
                  Alert me for this bundle
                </Link>
              )}
              {(focus || online?.at) && !(focus && itemEntry === setupEntry(item.path)) && (
                <Link className={method && method!=="online"?"btn btn-ghost btn-sm":"btn btn-primary max-sm:w-full"} href={setupEntry(item.path)!}>
                  <StockIcon name="bell" />
                  Set online alert
                </Link>
              )}
              {(!site||method!=="queue")&& <a href={item.url} className={linkStyle} rel="noopener noreferrer" target="_blank">
                Check Costco.com ↗
              </a>}
              {site && method!=="in-store" && (
                <a href={site.url} className={linkStyle} rel="noopener noreferrer" target="_blank">
                  Location #{site.id} ↗
                </a>
              )}
            </div>
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs leading-relaxed text-ink-2 empty:hidden">
              {online?.at && (
                <span className="inline-flex items-center gap-1.5">
                  <StockIcon name="time" />
                  {`Online · Fixed checks · Page refresh ${publicSeconds}s`}
                </span>
              )}
              {method && method !== "online" && (
                <Link
                  href={costcoPath(site, "online", item)}
                  className="inline-flex min-h-8 items-center whitespace-nowrap font-semibold !text-accent hover:underline"
                >
                  {online?.label} →
                </Link>
              )}
              {method && method !== "online" && <Checked at={online?.at} item={item?.key} />}
            </p>
          </div>
        )}
        {!item && site && (
          <div className="flex flex-wrap items-center gap-x-5">
            <a className={linkStyle} href={site.url} target="_blank" rel="noopener noreferrer">
              Location details ↗
            </a>
            <Link className={linkStyle} href={site.cityPath}>
              Browse {site.city} →
            </Link>
          </div>
        )}
        {!site && (
          <div className="space-y-1">
            <h2 className="text-sm font-semibold">
              {method === "in-store" ? "Find your warehouse" : "Compare with a warehouse"}
            </h2>
            <Finder suffix={page.path.slice(costcoRoot.length)} />
            <Link className={linkStyle} href={directoryPath}>
              Browse all {warehouses.length} locations →
            </Link>
          </div>
        )}
      </section>
      {(!item || item.sku === warehouseItem) && (site || method === "in-store") && (
        <LocalHistory page={site ? page : resolveCostco(directoryPath)!} local={local} data={archive} />
      )}
      {item ? <OfferDetails items={[item]} market={market} archive={archive} warehouse={site?.id}
        warehouseAt={site ? local.get(site.id)?.checkedAt : undefined} timeline={timeline} path={page.path}/> :
        <MarketIndex items={bundles} market={market} alertHref={setupEntry(page.path)!}/>}
      <HistoryCard data={archive} items={item ? [item] : bundles} context="Costco US delivery" detail={!!item} />
      {item && (
        <section className="pane space-y-2 p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <StockIcon name="cards" className="text-accent" />
            {item.product.title}
          </h2>
          <p className="max-w-3xl text-sm leading-relaxed text-ink-2">{details(item.product).description}</p>
          <div className="flex flex-wrap gap-x-5">
            <Link href={site && method ? costcoPath(site, undefined, item) : item.path} className={linkStyle}>
              {site && method ? "Compare buying options" : "Bundle details"} →
            </Link>
            {site && method && (
              <Link href={costcoPath(undefined, method, item)} className={linkStyle}>
                US product guide →
              </Link>
            )}
          </div>
        </section>
      )}
      <section className="pane space-y-3 p-4 sm:p-6">
        {site && item && (item.sku !== warehouseItem || (method && method !== "in-store")) && localCard}
        <h2 className="text-xl font-semibold">
          {item ? "Other Costco bundles" : "Pokémon bundles"}
          {site ? " · #" + site.id : ""}
        </h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {bundles
            .filter((l) => l !== item)
            .map((l) => {
              const mode = method ?? "online";
              const status = read(mode, l);
              const delivery = mode !== "online" ? read("online", l) : null;
              return (
                <Link key={l.sku} href={costcoPath(site, method, l)} className={tile}>
                  <div className="space-y-1">
                    <span className="block text-xs font-medium text-ink-2">Item {l.sku}</span>
                    <span className="block text-base">{bundleName(l)}</span>
                    <span className={"block " + tone(status.state)}>{status.label}</span>
                    <Checked at={status.at} item={mode === "online" ? l?.key : undefined} warehouse={mode === "in-store" ? site?.id : undefined} />
                    {delivery && <span className="block text-xs font-normal">
                      US delivery · {delivery.label}<Checked at={delivery.at} item={l.key} />
                    </span>}
                    {site && !method && l.sku === warehouseItem && (
                      <p className="font-medium">In store · {read("in-store", l).label}<Checked at={local.get(site.id)?.checkedAt} warehouse={site.id} /></p>
                    )}
                  </div>
                  {arrow}
                </Link>
              );
            })}
        </div>
        {!item && (
          <Link className={linkStyle} href={setupEntry(page.path)!}>
            <StockIcon name="bell" />
            Choose online alerts →
          </Link>
        )}
      </section>
      <nav className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {site && <Link className={linkStyle} href={directoryPath}>Find another warehouse →</Link>}
        <Link className={linkStyle} href={buyerUrl("costco-restock-alerts")}>Which Costco alert do I need? →</Link>
      </nav>
      <Faq
        title="Quick answers"
        items={[
          { q: question, a: firstAnswer },
          ...(item && method !== "online"
            ? [{ q: "Can I order item " + item.sku + " for shipping?", a: report(online!) }]
            : []),
          {
            q: "Will I get a warehouse or queue notification?",
            a: "Choose In store for Ascended Heroes item 2007495 and enter a ZIP to get nearby restock alerts. Queue alerts require manual verification of a waiting room for your exact item. Neither alert guarantees a purchase.",
          },
          ...(method === "in-store" || !method
            ? [
                {
                  q: "Can I reserve an item for pickup?",
                  a: "These warehouse checks are for in-person shopping. Call ahead with the Costco item number before traveling. No pickup or reservation is offered here.",
                },
              ]
            : []),
        ]}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebPage",
          url: base + page.path,
          name: heading(page),
          description: firstAnswer,
          about: [
            ...(item
              ? [
                  {
                    "@type": "Product",
                    name: "Pokémon TCG " + item.product.title,
                    sku: item.sku,
                    url: item.url,
                    description: details(item.product).description,
                  },
                ]
              : []),
            ...(site
              ? [
                  {
                    "@type": "Place",
                    name: location,
                    url: site.url,
                    identifier: site.id,
                    address: {
                      "@type": "PostalAddress",
                      addressLocality: site.city,
                      addressRegion: site.state,
                      addressCountry: "US",
                      postalCode: warehouseZip(site),
                    },
                  },
                ]
              : []),
          ],
          relatedLink: [...methods.map((m) => base + costcoPath(site, m, item)), base + directoryPath].filter(
            (url) => url !== base + page.path,
          ),
        }}
      />
    </>
  );
}

function crumbs({ geo, site, method, item }: CostcoPage) {
  const w = site ?? geo?.sites[0];
  const links = [
    ["RestockWire", "/"],
    ["Pokémon", "/pokemon"],
    ["US", "/pokemon/us"],
    ["Costco", costcoRoot],
  ];
  if (site || geo) links.push(["Warehouses", directoryPath]);
  if (w && geo?.kind !== "directory") links.push([w.region, w.regionPath]);
  if (w && (site || geo?.kind === "city")) links.push([w.city, w.cityPath]);
  if (site) links.push(["#" + site.id, site.path]);
  if (method) links.push([methodLabels[method], costcoPath(site, method)]);
  if (item) links.push([item.sku, costcoPath(site, method, item)]);
  return links;
}
export async function CostcoView({ page, before }: { page: CostcoPage; before?:number }) {
  const { geo, site } = page;
  const national = page.method === "in-store" && (!page.item || page.item.sku === warehouseItem);
  const areas = geo?.sites ?? (site
    ? [...regions.get(site.regionPath)!.sites, ...warehouseNeighbors(site).map((n) => n.site)]
    : national ? warehouses : []);
  const [archive,local, stock, market, timeline] = await Promise.all([
    history(),
    warehouseReadings(areas.map((w) => w.id)),
    inventory().catch(() => new Map<string, Stock>()),
    offerHistory(),
    page.item ? offerTimeline([page.item], before, site?.id) : null,
  ]);
  const path = crumbs(page);
  return (
    <PublicView scope={{ items: bundles.map(l => l.key), stores: [...new Set(areas.map(w => w.id))] }}>
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-5 sm:space-y-5 sm:px-6 sm:py-8">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: path.map(([name, url], i) => ({
            "@type": "ListItem",
            position: i + 1,
            name,
            item: base + url,
          })),
        }}
      />
      <div className="flex items-start justify-between gap-2">
        <nav
          aria-label="Breadcrumb"
          className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ink-2 sm:text-sm"
        >
          {path.map(([label, href], i) => (
            <span key={href}>
              {i > 0 && (
                <span aria-hidden className="mr-1.5">
                  /
                </span>
              )}
              {href === page.path ? (
                <span aria-current="page">{label}</span>
              ) : (
                <Link className="hover:underline" href={href}>
                  {label}
                </Link>
              )}
            </span>
          ))}
        </nav>
        <PublicDelay />
      </div>
      {geo ? <Directory geo={geo} local={local} archive={archive} online={stock} market={market} /> : <Board page={page} stock={stock} local={local} archive={archive} market={market} timeline={timeline}/>}
    </div>
    </PublicView>
  );
}
