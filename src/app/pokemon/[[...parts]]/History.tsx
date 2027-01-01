import { history, offerHistory } from "@/lib/pokemon/publicRead";
import { durationRange as range, elapsed as duration, medianRange as windowMedian, weeklyFacts, pastSignal } from "@/lib/pokemon/retailHistory";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { StockIcon } from "@/components/stock/StockIcon";
import { Faq } from "@/components/seo/Faq";
import { JsonLd } from "@/components/seo/JsonLd";
import { base, listings, retailers, shops, type Listing } from "@/lib/pokemon/catalog";
import { forListings, median, trends, type HistorySnapshot, type Observation } from "@/lib/pokemon/history";
import { historyPath, selloutPath, available, timingPath, help, type PageInfo } from "@/lib/pokemon/pages";
import { retailerHistory } from "@/lib/pokemon/pages";
import { RecordTable } from "./RecordTable";
import { EarlierReports } from "./EarlierReports";
import { groupReports } from "@/lib/pokemon/reportArchive";
import { priceGuidePath } from "@/lib/pokemon/prices";
import { directoryPath } from "@/lib/pokemon/costcoDirectory";
import { CurrentNotices, RecentNotices, releaseFeed } from "./Releases";

const et = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "America/New_York",
  timeZoneName: "short",
});
export function Stamp({ time }: { time: number }) {
  return <time dateTime={new Date(time).toISOString()}>{et.format(time)}</time>;
}
const money = (c: number) => "$" + (c / 100).toFixed(2);
const count = (n: number, label: string) => n + " " + label + (n === 1 ? "" : "s");
const anchor = "inline-flex min-h-10 items-center text-sm font-semibold text-accent hover:underline";
const price = (e: Observation) =>
  e.price == null
    ? "No price recorded"
    : money(e.price) + (e.msrp === true ? " · At or below MSRP" : e.msrp === false ? " · Above MSRP" : "");
export function period(data: NonNullable<HistorySnapshot>) {
  return new Date(data.since).toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
function Bars({ rows }: { rows: { label: string; n: number }[] }) {
  const peak = Math.max(1, ...rows.map((r) => r.n));
  return (
    <ul className="space-y-2">
      {rows.map(({ label, n }) => (
        <li key={label} className="grid grid-cols-[6rem_1fr_2rem] items-center gap-2 text-xs">
          <span>{label}</span>
          <span className="h-2 overflow-hidden rounded-full bg-[var(--fill-1)]">
            <span className="block h-full rounded-full bg-accent" style={{ width: (100 * n) / peak + "%" }} />
          </span>
          <span className="text-right tabular-nums">{n}</span>
        </li>
      ))}
    </ul>
  );
}
export function Patterns({ rows }: { rows: Observation[] }) {
  const pattern = trends(rows);
  if (!pattern) return null;
  return (
    <section className="pane space-y-3 p-5">
      <h2 className="text-lg font-semibold">When did stock return?</h2>
      <p className="text-sm text-ink-2">{pattern.n} recorded returns · US Eastern · Past observations only</p>
      <p className="text-sm">Monday–Friday · {pattern.days.slice(1,6).reduce((n,d) => n + d.n, 0)} returns.
        {" "}Saturday–Sunday · {pattern.days[0].n + pattern.days[6].n} returns. These totals cover different numbers of days.</p>
      <div className="grid gap-5 sm:grid-cols-2">
        <Bars rows={pattern.days} />
        <Bars rows={pattern.hours} />
      </div>
    </section>
  );
}
function Earlier({ e }: { e: Observation }) {
  const signal = pastSignal(e);
  if (!signal) return <>Earlier record</>;
  return <>Stock signal {duration(signal.delta)} later</>;
}

export function Log({ rows, sellout = false }: { rows: Observation[]; sellout?: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {rows.map((e) => (
        <li key={e.l.key + e.time} className="grid items-center gap-1 py-3 sm:grid-cols-[1fr_auto] sm:gap-5">
          <div>
            <Link href={e.l.path} className="font-semibold hover:text-accent">
              {e.l.product.title}
              {e.l.variant ? " · " + e.l.variant : ""} →
            </Link>
            <p className="mt-1 text-xs text-ink-2">
              {retailers[e.l.store]} · {e.l.sku} · <Stamp time={e.time} />
            </p>
          </div>
          <div className="text-sm font-medium tabular-nums sm:text-right">
            {sellout && e.window ? range(e.window) : price(e)}
            <p className="text-xs font-normal text-ink-2">
              {sellout
                ? price(e)
                : e.prior
                  ? <Earlier e={e} />
                  : e.window
                    ? "Until out of stock · " + range(e.window)
                    : "No measured end"}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
function Totals({ tiles }: { tiles: [string, number | string][] }) {
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {tiles.map(([label, v], i) => (
        <div
          key={label}
          className={"rounded-2xl bg-[var(--fill-1)] p-3 sm:p-4 " + (i === 2 ? "col-span-2 sm:col-span-1" : "")}
        >
          <dt className="text-xs font-semibold text-ink-2">{label}</dt>
          <dd className="display mt-1 text-xl tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function HistoryCard({
  data,
  items,
  context,
  detail = false,
}: {
  data: HistorySnapshot;
  items: Listing[];
  context: string;
  detail?: boolean;
}) {
  if (!items.length) return null;
  const rows = forListings(data?.events ?? [], items);
  const latest = rows[0];
  const current = rows.filter((r) => !r.prior);
  const priced = current.filter((r) => r.msrp !== null);
  const closed = current.filter((r) => r.window);
  const middle = windowMedian(closed);
  const same = items.length === 1;
  const gaps = same ? current.slice(1).map((r, i) => current[i].time - r.time) : [];
  const interval = median(gaps);
  return (
    <>
      <section className="pane space-y-2 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <h2 className="flex items-center gap-2 font-semibold">
            <StockIcon name="log" className="text-accent" />
            Online restocks · {context}
          </h2>
          <Link href={items.every(l => l.store === items[0].store) ? retailerHistory(items[0].store) : historyPath} className={anchor}>
            {items.every(l => l.store === items[0].store) ? retailers[items[0].store] : "US"} history →
          </Link>
        </div>
        {!data ? (
          <p className="text-sm text-ink-2">Past restock dates are in the history.</p>
        ) : (
          <>
            {latest ? (
              <>
                <Log rows={rows.slice(0, detail ? 4 : 2)} />
                {detail && rows.length > 4 && <details className="rw-disclosure">
                  <summary>Earlier restocks · {rows.length - 4}</summary>
                  <Log rows={rows.slice(4)} />
                </details>}
              </>
            ) : (
              <p className="text-sm text-ink-2">
                No confirmed return recorded since {period(data)}. An item already in stock can have no restock history.
              </p>
            )}
            {current.length > 0 && (
              <p className="text-xs text-ink-2">
                Since {period(data)} · {count(current.length, "return")}
                {priced.length > 0
                  ? " · " +
                    priced.filter((r) => r.msrp).length +
                    " of " +
                    priced.length +
                    " priced returns at or below MSRP"
                  : ""}
              </p>
            )}
            {interval !== null && (
              <p className="text-sm">
                Median gap · {duration(interval, Math.round)} across {gaps.length} intervals
              </p>
            )}
            {detail && rows.length > 0 && (
              <Link href={selloutPath} className={anchor}>
                {middle
                  ? "Median time to sell out · " + middle + " (" + closed.length + " windows)"
                  : "How long did stock last?"}{" "}
                →
              </Link>
            )}
          </>
        )}
      </section>
      {detail && <Patterns rows={rows} />}
    </>
  );
}

export async function HistoryView({ page }: { page: PageInfo }) {
  const sellout = page.kind === "sellout";
  const [data, feed, market] = await Promise.all([history(), sellout ? null : releaseFeed(), sellout ? null : offerHistory()]);
  const week = data && weeklyFacts(data, listings);
  const rows = data?.events ?? [];
  const measured = rows.filter((r) => r.window);
  const shown = sellout ? measured : rows;
  const current = rows.filter((r) => !r.prior);
  const priced = current.filter((r) => r.msrp !== null);
  const med = windowMedian(measured);
  const recent = shown.slice(0, 30);
  const reported = sellout ? null : groupReports({ subject: "Pokémon cards at US retailers", rows: listings });
  const title = sellout ? "RestockWire Pokémon Sellout Tracker" : "RestockWire Pokémon Restock History";
  const intro = !data
    ? "Check current US offers below."
    : sellout
      ? med
        ? "After RestockWire confirmed a return, the median time to an out-of-stock reading was " +
          med +
          " across " +
          measured.length +
          " measured US listings and drops."
        : measured.length
          ? "We’ve measured " +
            count(measured.length, "sellout window") +
            ". See the individual ranges below. A typical time needs at least 30 completed observations."
          : "We can’t give a reliable sellout time yet. A listing needs a confirmed return followed by a clear out-of-stock reading."
      : current.length
        ? "RestockWire recorded " +
          count(current.length, "online return") +
          " since " +
          period(data) +
          ". " +
          (priced.length
            ? priced.filter((e) => e.msrp).length +
              " of " +
              priced.length +
              " priced returns were at or below the current US MSRP."
            : "")
        : rows.length
          ? "RestockWire retained the last confirmed return for " +
            count(rows.length, "US listing") +
            ". Earlier records lack a verified sellout time. New records track price and duration where available."
          : "No returns recorded yet. A return counts once when a monitored listing becomes eligible again.";
  const fastest = listings
    .flatMap((l) => {
      const matching = measured.filter((r) => r.l.key === l.key);
      const value = windowMedian(matching);
      return value ? [{ l, n: matching.length, value, lo: median(matching.map((r) => r.window!.lo))! }] : [];
    })
    .sort((a, b) => a.lo - b.lo);
  return (
    <>
      <section className="pane space-y-4 p-5 sm:p-7">
        <div className="flex items-center gap-2 text-sm font-semibold text-accent">
          <StockIcon name={sellout ? "time" : "log"} />
          {title}
        </div>
        <p className="max-w-3xl text-lg font-medium leading-snug" data-pokemon-verdict="">{intro}</p>
        {data && (
          <>
            <Totals
              tiles={
                sellout
                  ? [
                      ["Measured windows", measured.length],
                      ["Listings", new Set(measured.map((r) => r.l.key)).size],
                      ["Median after confirmation", med ?? "Under 30 windows"],
                    ]
                  : [
                      ["New returns", current.length],
                      ["Earlier records", rows.length - current.length],
                      [
                        "At or below MSRP",
                        priced.length
                          ? priced.filter((e) => e.msrp).length + " of " + priced.length + " priced"
                          : "No priced returns",
                      ],
                    ]
              }
            />
            <p className="text-xs text-ink-2">
              Recording since {period(data)} · Through <Stamp time={data.asOf} /> · Up to 30 days
            </p>
          </>
        )}
        <nav className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <a className={anchor} href="#offer-history">All price &amp; seller histories ↓</a>
          <Link className="btn btn-primary btn-sm" href={available}>
            See latest stock checks
          </Link>
          <Link className={anchor} href={sellout ? historyPath : selloutPath}>
            {sellout ? "Restock history" : "Sellout tracker"} →
          </Link>
          <Link className={anchor} href={sellout ? timingPath : priceGuidePath}>
            {sellout ? "How fast are alerts?" : "Check MSRP"} →
          </Link>
        </nav>
      </section>
      <nav className="grid grid-cols-2 gap-2 sm:grid-cols-5" aria-label="Retailer restock history">
        {shops.map(shop => <Link key={shop} className="pane pane-hover p-3 text-sm" href={retailerHistory(shop)}>
          <span className="block font-semibold text-accent">{retailers[shop]} →</span>
          <span className="text-xs text-ink-2">{data ? count((sellout ? measured : current).filter(r => r.l.store === shop).length, sellout ? "window" : "return") : "View records"}</span>
        </Link>)}
      </nav>
      {week && !sellout && <section className="pane space-y-3 p-4 sm:p-6">
        <h2 className="text-lg font-semibold">Which boxes came back in stock this week?</h2>
        <p className="text-sm text-ink-2">
          RestockWire confirmed {count(week.count, "shipping return")} across {count(week.productCount, "product")} since <Stamp time={week.since} />.
          {" "}Up to seven days of public records, one return per retailer item number each time it comes back.
        </p>
        {week.products.length > 0 && <ul className="divide-y divide-line">
          {week.products.map(({product, n, last, stores}) => <li key={product.id}>
            <Link href={product.path + "#shipping-record"} className="flex items-center justify-between gap-4 py-3 text-sm hover:text-accent">
              <span className="font-medium">{product.title} →
                <span className="block text-xs leading-relaxed text-ink-2">{[...stores].map(s=>retailers[s]).join(", ")} · Last <Stamp time={last} /></span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums">{count(n, "return")}</span>
            </Link>
          </li>)}
        </ul>}
      </section>}
      {sellout && (
        <section className="pane space-y-3 p-5">
          <h2 className="text-lg font-semibold">What does the range mean?</h2>
          <ol className="grid gap-2 sm:grid-cols-3">
            {[
              ["1", "Stock confirmed", "The clock starts on the public confirmation."],
              ["2", "Last seen in stock", "The offer was still available at this check."],
              ["3", "First out-of-stock reading", "The offer disappeared between these two checks."],
            ].map(([i, label, text]) => (
              <li key={i} className="rounded-xl bg-[var(--fill-1)] p-4">
                <span className="mr-2 font-bold text-accent">{i}</span>
                <strong>{label}</strong>
                <p className="mt-1 text-sm text-ink-2">{text}</p>
              </li>
            ))}
          </ol>
          <p className="text-sm text-ink-2">
            A 0-second lower bound means the next check already showed no stock. We can’t see the retailer’s exact sale
            time.
          </p>
        </section>
      )}
      {sellout && <Link href={retailerHistory("amazon") + "#amazon-observations"} className={anchor}>
        What happened after five Amazon restocks in December 2026? →
      </Link>}
      {recent.length > 0 && (
        <>
          <JsonLd
            data={{
              "@context": "https://schema.org",
              "@type": "ItemList",
              name: title,
              url: base + page.path,
              numberOfItems: recent.length,
              itemListElement: recent.map((r, i) => ({
                "@type": "ListItem",
                position: i + 1,
                name:
                  retailers[r.l.store] +
                  " · " +
                  r.l.product.title +
                  " · " +
                  et.format(r.time) +
                  (sellout && r.window ? " · " + range(r.window) : ""),
                url: base + r.l.path,
              })),
            }}
          />
          <section className="pane p-5">
            <h2 className="text-xl font-semibold">{sellout ? "Measured sellout windows" : "Most recent returns"}</h2>
            <p className="my-1 text-sm text-ink-2">
              Showing {recent.length} of {shown.length} · Historical observations only
            </p>
            <Log rows={recent} sellout={sellout} />
          </section>
        </>
      )}
      {!sellout && <RecordTable items={listings} archive={data} market={market} />}
      {feed && <CurrentNotices rows={feed.current} hideEmpty />}
      {feed && <RecentNotices rows={feed.past} expanded />}
      {!sellout && <Patterns rows={current} />}
      {reported && <EarlierReports view={reported} path={page.path} />}
      {sellout && fastest.length > 0 && (
        <section className="pane space-y-3 p-5">
          <h2 className="text-lg font-semibold">Median window by listing</h2>
          {fastest.map((f) => (
            <Link key={f.l.key} href={f.l.path} className="block text-sm text-accent">
              {f.l.product.title} · {retailers[f.l.store]} {f.l.variant} · {f.n} windows · {f.value} →
            </Link>
          ))}
        </section>
      )}
      {data && (
        <section className="pane space-y-3 p-5">
          <h2 className="text-lg font-semibold">US retailers since {period(data)}</h2>
          <table className="w-full text-left text-sm tabular-nums">
            <thead>
              <tr className="text-xs text-ink-2">
                <th>Store</th>
                <th>Returns</th>
                <th>{sellout ? "Measured" : "At or below MSRP"}</th>
              </tr>
            </thead>
            <tbody>
              {shops.map((shop) => {
                const subset = current.filter((r) => r.l.store === shop);
                const tagged = subset.filter((e) => e.msrp !== null);
                return (
                  <tr key={shop} className="border-t border-line">
                    <td>
                      <Link href={retailerHistory(shop)} className={anchor}>
                        {retailers[shop]} →
                      </Link>
                    </td>
                    <td>{subset.length}</td>
                    <td>
                      {sellout
                        ? subset.filter((e) => e.window).length
                        : tagged.length
                          ? tagged.filter((e) => e.msrp).length + " of " + tagged.length
                          : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="text-xs text-ink-2">
            One event per retailer SKU returning to stock. Earlier records are excluded. A dash means no comparable
            price.
          </p>
        </section>
      )}
      <Faq
        title="Reading the data"
        items={
          sellout
            ? [
                {
                  q: "Why are some restocks missing a sellout time?",
                  a: "A window counts only when its start and its end were both observed, with the same seller throughout. Open offers stay out. A missing Amazon featured offer alone does not count as a sellout.",
                },
                {
                  q: "Will faster checks guarantee a purchase?",
                  a: "No. Faster checks can shorten the wait to detect stock. Confirmation, delivery, your response and checkout all take time. Costco checks follow a separate schedule.",
                },
              ]
            : [
                {
                  q: "Can you predict the next Pokémon drop?",
                  a: "No. We show weekday and time-of-day counts after 30 records in the current window. Retailers can change schedules, and short drops between checks can go unseen.",
                },
                {
                  q: "Do release alerts count as restocks?",
                  a: "No. Drawings, queues, preorders, invitations and price drops alone don’t count. A restock needs two checks confirming a direct online offer.",
                },
                {
                  q: "How does Costco compare?",
                  a: "The online feed reports orderability without price. Local warehouse reports are tracked separately for item 2007495. Neither a local report nor a waiting room counts as an online return.",
                },
                ...(reported?.answers ?? []),
              ]
        }
      />
      <nav className="flex flex-wrap gap-x-5">
        <Link href={directoryPath} className={anchor}>
          Costco warehouse history →
        </Link>
        <Link href={help + "/msrp-alerts"} className={anchor}>
          Get alerts at MSRP →
        </Link>
      </nav>
    </>
  );
}
