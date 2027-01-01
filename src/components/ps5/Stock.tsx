import type { ReactNode } from "react";
import {
  byKey,
  consoles,
  intervals,
  item,
  label,
  localRoute,
  money,
  offerName,
  routeLabel,
  shopNames,
  usPrices,
  psRoot,
  type Model,
  type Route,
  type Seller,
} from "@/lib/ps5/catalog";
import { bundleNote, modelDecision, sellerGuide, pathChecks, proGuide } from "@/lib/ps5/buyer";
import { type Cell } from "@/lib/ps5/snapshot";
import { positive, type Reading } from "@/lib/ps5/signals";
import { type Report, time, shownPrice, openNow, status, sellingPlace, retailList, plural } from "@/lib/ps5/report";
import { placeByKey } from "@/lib/ps5/places";
import { scopedPath, storePath } from "@/lib/ps5/directory";
import {
  historyRoot,
  historyPath,
  listingPath,
  consolePath,
  retailerPath,
  methodPath,
  priceRoot,
  helpRoot,
} from "@/lib/ps5/paths";
import { ConsoleImage, Icon, type IconName } from "./Bits";

export function Stamp({ at }: { at: number }) {
  return at ? <time dateTime={new Date(at).toISOString()}>{time(at)}</time> : <>—</>;
}
export function More({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="ps-link">
      {children}
      <Icon name="next" size={14} />
    </a>
  );
}
export function Chip({ data, now, archive = false }: { data?: Reading; now: number; archive?: boolean }) {
  const when = archive && data ? data.observed : now;
  const tag =
    data?.state === "marketplace" ? "resale" : openNow(data, when) ? (data?.state === "open" ? "alert" : "ok") : "";
  return (
    <span className="ps-chip" data-tone={tag}>
      <i />
      {status(data, when)}
    </span>
  );
}
export function Stat({
  title,
  value,
  detail,
  icon,
}: {
  title: string;
  value: ReactNode;
  detail?: ReactNode;
  icon?: IconName;
}) {
  return (
    <div className="ps-stat">
      <dt>
        {icon && <Icon name={icon} size={16} />}
        {title}
      </dt>
      <dd>{value}</dd>
      {detail && <dd className="ps-small">{detail}</dd>}
    </div>
  );
}
export function ModelDeck({ r, detail = false }: { r: Report; detail?: boolean }) {
  return (
    <div className={"ps-grid-" + r.ms.length + " ps-editions"}>
      {r.ms.map((m) => {
        const o = consoles[m],
          local = r.onShelf.filter((a) => a.open.some((x) => x.offer.model === m)).length;
        const good = r.available.filter((x) => x.offer.model === m);
        const stores = [...new Set(good.map((g) => shopNames[g.offer.shop]))];
        const url = r.p.seller && !r.p.otherSeller ? listingPath(m, r.p.seller) : consolePath(m);
        return (
          <article className="ps-tile ps-edition" key={m}>
            <a href={url}>
              <ConsoleImage model={m} priority />
              <div className="ps-between">
                <h2>{o.name}</h2>
                <Icon name="next" size={17} />
              </div>
              <div className="ps-small">
                {o.capacity} · {o.drive}
              </div>
            </a>
            <div className="ps-labels">
              <b>{retailList(m)}</b>
              <small>US list</small>
            </div>
            {detail ? (
              <p>{o.purpose}</p>
            ) : (
              <div className="ps-deck-stock">
                {r.shipment.length > 0 && (
                  <span>
                    <Icon name="shipping" size={16} />
                    {stores.length ? stores.join(", ") : "No confirmed shipping"}
                  </span>
                )}
                {r.sites.length > 0 && (
                  <span>
                    <Icon name="site" size={16} />
                    {local ? plural(local, "store") + " reported stock" : "No confirmed local stock"}
                  </span>
                )}
              </div>
            )}
            <div className="ps-buttons">
              <More href={url}>Check stock</More>
              <a className="ps-link" href={priceRoot + "/" + o.slug}>
                Prices
              </a>
            </div>
          </article>
        );
      })}
    </div>
  );
}
export function ModelSpecs({ m, shop }: { m: Model; shop?: Seller }) {
  const c = consoles[m],
    bundle = shop === "costco";
  return (
    <section className="ps-panel">
      <div className="ps-between">
        <h2>{bundle ? "Bundle contents & price" : c.full}</h2>
        <More href={priceRoot + "/" + c.slug}>Price guide</More>
      </div>
      <dl className="ps-metrics">
        <Stat title="US list price" value={retailList(m)} detail="Console only" />
        <Stat title="Storage" value={c.capacity} detail={c.name} />
        <Stat
          title="Disc drive"
          value={m === "disc" ? "Included" : "Optional"}
          detail={m === "disc" ? "Physical games" : "Sold separately"}
        />
        <Stat
          title={shop ? sellerGuide[shop].alias : "Sony item"}
          value={shop ? item(shop, m).sku : c.sku}
          detail={shop ? shopNames[shop] : "PlayStation Direct"}
        />
      </dl>
      <p>
        {bundle ? bundleNote(m) : modelDecision(m)}{" "}
        {bundle
          ? m === "pro"
            ? "Costco lists two DualSense controllers, one white and one gray camouflage. The stand and disc drive are sold separately."
            : "Costco lists two DualSense controllers including an extra white controller."
          : c.check}
      </p>
      <div className="ps-buttons">
        <More href={usPrices}>Sony US list prices</More>
        {bundle ? (
          <More href={item("costco", m).url}>Costco bundle</More>
        ) : m === "pro" ? (
          <More href={proGuide}>PS5 Pro features</More>
        ) : (
          <More href={item("playstation-direct", m).url}>Sony product details</More>
        )}
      </div>
    </section>
  );
}
function RouteLink({ cell }: { cell: Cell }) {
  const { offer: o, route, place } = cell;
  const root = listingPath(o.model, o.shop);
  const dest = place ? scopedPath(storePath(place), o.model) : o.paths.length > 1 ? root + "/" + route : root;
  return (
    <a className="ps-inline" href={dest}>
      <Icon name={route} size={15} />
      {routeLabel[route]}
    </a>
  );
}
export function StockTable({
  r,
  cells = r.online,
  title,
  compact = false,
}: {
  r: Report;
  cells?: Cell[];
  title?: string;
  compact?: boolean;
}) {
  if (!cells.length) return null;
  const hasPrice = cells.some((c) => c.route === "shipping" || c.route === "pickup");
  const isLocal = cells.some((c) => c.place);
  const order = [...cells].sort(
    (a, b) => Number(openNow(b.data, r.s.at)) - Number(openNow(a.data, r.s.at)) || Number(!!b.data) - Number(!!a.data),
  );
  const titleText =
    title ??
    (isLocal
      ? "At this store"
      : r.p.route === "queue"
        ? "Queue status"
        : r.p.route === "shipping"
          ? "Shipping offers"
          : "Latest stock checks");
  return (
    <section className="ps-panel ps-results" id={compact ? "online-options" : "stock"}>
      <div className="ps-between">
        <h2>{titleText}</h2>
        {isLocal ? (
          <More href={retailerPath(r.p.geo!.store!.shop)}>All locations</More>
        ) : (
          <More href={helpRoot + "/stock-checks"}>How we check</More>
        )}
      </div>
      <table className="ps-data">
        <caption className="sr-only">{titleText} by console, seller and purchase option</caption>
        <thead>
          <tr>
            <th>{isLocal ? "Edition" : "Listing"}</th>
            <th>Buy via</th>
            <th>Status &amp; check time</th>
            {hasPrice && <th>Item price</th>}
            <th>Retailer link</th>
          </tr>
        </thead>
        <tbody>
          {order.map((c) => {
            const { offer: o, data: d } = c;
            const url = listingPath(o.model, o.shop),
              sale = shopNames[o.shop];
            const showSeller = d?.seller && d.seller !== sale;
            return (
              <tr key={o.key + c.route + (c.place?.id ?? "")}>
                <th scope="row">
                  <a href={url}>{isLocal || (r.p.seller && !r.p.otherSeller) ? offerName(o) : sale}</a>
                  <small>
                    {!isLocal && (!r.p.seller || r.p.otherSeller) ? offerName(o) + " · " : ""}
                    {o.alternate ? "Alternate " : ""}
                    {sellerGuide[o.shop].alias} {o.sku}
                  </small>
                  {showSeller && <small>Seller · {d.seller}</small>}
                </th>
                <td>
                  <RouteLink cell={c} />
                </td>
                <td>
                  <Chip data={d} now={r.s.at} />
                  {!!d?.observed && (
                    <small>
                      <Stamp at={d.observed} />
                    </small>
                  )}
                </td>
                {hasPrice && <td>{c.route !== "queue" && d?.price ? shownPrice(o, d.price) : "—"}</td>}
                <td>
                  <a
                    href={o.url}
                    aria-label={"View " + offerName(o) + " at " + sale + ", " + o.sku}
                    className="ps-link"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    View <span aria-hidden="true">↗</span>
                  </a>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="ps-small">
        {isLocal
          ? pathChecks[cells[0].route].tip
          : "Only dated results reflect a recent public check."}
        {hasPrice && " Prices exclude tax and delivery."}
        {cells.some((c) => c.offer.shop === "playstation-direct") && " ≈ marks a rounded quote."}
      </p>
    </section>
  );
}
export function RetailerChecks({ seller: s, method, model: m }: { seller: Seller; method?: Route; model?: Model }) {
  const guide = sellerGuide[s],
    routes = method ? [method] : item(s, m ?? "disc").paths;
  return (
    <section className="ps-panel">
      <div className="ps-between">
        <h2>Buying at {shopNames[s]}</h2>
        <More href={guide.source[1]}>{guide.source[0]}</More>
      </div>
      <ol className="ps-checklist">
        {guide.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="ps-ways">
        {routes.map((path) => {
          const rate = intervals(s, path);
          const dest = m ? listingPath(m, s) : retailerPath(s);
          return (
            <div className="ps-row" key={path}>
              <span className="ps-copy">
                <b className="ps-inline">
                  <Icon name={path} size={17} />
                  {routeLabel[path]}
                </b>
                <small>{pathChecks[path].test}</small>
              </span>
              <span className="ps-copy ps-rate">
                <strong>{rate.paid < rate.regular ? "Faster" : "Standard"}</strong>
                <small>{localRoute(path) ? "Plus" : "Paid"} checks</small>
              </span>
              <More href={item(s, m ?? "disc").paths.length > 1 && !method ? dest + "/" + path : methodPath(path)}>
                Details
              </More>
            </div>
          );
        })}
      </div>
      <p className="ps-small">
        Check schedules are targets when tracking is available. Confirmation and delivery take additional time.
      </p>
    </section>
  );
}

function previousLink(d: Reading) {
  const o = byKey.get(d.key)!;
  const store = d.store && placeByKey.get(o.shop + "-" + d.store);
  return store ? scopedPath(storePath(store), o.model) : listingPath(o.model, o.shop);
}
function Timeline({ entries, now }: { entries: Reading[]; now: number }) {
  return (
    <table className="ps-data ps-archive">
      <caption className="sr-only">Public PS5 observations in Eastern time, newest first</caption>
      <thead>
        <tr>
          <th>Console &amp; retailer</th>
          <th>Method</th>
          <th>Result when observed</th>
          <th>Listed price</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((d) => {
          const item = byKey.get(d.key)!;
          return (
            <tr key={d.key + d.route + d.store + "-" + d.observed}>
              <th scope="row">
                <a href={previousLink(d)}>{sellingPlace(d)}</a>
                <small>
                  {offerName(item)} · {item.sku}
                </small>
                {d.seller && d.seller !== shopNames[item.shop] && <small>Seller · {d.seller}</small>}
              </th>
              <td>
                <span className="ps-inline">
                  <Icon name={d.route} size={15} />
                  {routeLabel[d.route]}
                </span>
              </td>
              <td>
                <Chip data={d} now={now} archive />
                <small>
                  <Stamp at={d.observed} />
                </small>
              </td>
              <td>{shownPrice(item, d.price)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
export function History({ r }: { r: Report }) {
  const { p, history, latestHit, prices, lowest, mean } = r;
  const local = p.geo?.store || (p.route && localRoute(p.route)) || p.seller === "costco";
  const root = p.model ? historyPath(p.model) : p.seller ? historyPath(undefined, p.seller) : historyRoot;
  const show = p.kind === "history" ? 40 : 8;
  const product = p.model && !p.otherModel;
  const scope = p.geo?.name || (!p.otherSeller && p.seller ? shopNames[p.seller] : undefined);
  const smallHistory = "Only first readings and changes are listed. Repeated checks count once.";
  const count = history.filter((d) => positive(d.state)).length;
  return (
    <section className="ps-panel" id="history">
      <div className="ps-between">
        <h2>
          {scope ? scope + " · " : ""}
          {product ? consoles[p.model!].name + " " : ""}Stock history
        </h2>
        {p.path !== root ? <More href={root}>More history</More> : <More href={psRoot}>Live checks</More>}
      </div>
      <dl className="ps-metrics">
        <Stat
          icon="history"
          title="Public records"
          value={history.length.toLocaleString("en-US")}
          detail="Up to 30 days"
        />
        <Stat
          title="Stock signals"
          value={count}
          detail={p.route === "queue" ? "Open queue" : r.queue.length ? "Including open queues" : "Available or low"}
        />
        {product && !local && p.route !== "queue" && !p.geo ? (
          <>
            <Stat title="Lowest listing" value={lowest ? money(lowest) : "—"} detail="Exact retail quotes" />
            <Stat
              title={prices.length >= 30 ? "Mean listing" : "Retail quotes"}
              value={prices.length >= 30 ? money(mean) : prices.length}
              detail={prices.length >= 30 ? plural(prices.length, "price record") : "First-party only"}
            />
          </>
        ) : (
          <>
            <Stat
              title="Models observed"
              value={new Set(history.map((h) => byKey.get(h.key)?.model)).size}
              detail={plural(r.ms.length, "model") + " selected"}
            />
            <Stat
              title="Last stock signal"
              value={
                latestHit ? (
                  <span className="ps-tight">
                    <Stamp at={latestHit.observed} />
                  </span>
                ) : (
                  "—"
                )
              }
              detail={latestHit ? sellingPlace(latestHit) : "None recorded"}
            />
          </>
        )}
      </dl>
      {history.length ? (
        <>
          <Timeline entries={history.slice(0, show)} now={r.s.at} />
          {history.length > show && (
            <details className="ps-expand">
              <summary>Earlier observations · {Math.min(history.length - show, 100)}</summary>
              <Timeline entries={history.slice(show, show + 100)} now={r.s.at} />
            </details>
          )}
        </>
      ) : (
        <p>
          {p.geo?.store
            ? "No public result for this store and selection yet."
            : p.geo
              ? "No local availability event has been recorded here yet."
              : "No public changes recorded for this selection yet."}{" "}
          This does not establish a sellout.
        </p>
      )}
      <p className="ps-small">
        {smallHistory}{" "}
        {r.sites.length > 0 &&
          !p.geo?.store &&
          "Local summaries show availability reports only. Open a store for its full status changes. "}
        {product &&
          !local &&
          p.route !== "queue" &&
          !p.geo &&
          "Price statistics use new, standalone, first-party shipping quotes, including prices visible after a sellout. Approximate quotes and bundles are excluded. "}
        {history.length > show + 100 && "Only the latest " + (show + 100) + " rows are displayed. "}A stock report does
        not prove a new restock or sale.
      </p>
    </section>
  );
}
export function PriceGrid({ r }: { r: Report }) {
  return (
    <section className="ps-panel">
      <div className="ps-between">
        <h2>US price comparison</h2>
        <More href={usPrices}>Sony pricing</More>
      </div>
      <div className="ps-prices">
        {r.ms.map((m) => {
          const prices = r.firstParty.filter((x) => byKey.get(x.key)?.model === m).map((x) => x.price!);
          const market = r.history.filter((x) => x.state === "marketplace" && x.price && byKey.get(x.key)?.model === m);
          const latest = market[0];
          const price = consoles[m].msrp;
          return (
            <article key={m} className="ps-price-set">
              <a href={priceRoot + "/" + consoles[m].slug} className="ps-inline">
                <h3>{label(m)}</h3>
                <Icon name="next" size={16} />
              </a>
              <dl className="ps-metrics">
                <Stat title="US list" value={money(price)} detail="Standalone console" />
                <Stat
                  title="Retail low"
                  value={prices.length ? money(Math.min(...prices)) : "—"}
                  detail={plural(prices.length, "price record")}
                />
                <Stat
                  title="Retail high"
                  value={prices.length ? money(Math.max(...prices)) : "—"}
                  detail="Excludes bundles"
                />
                <Stat
                  title="Last third-party"
                  value={latest ? money(latest.price!) : "—"}
                  detail={latest ? <Stamp at={latest.observed} /> : "No dated quote"}
                />
              </dl>
              {prices.length > 0 && (
                <p className="ps-small">
                  {money(Math.min(...prices))} was{" "}
                  {price === Math.min(...prices)
                    ? "equal to list"
                    : money(Math.abs(price - Math.min(...prices))) +
                      (price > Math.min(...prices) ? " below list" : " above list")}
                  . {latest && "The marketplace quote came from " + (latest.seller || sellingPlace(latest)) + "."}
                </p>
              )}
              <p>
                {bundleNote(m)}{" "}
                <a className="ps-link" href={item("costco", m).url}>
                  View bundle
                </a>
              </p>
            </article>
          );
        })}
      </div>
      <p className="ps-small">
        Based on the public price records below, up to 30 days. A listing can show a price while sold out. Retail ranges
        exclude marketplace sellers and rounded quotes.
      </p>
    </section>
  );
}
