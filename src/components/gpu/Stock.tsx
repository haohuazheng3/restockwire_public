import type { ReactNode } from "react";
import {
  type Brand,
  type Model,
  type Route,
  type Seller,
  brandNames,
  cadence,
  cards,
  gpuRoot,
  money,
  msrpSource,
  routeLabel,
  shopNames,
} from "@/lib/gpu/catalog";
import { type Offer, byKey, lineBySlug, listed } from "@/lib/gpu/listings";
import { capLabel, capAt, presets } from "@/lib/gpu/limits";
import { defaultCap } from "@/lib/gpu/rules";
import { type Reading } from "@/lib/gpu/signals";
import { type Cell } from "@/lib/gpu/snapshot";
import { pathChecks, purposeOf, sellerGuide } from "@/lib/gpu/buyer";
import { brandCardPath, cardLines, founders, join, lineLabel, pageFor, theShop } from "@/lib/gpu/pages";
import {
  type Report,
  type Row,
  type Tally,
  against,
  inStock,
  ordered,
  plural,
  queueOpen,
  retailList,
  rowsOf,
  sellingPlace,
  shownPrice,
  status,
  tally,
  time,
  versus,
} from "@/lib/gpu/report";
import {
  brandPath,
  cardPath,
  helpRoot,
  historyPath,
  historyRoot,
  linePath,
  lineShopPath,
  skuPath,
  listingPath,
  methodPath,
  pricePath,
  retailerPath,
} from "@/lib/gpu/paths";
import { CardImage, Icon, type IconName } from "./Bits";

/** Every retailer link leaves through the redirect, so the page itself carries no retailer address. */
export const outbound = (o: Offer) => "/api/gpu/go?offer=" + encodeURIComponent(o.key);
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
const toneOf = (d?: Reading) =>
  d?.state === "marketplace" ? "resale" : queueOpen(d) ? "alert" : inStock(d) ? "ok" : "";
export function Chip({ data }: { data?: Reading }) {
  return (
    <span className="ps-chip" data-tone={toneOf(data)}>
      <i />
      {status(data)}
    </span>
  );
}
/** One chip for a group of listings: the retailer itself first, then a queue, then what else the page showed. */
export function GroupChip({ t }: { t: Tally }) {
  const [tone, text] = t.open.length
    ? ["ok", t.open.length + " in stock"]
    : t.inLine.length
      ? ["alert", "Queue open"]
      : !t.read && !t.queue
        ? ["", "Tracking"]
        : t.read && t.market === t.read
          ? ["resale", "Third-party only"]
          : t.read && t.out === t.read
            ? ["", "Out of stock"]
            : ["", "None in stock"];
  return (
    <span className="ps-chip" data-tone={tone}>
      <i />
      {text}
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
const draw = (m: Model) => cards[m].power.split(", ")[0];
const supply = (m: Model) => cards[m].power.split(", ")[1] ?? "";
/** Where a card tile leads from this page: the same scope, narrowed to one card. */
function cardHref(r: Report, m: Model) {
  const { p } = r;
  if (p.seller && !p.otherSeller && pageFor(listingPath(m, p.seller))) return listingPath(m, p.seller);
  if (p.brand && !p.line) return brandCardPath(m, p.brand);
  return cardPath(m);
}
export function ModelDeck({ r, detail = false }: { r: Report; detail?: boolean }) {
  return (
    <div className={"ps-grid-" + r.ms.length + " ps-editions"}>
      {r.ms.map((m) => {
        const c = cards[m];
        const t = tally(r.cells.filter((x) => x.offer.model === m));
        const url = cardHref(r, m);
        return (
          <article className="ps-tile ps-edition" key={m}>
            <a href={url}>
              <CardImage model={m} priority />
              <div className="ps-between">
                <h2>{c.name}</h2>
                <Icon name="next" size={17} />
              </div>
              <div className="ps-small">
                {c.memory} · {draw(m)}
              </div>
            </a>
            <div className="ps-labels">
              <b>{retailList(m)}</b>
              <small>NVIDIA’s price</small>
            </div>
            {detail ? (
              <p>{purposeOf(m)}</p>
            ) : (
              <div className="ps-deck-stock">
                <span>
                  <Icon name="shipping" size={16} />
                  {t.open.length
                    ? plural(t.open.length, "listing") +
                      " in stock" +
                      (t.best ? " from " + money(t.best.data!.price!) : "")
                    : "No confirmed stock"}
                </span>
                <span>
                  <Icon name="filter" size={16} />
                  {plural(t.tracked, "listing")} tracked
                </span>
                {t.inLine.length > 0 && (
                  <span>
                    <Icon name="queue" size={16} />
                    Best Buy queue open
                  </span>
                )}
              </div>
            )}
            <div className="ps-buttons">
              <More href={url}>Check stock</More>
              <a className="ps-link" href={pricePath(m)}>
                Prices
              </a>
            </div>
          </article>
        );
      })}
    </div>
  );
}
export function ModelSpecs({ m }: { m: Model }) {
  const c = cards[m];
  return (
    <section className="ps-panel">
      <div className="ps-between">
        <h2>{c.full}</h2>
        <More href={pricePath(m)}>Price guide</More>
      </div>
      <dl className="ps-metrics">
        <Stat title="NVIDIA’s price" value={retailList(m)} detail={"Launched " + c.launched} />
        <Stat title="Memory" value={c.memory.replace(" GDDR7", "")} detail={c.memory.replace(/^\d+ GB /, "")} />
        <Stat title="Power draw" value={draw(m)} detail={supply(m)} />
        <Stat
          title="Default alert limit"
          value={capLabel(defaultCap(m))}
          detail={"+" + c.capPercent + "% over NVIDIA’s price"}
        />
      </dl>
      <p>
        {purposeOf(m)} {c.check}
      </p>
      <div className="ps-buttons">
        <More href={msrpSource}>NVIDIA’s prices</More>
        <More href={helpRoot + "/price-limits"}>Price limits</More>
      </div>
    </section>
  );
}
type Group = { key: string; name: string; href?: string; cells: Cell[] };
const heads = { shop: "Retailer", model: "Card", brand: "Brand", line: "Product line", offer: "Card & retailer" };
/** Groups of listings for a summary table, in catalog order. A group with no listing is left out. */
export function groupsOf(
  r: Report,
  by: "shop" | "model" | "brand" | "line" | "offer",
  cells: Cell[] = r.cells,
): Group[] {
  const { p } = r;
  const one = p.model && !p.otherModel ? p.model : undefined;
  const make = (key: string, name: string, href: string | undefined, test: (o: Offer) => boolean): Group => ({
    key,
    name,
    href: href && href !== p.path && pageFor(href) ? href : undefined,
    cells: cells.filter((c) => test(c.offer)),
  });
  const groups =
    by === "shop"
      ? r.shops.map((s) => make(s, shopNames[s], one ? listingPath(one, s) : retailerPath(s), (o) => o.shop === s))
      : by === "model"
        ? r.ms.map((m) => make(m, cards[m].name, cardHref(r, m), (o) => o.model === m))
        : by === "brand"
          ? r.makers.map((b) =>
              make(
                b,
                b === "nvidia" ? "Founders Edition" : brandNames[b],
                one ? brandCardPath(one, b) : brandPath(b),
                (o) => o.brand === b,
              ),
            )
          : by === "line"
            ? r.families.flatMap((l) =>
                (one ? [one] : r.ms).map((m) =>
                  make(
                    l.slug + m,
                    one ? (founders(l) ? "Founders Edition" : l.name) : lineLabel(l, m).replace(/^o/, "O"),
                    linePath(m, l.slug),
                    (o) => o.line === l.slug && o.model === m,
                  ),
                ),
              )
            : r.ms.flatMap((m) =>
                r.shops.map((s) =>
                  make(
                    m + s,
                    cards[m].name + " at " + shopNames[s],
                    listingPath(m, s),
                    (o) => o.model === m && o.shop === s,
                  ),
                ),
              );
  return groups.filter((g) => g.cells.length);
}
/** One row per retailer, card, brand or line: how many listings, how many in stock, the lowest price. */
export function SummaryTable({
  r,
  by,
  title,
  id,
  more,
  cells,
}: {
  r: Report;
  by: "shop" | "model" | "brand" | "line" | "offer";
  title: string;
  id?: string;
  more?: [string, string];
  cells?: Cell[];
}) {
  const groups = groupsOf(r, by, cells);
  if (!groups.length) return null;
  const rows = groups
    .map((g, i) => ({ g, i, t: tally(g.cells) }))
    .sort((a, b) => Number(!!b.t.open.length) - Number(!!a.t.open.length) || a.i - b.i);
  const limit = by === "line" ? 14 : 18;
  const head = rows.slice(0, limit),
    rest = rows.slice(limit);
  const table = (list: typeof rows, extra = false) => (
    <table className="ps-data">
      <caption className="sr-only">
        {title}
        {extra ? ", continued" : ""}: listings tracked, listings in stock from the retailer itself and the lowest
        in-stock price
      </caption>
      <thead>
        <tr>
          <th>{heads[by]}</th>
          <th>Listings</th>
          <th>Status &amp; check time</th>
          <th>Lowest in stock</th>
          <th>Details</th>
        </tr>
      </thead>
      <tbody>
        {list.map(({ g, t }) => {
          const best = t.best;
          return (
            <tr key={g.key}>
              <th scope="row">
                {g.href ? <a href={g.href}>{g.name}</a> : g.name}
                {t.market > 0 && <small>{plural(t.market, "listing")} with a third-party offer only</small>}
              </th>
              <td>
                <span className="ps-inline">
                  <Icon name="filter" size={15} />
                  {t.tracked} tracked
                </span>
              </td>
              <td>
                <GroupChip t={t} />
                {t.checked > 0 && (
                  <small>
                    <Stamp at={t.checked} />
                  </small>
                )}
              </td>
              <td>
                {best ? money(best.data!.price!) : "—"}
                {best && <small>{versus(best.data!.price!, best.offer.model)}</small>}
              </td>
              <td>
                {g.href ? (
                  <a href={g.href} className="ps-link" aria-label={"Listings for " + g.name}>
                    Listings
                    <Icon name="next" size={14} />
                  </a>
                ) : (
                  "—"
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  return (
    <section className="ps-panel ps-results" id={id}>
      <div className="ps-between">
        <h2>{title}</h2>
        {more ? <More href={more[1]}>{more[0]}</More> : <More href={helpRoot + "/stock-checks"}>How we check</More>}
      </div>
      {table(head)}
      {rest.length > 0 && (
        <details className="ps-expand">
          <summary>
            More {heads[by].toLowerCase().replace("card & retailer", "cards and retailers")}
            {by === "offer" ? "" : "s"} · {rest.length}
          </summary>
          {table(rest, true)}
        </details>
      )}
      <p className="ps-small">
        In stock counts listings the retailer itself sells new. A third-party offer is never counted. Prices exclude tax
        and delivery.
      </p>
    </section>
  );
}
function ListingRows({ r, rows }: { r: Report; rows: Row[] }) {
  const { p } = r;
  const oneShop = !!p.seller && !p.otherSeller;
  return (
    <>
      {rows.map((row) => {
        const o = row.offer;
        const main = row.ship ?? row.turn!;
        const d = main.data;
        // The page of this exact listing where it has one, else the page of its product line.
        const exact = skuPath(o.model, o.line, o.shop, o.sku);
        const internal = pageFor(exact) ? exact : linePath(o.model, o.line);
        const sale = shopNames[o.shop];
        // A named seller matters only where it is not the retailer: the marketplace rows.
        const showSeller = d?.state === "marketplace" && !!d.seller && d.seller !== sale;
        const stamp = Math.max(row.ship?.data?.observed ?? 0, row.turn?.data?.observed ?? 0);
        return (
          <tr key={o.key}>
            <th scope="row">
              {internal !== p.path && pageFor(internal) ? <a href={internal}>{o.name}</a> : o.name}
              <small>
                {oneShop ? "" : sale + " · "}
                {sellerGuide[o.shop].alias} {o.sku}
                {o.mpn ? " · " + o.mpn : ""}
              </small>
              {showSeller && <small>Seller · {d.seller}</small>}
            </th>
            <td>
              <a
                className="ps-inline"
                href={methodPath(main.route) === p.path ? listingPath(o.model, o.shop) : methodPath(main.route)}
              >
                <Icon name={main.route} size={15} />
                {routeLabel[main.route]}
              </a>
            </td>
            <td>
              <Chip data={d} />
              {row.ship && queueOpen(row.turn?.data) && <Chip data={row.turn!.data} />}
              {stamp > 0 && (
                <small>
                  <Stamp at={stamp} />
                </small>
              )}
            </td>
            <td>
              {shownPrice(d?.price)}
              {d?.price && d.state !== "marketplace" ? <small>{versus(d.price, o.model)}</small> : null}
            </td>
            <td>
              <a
                href={outbound(o)}
                aria-label={"View " + o.name + " at " + sale + ", " + o.sku}
                className="ps-link"
                target="_blank"
                rel="nofollow noopener noreferrer"
              >
                View <span aria-hidden="true">↗</span>
              </a>
            </td>
          </tr>
        );
      })}
    </>
  );
}
type Sort = "brand" | "line" | "model" | "shop";
type Part = { key: string; name: string; rows: Row[] };
function sections(rows: Row[], by?: Sort): Part[] {
  if (!by) return [{ key: "all", name: "", rows: ordered(rows) }];
  const keyOf = (o: Offer) => (by === "brand" ? o.brand : by === "line" ? o.line : by === "model" ? o.model : o.shop);
  const nameOf = (o: Offer) =>
    by === "brand"
      ? o.founders
        ? "Founders Edition"
        : brandNames[o.brand]
      : by === "line"
        ? lineBySlug.get(o.line)!.name
        : by === "model"
          ? cards[o.model].name
          : shopNames[o.shop];
  const found = new Map<string, Part>();
  for (const row of rows) {
    const key = keyOf(row.offer);
    const s = found.get(key) ?? { key, name: nameOf(row.offer), rows: [] };
    s.rows.push(row);
    found.set(key, s);
  }
  const live = (x: { rows: Row[] }) => x.rows.some((y) => inStock(y.ship?.data) || queueOpen(y.turn?.data));
  return [...found.values()]
    .map((x, i) => ({ part: { ...x, rows: ordered(x.rows) }, i }))
    .sort((a, b) => Number(live(b.part)) - Number(live(a.part)) || a.i - b.i)
    .map((x) => x.part);
}
/**
 * One row per listing: name, how it is bought, the reading and its time, the price against NVIDIA's, and the way
 * out to the retailer. Long tables are grouped, with the listings in stock first, and fold after `limit` rows.
 */
export function ListingTable({
  r,
  cells = r.cells,
  title,
  group,
  id = "stock",
  limit = 24,
  empty,
  more,
}: {
  r: Report;
  cells?: Cell[];
  title?: string;
  group?: Sort;
  id?: string;
  limit?: number;
  empty?: string;
  more?: [string, string];
}) {
  const rows = rowsOf(cells);
  const titleText =
    title ??
    (r.p.route === "queue" ? "Queue status" : r.p.route === "shipping" ? "Shipping offers" : "Latest stock checks");
  const link = more ? (
    <More href={more[1]}>{more[0]}</More>
  ) : (
    <More href={helpRoot + "/stock-checks"}>How we check</More>
  );
  if (!rows.length) {
    if (!empty) return null;
    return (
      <section className="ps-panel ps-results" id={id}>
        <div className="ps-between">
          <h2>{titleText}</h2>
          {link}
        </div>
        <p>{empty}</p>
      </section>
    );
  }
  const parts = sections(rows, rows.length > 6 ? group : undefined);
  // Whole groups stay together: the first ones fill the table, the rest wait behind one tap.
  const head: Part[] = [],
    rest: Part[] = [];
  let shown = 0;
  for (const part of parts) {
    if (!head.length || shown + part.rows.length <= limit) {
      head.push(part);
      shown += part.rows.length;
    } else rest.push(part);
  }
  const table = (list: Part[], extra = false) => (
    <table className="ps-data">
      <caption className="sr-only">
        {titleText}
        {extra ? ", continued" : ""}: each listing with its status, check time and price
      </caption>
      <thead>
        <tr>
          <th>Listing</th>
          <th>Buy via</th>
          <th>Status &amp; check time</th>
          <th>Item price</th>
          <th>Retailer link</th>
        </tr>
      </thead>
      {list.map((part) => {
        const t = tally(part.rows.flatMap((x) => [x.ship, x.turn].filter((c): c is Cell => !!c)));
        return (
          <tbody key={part.key}>
            {part.name && (
              <tr className="gpu-group">
                <th colSpan={5} scope="colgroup">
                  {part.name}
                  <small>
                    {plural(part.rows.length, "listing")}
                    {t.open.length ? " · " + t.open.length + " in stock" : ""}
                    {t.inLine.length ? " · queue open" : ""}
                  </small>
                </th>
              </tr>
            )}
            <ListingRows r={r} rows={part.rows} />
          </tbody>
        );
      })}
    </table>
  );
  const hidden = rest.reduce((n, x) => n + x.rows.length, 0);
  return (
    <section className="ps-panel ps-results" id={id}>
      <div className="ps-between">
        <h2>{titleText}</h2>
        {link}
      </div>
      {table(head)}
      {hidden > 0 && (
        <details className="ps-expand">
          <summary>More listings · {hidden}</summary>
          {table(rest, true)}
        </details>
      )}
      <p className="ps-small">
        Only dated results reflect a recent public check. A third-party offer is a marketplace seller on the retailer’s
        page: it is not counted as stock and never triggers an alert. Prices exclude tax and delivery.
      </p>
    </section>
  );
}
/** Only what can be bought or queued for right now, cheapest first. The full lists live on the narrower pages. */
export function OpenNow({ r, group }: { r: Report; group?: Sort }) {
  const keys = new Set([...r.available, ...r.inLine].map((c) => c.offer.key));
  return (
    <ListingTable
      r={r}
      id="in-stock"
      cells={r.cells.filter((c) => keys.has(c.offer.key))}
      title="In stock right now"
      group={group}
      limit={18}
      empty={
        r.known.length
          ? "No tracked listing shows stock from the retailer itself in the latest checks. The tables below show what each group last showed."
          : "No tracked listing shows stock from the retailer itself."
      }
    />
  );
}
export function RetailerChecks({ seller: s, method, model: m }: { seller: Seller; method?: Route; model?: Model }) {
  const guide = sellerGuide[s];
  const ways: Route[] = method ? [method] : s === "best-buy" ? ["shipping", "queue"] : ["shipping"];
  return (
    <section className="ps-panel">
      <div className="ps-between">
        <h2>Buying at {theShop(s)}</h2>
        <More href={guide.source[1]}>{guide.source[0]}</More>
      </div>
      <p>{guide.lead}</p>
      <ol className="ps-checklist">
        {guide.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="ps-ways">
        {ways.map((path) => (
          <div className="ps-row" key={path}>
            <span className="ps-copy">
              <b className="ps-inline">
                <Icon name={path} size={17} />
                {routeLabel[path]}
              </b>
              <small>{pathChecks[path].test}</small>
            </span>
            <span className="ps-copy ps-rate">
              <strong>{cadence[s].paid < cadence[s].regular ? "Faster" : "Standard"}</strong>
              <small>Paid checks</small>
            </span>
            <More href={method ? (m ? listingPath(m, s) : retailerPath(s)) : methodPath(path)}>Details</More>
          </div>
        ))}
      </div>
      <p className="ps-small">
        {guide.caveat} Check schedules are targets when tracking is available. Confirmation and delivery take additional
        time.
      </p>
    </section>
  );
}
function Timeline({ entries, caption }: { entries: Reading[]; caption: string }) {
  return (
    <table className="ps-data ps-archive">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th>Listing &amp; retailer</th>
          <th>Method</th>
          <th>Result when first seen</th>
          <th>Listed price</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((d) => {
          const o = byKey.get(d.key)!;
          return (
            <tr key={d.key + d.route + "-" + d.observed + d.state + (d.price ?? "")}>
              <th scope="row">
                <a href={listingPath(o.model, o.shop)}>{o.name}</a>
                <small>
                  {sellingPlace(d)} · {sellerGuide[o.shop].alias} {o.sku}
                </small>
                {d.state === "marketplace" && d.seller && d.seller !== shopNames[o.shop] && (
                  <small>Seller · {d.seller}</small>
                )}
              </th>
              <td>
                <span className="ps-inline">
                  <Icon name={d.route} size={15} />
                  {routeLabel[d.route]}
                </span>
              </td>
              <td>
                <Chip data={d} />
                <small>
                  <Stamp at={d.observed} />
                </small>
              </td>
              <td>
                {shownPrice(d.price)}
                {d.price && d.state !== "marketplace" ? <small>{versus(d.price, o.model)}</small> : null}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
function Folded({ rows, show, caption, word }: { rows: Reading[]; show: number; caption: string; word: string }) {
  return (
    <>
      <Timeline entries={rows.slice(0, show)} caption={caption} />
      {rows.length > show && (
        <details className="ps-expand">
          <summary>
            Earlier {word} · {Math.min(rows.length - show, 100)}
          </summary>
          <Timeline entries={rows.slice(show, show + 100)} caption={caption + ", earlier entries"} />
        </details>
      )}
    </>
  );
}
/** The record: stretches in which the retailer itself had a listing to buy, and on history pages every change. */
export function History({ r }: { r: Report }) {
  const { p, history, restocks, returns, latestHit, prices, lowest, mean } = r;
  const root =
    p.model && !p.otherModel
      ? p.seller && !p.otherSeller
        ? historyPath(p.model, p.seller)
        : historyPath(p.model)
      : p.seller && !p.otherSeller
        ? historyPath(undefined, p.seller)
        : historyRoot;
  const full = p.kind === "history";
  const show = full ? 40 : 8;
  const product = p.model && !p.otherModel ? p.model : undefined;
  const scope = !p.otherSeller && p.seller ? shopNames[p.seller] : undefined;
  const openings = returns.filter((d) => d.route === "queue").length;
  const back = returns.filter((d) => d.route === "shipping");
  return (
    <>
      <section className="ps-panel" id="history">
        <div className="ps-between">
          <h2>
            {scope ? scope + " · " : ""}
            {product ? cards[product].name + " " : ""}Restock history
          </h2>
          {p.path !== root && pageFor(root) ? (
            <More href={root}>More history</More>
          ) : (
            <More href={gpuRoot}>Live checks</More>
          )}
        </div>
        <dl className="ps-metrics">
          <Stat
            icon="history"
            title="Restocks on record"
            value={back.length.toLocaleString("en-US")}
            detail="Back in stock from the retailer itself"
          />
          <Stat
            title="Public records"
            value={history.length.toLocaleString("en-US")}
            detail="Every change, up to 30 days"
          />
          {product && p.route !== "queue" ? (
            <>
              <Stat
                title="Lowest in-stock price"
                value={lowest ? money(lowest) : "—"}
                detail={lowest ? versus(lowest, product) : "None on record"}
              />
              <Stat
                title={prices.length >= 30 ? "Mean in-stock price" : "In-stock price records"}
                value={prices.length >= 30 ? money(mean) : prices.length}
                detail={prices.length >= 30 ? plural(prices.length, "price record") : "Retailer itself only"}
              />
            </>
          ) : (
            <>
              <Stat
                title={p.route === "queue" || openings ? "Queue openings" : "Cards on record"}
                value={
                  p.route === "queue" || openings ? openings : new Set(back.map((h) => byKey.get(h.key)?.model)).size
                }
                detail={p.route === "queue" || openings ? "Best Buy" : plural(r.ms.length, "card") + " selected"}
              />
              <Stat
                title="Last restock"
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
        {restocks.length ? (
          <Folded
            rows={restocks}
            show={show}
            word="records"
            caption="Stretches in which the retailer itself had the listing to buy, newest first, Eastern time"
          />
        ) : (
          <p>No in-stock record for this selection yet. This does not establish a sellout.</p>
        )}
        <p className="ps-small">
          One entry per stretch in which the retailer itself had the listing to buy at one price. Repeated checks count
          once. A stretch counts as a restock only when the reading before it showed the listing as not for sale.
          Third-party offers are never listed here.{" "}
          {restocks.length > show + 100 && "Only the latest " + (show + 100) + " rows are displayed. "}A stock report
          does not prove a sale.
        </p>
      </section>
      {full && history.length > 0 && (
        <section className="ps-panel" id="changes">
          <div className="ps-between">
            <h2>Every recorded change</h2>
            <More href={helpRoot + "/stock-checks"}>How we check</More>
          </div>
          <Folded
            rows={history}
            show={20}
            word="changes"
            caption="Every public status change in the last 30 days, newest first, Eastern time"
          />
          <p className="ps-small">
            Only first readings and changes are listed, sellouts and third-party offers included. A listed price after a
            sellout is not an offer.
          </p>
        </section>
      )}
    </>
  );
}
/** How far the in-stock prices of each line or brand sit from NVIDIA's price, in the latest checks. */
export function SpreadTable({ r, by, title }: { r: Report; by: "brand" | "line"; title: string }) {
  const groups = groupsOf(r, by, r.shipment);
  if (!groups.length) return null;
  const range = (low: number, high: number, show: (n: number) => string) =>
    low === high ? show(low) : show(low) + " – " + show(high);
  return (
    <section className="ps-panel">
      <div className="ps-between">
        <h2>{title}</h2>
        <More href={helpRoot + "/over-msrp"}>Why prices differ</More>
      </div>
      <table className="ps-rate-table">
        <caption className="sr-only">{title}: listings in stock from the retailer itself and their price range</caption>
        <thead>
          <tr>
            <th>{by === "brand" ? "Brand" : "Product line"}</th>
            <th>In stock</th>
            <th>In-stock price</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const t = tally(g.cells);
            const costs = t.open.flatMap((c) => (c.data!.price ? [c.data!.price] : []));
            const model = g.cells[0].offer.model;
            const single = g.cells.every((c) => c.offer.model === model);
            return (
              <tr key={g.key}>
                <th scope="row">{g.href ? <a href={g.href}>{g.name}</a> : g.name}</th>
                <td>
                  {t.open.length} of {t.tracked}
                </td>
                <td>
                  {costs.length ? range(Math.min(...costs), Math.max(...costs), money) : "—"}
                  {costs.length > 0 && single && (
                    <small>
                      {range(Math.min(...costs), Math.max(...costs), (n) =>
                        versus(n, model).replace(" vs NVIDIA’s price", ""),
                      )}{" "}
                      vs NVIDIA’s price
                    </small>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="ps-small">
        Latest public checks, sold by the retailer itself. A dash means no listing of the group is in stock right now.
      </p>
    </section>
  );
}
/** What each preset would let through right now: the listings in stock from a retailer itself at or under it. */
export function LimitTable({ r, m }: { r: Report; m: Model }) {
  const open = r.available.filter((c) => c.offer.model === m && c.data!.price);
  return (
    <section className="ps-panel" id="limits">
      <div className="ps-between">
        <h2>{cards[m].name} price limit presets</h2>
        <More href={helpRoot + "/price-limits"}>How limits work</More>
      </div>
      <table className="ps-rate-table">
        <caption className="sr-only">
          Price limit presets for the {cards[m].name} and the listings in stock under each
        </caption>
        <thead>
          <tr>
            <th>Preset</th>
            <th>Limit</th>
            <th>In stock at or under it now</th>
          </tr>
        </thead>
        <tbody>
          {presets(m).map((preset) => {
            const cap = capAt(m, preset.percent);
            const standard = preset.percent === cards[m].capPercent;
            return (
              <tr key={preset.label}>
                <th scope="row">
                  {preset.percent === 0 ? "NVIDIA’s price" : preset.percent === null ? "Any price" : preset.label}
                  {standard && <small>Default</small>}
                </th>
                <td>{preset.percent === null ? "No limit" : money(cap)}</td>
                <td>{plural(open.filter((c) => c.data!.price! <= cap).length, "listing")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="ps-small">
        Counts use the latest public checks and only listings the retailer itself sells. An exact amount can be typed in
        place of a preset.
      </p>
    </section>
  );
}
export function PriceGrid({ r }: { r: Report }) {
  return (
    <section className="ps-panel">
      <div className="ps-between">
        <h2>US price comparison</h2>
        <More href={msrpSource}>NVIDIA’s prices</More>
      </div>
      <div className="ps-prices">
        {r.ms.map((m) => {
          const t = tally(r.shipment.filter((c) => c.offer.model === m));
          const costs = t.open.flatMap((c) => (c.data!.price ? [c.data!.price] : []));
          const low = costs.length ? Math.min(...costs) : 0,
            high = costs.length ? Math.max(...costs) : 0;
          const best = t.best;
          return (
            <article key={m} className="ps-price-set">
              <a href={pricePath(m)} className="ps-inline">
                <h3>{cards[m].name}</h3>
                <Icon name="next" size={16} />
              </a>
              <dl className="ps-metrics">
                <Stat title="NVIDIA’s price" value={retailList(m)} detail={"Launched " + cards[m].launched} />
                <Stat
                  title="In-stock low"
                  value={low ? money(low) : "—"}
                  detail={best ? shopNames[best.offer.shop] : "None in stock now"}
                />
                <Stat
                  title="In-stock high"
                  value={high ? money(high) : "—"}
                  detail={plural(t.open.length, "listing") + " in stock"}
                />
                <Stat
                  title="Default alert limit"
                  value={capLabel(defaultCap(m))}
                  detail={"+" + cards[m].capPercent + "% over NVIDIA’s price"}
                />
              </dl>
              {best && (
                <p className="ps-small">
                  {money(low)} is {against(low, m)}: {best.offer.name} at {theShop(best.offer.shop)}.
                </p>
              )}
              <p>
                Limit presets:{" "}
                {join(
                  presets(m).map((x) =>
                    x.percent === null ? "any price" : x.percent === 0 ? "NVIDIA’s price" : x.label,
                  ),
                )}
                .{" "}
                <a className="ps-link" href={pricePath(m) === r.p.path ? helpRoot + "/price-limits" : pricePath(m)}>
                  {pricePath(m) === r.p.path ? "How limits work" : "Prices by retailer"}
                </a>
              </p>
            </article>
          );
        })}
      </div>
      <p className="ps-small">
        Based on the latest public checks. In-stock prices count only listings the retailer itself sells new.
        Marketplace sellers are left out. Prices exclude tax and delivery.
      </p>
    </section>
  );
}
/** Product lines of one card as links: all of them, one maker's, or the ones a retailer lists. */
export function LineLinks({ m, brand, shop, current }: { m: Model; brand?: Brand; shop?: Seller; current?: string }) {
  const own = cardLines(m, brand).filter((l) => !shop || listed(shop, m).some((o) => o.line === l.slug));
  if (!own.length) return null;
  return (
    <nav className="ps-chips" aria-label={cards[m].name + " product lines"}>
      {own.map((l) => (
        <a
          key={l.slug}
          href={shop && pageFor(lineShopPath(m, l.slug, shop)) ? lineShopPath(m, l.slug, shop) : linePath(m, l.slug)}
          aria-current={l.slug === current ? "page" : undefined}
        >
          {founders(l) ? "Founders Edition" : brand ? l.name.slice(brandNames[brand].length + 1) : l.name}
        </a>
      ))}
    </nav>
  );
}
