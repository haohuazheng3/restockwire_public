import type { ReactNode } from "react";
import { type Group, groupInfo, groups, mintNames, money, shop } from "@/lib/gold/catalog";
import { type Listing, byKey, weights } from "@/lib/gold/listings";
import { limitAt, presets } from "@/lib/gold/limits";
import { defaultCap } from "@/lib/gold/rules";
import { ounceBase, shownWeights } from "@/lib/gold/match";
import { type Reading } from "@/lib/gold/signals";
import { type Stretch, carried } from "@/lib/gold/store";
import { mintListings, mintWeights, pageFor, weightLabel } from "@/lib/gold/pages";
import { recordDay } from "@/lib/gold/buyer";
import {
  type PriceMove,
  type Report,
  type Row,
  byOunce,
  median,
  plural,
  shownPrice,
  span,
  spans,
  status,
  time,
  versus,
} from "@/lib/gold/report";
import {
  helpRoot,
  itemPath,
  mintPath,
  mintWeightPath,
  pricePath,
  priceRoot,
  restockPath,
  restockRoot,
  typePath,
  weightPath,
} from "@/lib/gold/paths";
import { GroupImage, Icon, type IconName } from "./Bits";

/** Every link to Costco leaves through the redirect, so the page itself carries no retailer address. */
export const outbound = (l: Listing) => "/api/gold/go?offer=" + encodeURIComponent(l.key);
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
export function Chip({ data }: { data?: Reading }) {
  return (
    <span className="ps-chip" data-tone={data?.state === "available" ? "ok" : ""}>
      <i />
      {status(data)}
    </span>
  );
}
const openOf = (rows: Row[]) => rows.filter((x) => x.d?.state === "available");
/** One chip for a set of listings. */
export function GroupChip({ rows }: { rows: Row[] }) {
  const open = openOf(rows).length;
  const [tone, text] = open ? ["ok", open + " in stock"] : rows.some((x) => x.d) ? ["", "None in stock"] : ["", "Tracking"];
  return (
    <span className="ps-chip" data-tone={tone}>
      <i />
      {text}
    </span>
  );
}
export function Stat({ title, value, detail, icon }: { title: string; value: ReactNode; detail?: ReactNode; icon?: IconName }) {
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
const lowestOpen = (rows: Row[]) => {
  const costs = openOf(rows).flatMap((x) => (x.d!.price ? [x.d!.price] : []));
  return costs.length ? Math.min(...costs) : 0;
};
/** The four groups as tiles: our drawing, what is in stock and the lowest price per ounce Costco has now. */
export function GroupDeck({ r, detail = false }: { r: Report; detail?: boolean }) {
  return (
    <div className="ps-grid-4 ps-editions">
      {groups.map((g) => {
        const rows = r.all.filter((x) => x.l.group === g);
        const open = openOf(rows),
          low = lowestOpen(rows),
          oz = ounceBase(g, r.base);
        return (
          <article className="ps-tile ps-edition" key={g}>
            <a href={typePath(g)}>
              <GroupImage group={g} priority />
              <div className="ps-between">
                <h2>{groupInfo[g].name}</h2>
                <Icon name="next" size={17} />
              </div>
              <div className="ps-small">{groupInfo[g].sizes}</div>
            </a>
            <div className="ps-labels">
              <b>{oz ? money(oz) : "—"}</b>
              <small>{shop}’s lowest, per troy ounce</small>
            </div>
            {detail ? (
              <p>{groupInfo[g].blurb}</p>
            ) : (
              <div className="ps-deck-stock">
                <span>
                  <Icon name="shipping" size={16} />
                  {open.length ? plural(open.length, "listing") + " in stock" + (low ? " from " + money(low) : "") : "None in stock online"}
                </span>
                <span>
                  <Icon name="filter" size={16} />
                  {plural(rows.length, "listing")} tracked
                </span>
              </div>
            )}
            <div className="ps-buttons">
              <More href={typePath(g)}>Check stock</More>
              <a className="ps-link" href={pricePath(g)}>
                Prices
              </a>
            </div>
          </article>
        );
      })}
    </div>
  );
}
const order = (rows: Row[]) =>
  [...rows].sort(
    (a, b) =>
      Number(b.d?.state === "available") - Number(a.d?.state === "available") ||
      a.l.grams - b.l.grams ||
      a.l.name.localeCompare(b.l.name),
  );
function ListingRows({ r, rows, ounce }: { r: Report; rows: Row[]; ounce: boolean }) {
  return (
    <>
      {rows.map((row) => {
        const { l, d, oz } = row;
        const fresh = d && !carried(d);
        return (
          <tr key={l.key}>
            <th scope="row">
              {itemPath(l) !== r.p.path ? <a href={itemPath(l)}>{l.name}</a> : l.name}
              <small>
                {shop} item {l.sku} · {l.weight}
                {l.mint === "other" ? "" : " · " + mintNames[l.mint]}
              </small>
            </th>
            <td>
              <Chip data={d} />
              {fresh && (
                <small>
                  <Stamp at={d.observed} />
                </small>
              )}
            </td>
            <td>
              {shownPrice(fresh ? d.price : null)}
              {fresh && d.price ? <small>{versus(row, r.base)}</small> : null}
            </td>
            {ounce && <td>{fresh && oz ? money(oz) : "—"}</td>}
            <td>
              <a
                href={outbound(l)}
                aria-label={"View " + l.name + " at " + shop + ", item " + l.sku}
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
type Part = { key: string; name: string; rows: Row[] };
/** The listings of a page with their state, check time and price. Long lists are grouped and folded. */
export function ListingTable({
  r,
  rows = r.rows,
  title,
  id = "stock",
  by,
  limit = 14,
  empty,
  link,
  sorted = true,
}: {
  r: Report;
  rows?: Row[];
  title: string;
  id?: string;
  by?: "group" | "weight";
  limit?: number;
  empty?: string;
  link?: ReactNode;
  sorted?: boolean;
}) {
  const more = link ?? <More href={helpRoot + "/stock-checks"}>How we check</More>;
  if (!rows.length) {
    if (!empty) return null;
    return (
      <section className="ps-panel ps-results" id={id}>
        <div className="ps-between">
          <h2>{title}</h2>
          {more}
        </div>
        <p>{empty}</p>
      </section>
    );
  }
  const list = sorted ? order(rows) : rows;
  const ounce = new Set(rows.map((x) => x.l.grams)).size > 1 || rows[0].l.grams !== 31.1035;
  const parts: Part[] =
    by === "group"
      ? groups.flatMap((g) => {
          const part = list.filter((x) => x.l.group === g);
          return part.length ? [{ key: g, name: groupInfo[g].name, rows: part }] : [];
        })
      : by === "weight"
        ? weights.flatMap((w) => {
            const part = list.filter((x) => x.l.weightSlug === w.slug);
            return part.length ? [{ key: w.slug, name: w.name, rows: part }] : [];
          })
        : [{ key: "all", name: "", rows: list }];
  const named = parts.length > 1;
  const head: Part[] = [],
    rest: Part[] = [];
  let shown = 0;
  for (const part of named ? parts : [{ ...parts[0], rows: parts[0].rows.slice(0, limit) }]) {
    if (!head.length || shown + part.rows.length <= limit) {
      head.push(part);
      shown += part.rows.length;
    } else rest.push(part);
  }
  if (!named && parts[0].rows.length > limit) rest.push({ ...parts[0], rows: parts[0].rows.slice(limit) });
  const table = (items: Part[], extra = false) => (
    <table className="ps-data">
      <caption className="sr-only">
        {title}
        {extra ? ", continued" : ""}: each listing with its status, check time and price
      </caption>
      <thead>
        <tr>
          <th>Listing</th>
          <th>Status &amp; check time</th>
          <th>{shop}’s price</th>
          {ounce && <th>Per troy ounce</th>}
          <th>{shop} link</th>
        </tr>
      </thead>
      {items.map((part) => (
        <tbody key={part.key}>
          {named && (
            <tr className="gpu-group">
              <th colSpan={ounce ? 5 : 4} scope="colgroup">
                {part.name}
                <small>
                  {plural(part.rows.length, "listing")}
                  {openOf(part.rows).length ? " · " + openOf(part.rows).length + " in stock" : ""}
                </small>
              </th>
            </tr>
          )}
          <ListingRows r={r} rows={part.rows} ounce={ounce} />
        </tbody>
      ))}
    </table>
  );
  const hidden = rest.reduce((n, x) => n + x.rows.length, 0);
  return (
    <section className="ps-panel ps-results" id={id}>
      <div className="ps-between">
        <h2>{title}</h2>
        {more}
      </div>
      {table(head)}
      {hidden > 0 && (
        <details className="ps-expand">
          <summary>More listings · {hidden}</summary>
          {table(rest, true)}
        </details>
      )}
      <p className="ps-small">
        Only dated results reflect a recent public check. Prices are {shop}’s listed prices for members, before tax. A
        listing that is out of stock keeps the price {shop} last showed for it.
      </p>
    </section>
  );
}
/** Only what can be ordered right now, cheapest per ounce first. */
export function OpenNow({ r, rows = r.rows }: { r: Report; rows?: Row[] }) {
  const open = byOunce(openOf(rows));
  const rest = openOf(rows).filter((x) => !open.includes(x));
  return (
    <ListingTable
      r={r}
      id="in-stock"
      rows={[...open, ...rest]}
      sorted={false}
      title="In stock right now"
      limit={18}
      empty={
        rows.some((x) => x.d)
          ? "No listing here is in stock at " + shop + " online in the latest checks. The tables below show what each one last showed."
          : "No listing here is in stock at " + shop + " online."
      }
    />
  );
}
type Line = { key: string; name: string; href?: string; rows: Row[] };
/** One row per group, weight or mint: how many listings, what is in stock and the lowest price Costco has now. */
export function SummaryTable({ r, title, id, lines, head, link }: { r: Report; title: string; id: string; lines: Line[]; head: string; link?: ReactNode }) {
  return (
    <section className="ps-panel ps-results" id={id}>
      <div className="ps-between">
        <h2>{title}</h2>
        {link}
      </div>
      <table className="ps-data">
        <caption className="sr-only">{title}: listings, stock and lowest price</caption>
        <thead>
          <tr>
            <th>{head}</th>
            <th>Stock online</th>
            <th>In-stock low</th>
            <th>Lowest per troy ounce</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((x) => {
            const low = lowestOpen(x.rows),
              oz = byOunce(openOf(x.rows))[0];
            return (
              <tr key={x.key}>
                <th scope="row">
                  {x.href && x.href !== r.p.path ? <a href={x.href}>{x.name}</a> : x.name}
                  <small>{plural(x.rows.length, "listing")}</small>
                </th>
                <td>
                  <GroupChip rows={x.rows} />
                </td>
                <td>{low ? money(low) : "—"}</td>
                <td>
                  {oz ? money(oz.oz!) : "—"}
                  {oz && <small>{oz.l.name}</small>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="ps-small">In-stock figures count only listings {shop} has to order in the latest public checks.</p>
    </section>
  );
}
export const groupLines = (r: Report): Line[] =>
  groups.map((g) => ({ key: g, name: groupInfo[g].name, href: typePath(g), rows: r.all.filter((x) => x.l.group === g) }));
export const weightLines = (r: Report, rows = r.all): Line[] =>
  weights.flatMap((w) => {
    const part = rows.filter((x) => x.l.weightSlug === w.slug);
    return part.length
      ? [{ key: w.slug, name: weightLabel(w), href: pageFor(weightPath(w.slug)) ? weightPath(w.slug) : undefined, rows: part }]
      : [];
  });
export const mintLines = (r: Report, rows = r.all): Line[] =>
  (Object.keys(mintNames) as (keyof typeof mintNames)[]).flatMap((m) => {
    const part = rows.filter((x) => x.l.mint === m);
    return part.length && m !== "other" ? [{ key: m, name: mintNames[m], href: mintPath(m), rows: part }] : [];
  });
/** What each choice of price limit means today for a group, in dollars, weight by weight. */
export function LimitTable({ r, g }: { r: Report; g: Group }) {
  const shown = shownWeights(g, r.base).sort((a, b) => a.grams - b.grams);
  if (!shown.length) return null;
  const caps = presets.filter((x) => x.percent !== null);
  return (
    <section className="ps-panel ps-results" id="limits">
      <div className="ps-between">
        <h2>Price limits today · {groupInfo[g].short.toLowerCase()}</h2>
        <More href={helpRoot + "/price-limits"}>How limits work</More>
      </div>
      <table className="ps-data">
        <caption className="sr-only">The price each limit stands for today, by weight</caption>
        <thead>
          <tr>
            <th>Weight</th>
            {caps.map((x) => (
              <th key={x.label}>{x.percent === defaultCap ? x.label + " (default)" : x.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((w) => (
            <tr key={w.name}>
              <th scope="row">
                {w.name}
                <small>{plural(w.count, "listing")}</small>
              </th>
              {caps.map((x) => (
                <td key={x.label}>{money(limitAt(w.low, x.percent!))}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="ps-small">
        A limit is a percent over the lowest price {shop} has now for the same weight, so it follows {shop}’s gold
        price. Any price sends every restock in the group.
      </p>
    </section>
  );
}
/** Every listing with a price on one scale: dollars per troy ounce, lowest first. */
export function PriceTable({ r, title }: { r: Report; title: string }) {
  // What Costco has to order first, then the rest: each part lowest per ounce first.
  const priced = byOunce(r.rows);
  const open = priced.filter((x) => x.d!.state === "available");
  const rows = [...open, ...priced.filter((x) => !open.includes(x))];
  if (!rows.length)
    return (
      <section className="ps-panel ps-results" id="prices">
        <h2>{title}</h2>
        <p>The table fills in as {shop}’s prices are read.</p>
      </section>
    );
  const show = 25;
  const table = (items: Row[], extra = false) => (
    <table className="ps-data">
      <caption className="sr-only">
        {title}
        {extra ? ", continued" : ""}: listings in stock first, then by price per troy ounce, lowest first
      </caption>
      <thead>
        <tr>
          <th>Listing</th>
          <th>Per troy ounce</th>
          <th>{shop}’s price</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {items.map((row) => (
          <tr key={row.l.key}>
            <th scope="row">
              <a href={itemPath(row.l)}>{row.l.name}</a>
              <small>
                {shop} item {row.l.sku} · {row.l.weight}
              </small>
            </th>
            <td>{money(row.oz!)}</td>
            <td>
              {money(row.d!.price!)}
              <small>{versus(row, r.base)}</small>
            </td>
            <td>
              <Chip data={row.d} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <section className="ps-panel ps-results" id="prices">
      <div className="ps-between">
        <h2>{title}</h2>
        <More href={helpRoot + "/price-per-ounce"}>Price per ounce</More>
      </div>
      {table(rows.slice(0, show))}
      {rows.length > show && (
        <details className="ps-expand">
          <summary>More listings · {rows.length - show}</summary>
          {table(rows.slice(show), true)}
        </details>
      )}
      <p className="ps-small">
        Price per troy ounce = price × 31.1035 ÷ weight in grams. A listing that is out of stock keeps the price {shop}{" "}
        last showed for it, so compare the ones in stock first. Prices are before tax.
      </p>
    </section>
  );
}
const none = (what: string) => "No " + what + " is on record yet. RestockWire began reading " + shop + " gold on " + recordDay + ".";
function MoveRows({ moves }: { moves: PriceMove[] }) {
  return (
    <table className="ps-data ps-archive">
      <caption className="sr-only">Price changes on record, newest first</caption>
      <thead>
        <tr>
          <th>Listing</th>
          <th>When</th>
          <th>Price</th>
          <th>Change</th>
        </tr>
      </thead>
      <tbody>
        {moves.map((m) => {
          const delta = m.to - m.from;
          return (
            <tr key={m.l.key + m.at}>
              <th scope="row">
                <a href={itemPath(m.l)}>{m.l.name}</a>
                <small>
                  {shop} item {m.l.sku}
                </small>
              </th>
              <td>
                <Stamp at={m.at} />
              </td>
              <td>
                {money(m.to)}
                <small>was {money(m.from)}</small>
              </td>
              <td>
                {delta > 0 ? "+" : "−"}
                {money(Math.abs(delta))}
                <small>
                  {delta > 0 ? "+" : "−"}
                  {Math.abs(Math.round((delta * 1000) / m.from) / 10)}%
                </small>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
/** Each change of Costco's price on record for the listings of the page. */
export function PriceMoves({ r, full = false }: { r: Report; full?: boolean }) {
  const show = full ? 40 : 6;
  return (
    <section className="ps-panel ps-results" id="price-history">
      <div className="ps-between">
        <h2>Price changes on record</h2>
        {!full && <More href={priceRoot}>Prices</More>}
      </div>
      {r.moves.length ? (
        <>
          <MoveRows moves={r.moves.slice(0, show)} />
          {r.moves.length > show && (
            <details className="ps-expand">
              <summary>Earlier changes · {Math.min(r.moves.length - show, 100)}</summary>
              <MoveRows moves={r.moves.slice(show, show + 100)} />
            </details>
          )}
        </>
      ) : (
        <p>{none("price change")}</p>
      )}
      <p className="ps-small">A change is the first public reading in which {shop}’s price for a listing differed from the one before. Eastern time.</p>
    </section>
  );
}
function RestockRows({ rows, now }: { rows: Stretch[]; now: number }) {
  return (
    <table className="ps-data ps-archive">
      <caption className="sr-only">Restocks on record, newest first</caption>
      <thead>
        <tr>
          <th>Listing</th>
          <th>Back in stock</th>
          <th>{shop}’s price</th>
          <th>Stayed in stock</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((d) => {
          const l = byKey.get(d.key)!;
          return (
            <tr key={d.key + d.observed}>
              <th scope="row">
                <a href={itemPath(l)}>{l.name}</a>
                <small>
                  {shop} item {l.sku} · {l.weight}
                </small>
              </th>
              <td>
                <Stamp at={d.observed} />
              </td>
              <td>{shownPrice(d.price)}</td>
              <td>{d.until && d.until > d.observed ? span(Math.round((d.until - d.observed) / 1000)) : now - d.observed < 3600_000 * 24 * 14 ? "Still in stock" : "—"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
/** The record: each time Costco had a listing back to order. */
export function Restocks({ r, full = false, root = restockRoot }: { r: Report; full?: boolean; root?: string }) {
  const show = full ? 40 : 8;
  const link = pageFor(root) && root !== r.p.path ? root : restockRoot;
  return (
    <section className="ps-panel ps-results" id="restocks">
      <div className="ps-between">
        <h2>Restocks on record</h2>
        {!full && link !== r.p.path && <More href={link}>Restock history</More>}
      </div>
      {r.backs.length ? (
        <>
          <RestockRows rows={r.backs.slice(0, show)} now={r.at} />
          {r.backs.length > show && (
            <details className="ps-expand">
              <summary>Earlier restocks · {Math.min(r.backs.length - show, 100)}</summary>
              <RestockRows rows={r.backs.slice(show, show + 100)} now={r.at} />
            </details>
          )}
        </>
      ) : (
        <p>{none("restock")}</p>
      )}
      <p className="ps-small">
        A restock is the first public reading in which {shop} had a listing to order after it had none. Eastern time. An
        earlier restock doesn’t confirm stock now.
      </p>
    </section>
  );
}
/** How long listings stayed in stock after a restock. */
export function SellOuts({ r }: { r: Report }) {
  const done = spans(r);
  const secs = done.map((x) => x.sec);
  const mid = median(secs);
  return (
    <section className="ps-panel ps-results" id="sell-outs">
      <h2>How long a restock lasted</h2>
      {mid === undefined ? (
        <p>{none("sell-out")}</p>
      ) : (
        <>
          <dl className="ps-metrics">
            <Stat title="Median" value={span(mid)} detail={plural(done.length, "restock") + " that sold out"} icon="history" />
            <Stat title="Shortest" value={span(Math.min(...secs))} />
            <Stat title="Longest" value={span(Math.max(...secs))} />
            <Stat title="Restocks on record" value={r.backs.length} detail={"Since " + recordDay} />
          </dl>
          <RestockRows rows={done.slice(0, 40).map((x) => x.d)} now={r.at} />
        </>
      )}
      <p className="ps-small">
        Measured from the first public reading in which {shop} had the listing to order to the first in which it had
        none. Lengths come from public readings, so each one is approximate.
      </p>
    </section>
  );
}
/** One listing: the numbers that identify it. */
export function ItemFacts({ r }: { r: Report }) {
  const row = r.rows[0];
  const { l, d, oz } = row;
  const fresh = d && !carried(d);
  const troy = Math.round((l.grams / 31.1035) * 1000) / 1000;
  return (
    <section className="ps-panel" id="listing">
      <div className="ps-between">
        <h2>This listing</h2>
        <a href={outbound(l)} className="ps-link" target="_blank" rel="nofollow noopener noreferrer" aria-label={"View " + l.name + " at " + shop}>
          View at {shop} <span aria-hidden="true">↗</span>
        </a>
      </div>
      <dl className="ps-metrics">
        <Stat title="Status" value={<Chip data={d} />} detail={fresh ? <Stamp at={d.observed} /> : undefined} />
        <Stat
          title={shop + "’s price"}
          value={shownPrice(fresh ? d.price : null)}
          detail={fresh && d.price ? versus(row, r.base) || undefined : undefined}
          icon="price"
        />
        <Stat title="Per troy ounce" value={fresh && oz ? money(oz) : "—"} detail={l.weight + " · " + (l.grams === 31.1035 ? "1 troy ounce" : troy + " troy oz")} />
        <Stat title={shop + " item number"} value={l.sku} detail={l.mint === "other" ? groupInfo[l.group].one : mintNames[l.mint]} />
      </dl>
      <p className="ps-small">
        Alerts are set per group. Picking {groupInfo[l.group].short.toLowerCase()} covers this listing and every other{" "}
        {shop} listing of the group.
      </p>
    </section>
  );
}
export function Chips({ label, items, current }: { label: string; items: [string, string][]; current?: string }) {
  if (!items.length) return null;
  return (
    <nav className="ps-chips" aria-label={label}>
      {items.map(([name, href]) => (
        <a key={href} href={href} aria-current={href === current ? "page" : undefined}>
          {name}
        </a>
      ))}
    </nav>
  );
}
/** Other listings of the same weight and group, and the pages one level up. */
export function Siblings({ r }: { r: Report }) {
  const { l } = r.rows[0];
  const same = r.all.filter((x) => x.l.group === l.group && x.l.weightSlug === l.weightSlug && x.l.key !== l.key);
  const up: [string, string][] = [[groupInfo[l.group].name, typePath(l.group)]];
  if (pageFor(weightPath(l.weightSlug))) up.push([l.weight + " gold", weightPath(l.weightSlug)]);
  if (l.mint !== "other") {
    up.push([mintNames[l.mint], mintPath(l.mint)]);
    if (pageFor(mintWeightPath(l.mint, l.weightSlug))) up.push([mintNames[l.mint] + " " + l.weight, mintWeightPath(l.mint, l.weightSlug)]);
  }
  up.push(["Restock history", pageFor(restockPath(l.group)) ? restockPath(l.group) : restockRoot]);
  return (
    <>
      {same.length > 0 && <ListingTable r={r} rows={same} id="same-weight" title={"Other " + l.weight + " " + groupInfo[l.group].short.toLowerCase()} limit={8} />}
      <section className="ps-panel">
        <h2>Where this listing belongs</h2>
        <Chips label="Pages that include this listing" items={up} />
      </section>
    </>
  );
}
export const mintWeightChips = (m: keyof typeof mintNames): [string, string][] =>
  m === "other" ? [] : mintWeights(m).flatMap(({ w }) => (pageFor(mintWeightPath(m, w.slug)) ? [[mintNames[m] + " " + w.name, mintWeightPath(m, w.slug)] as [string, string]] : []));
export const mintCount = (m: keyof typeof mintNames) => (m === "other" ? 0 : mintListings(m).length);
