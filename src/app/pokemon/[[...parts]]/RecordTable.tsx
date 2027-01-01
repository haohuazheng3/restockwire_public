import { PendingLink as Link } from "@/components/ui/PendingLink";
import { StockIcon } from "@/components/stock/StockIcon";
import { retailers, type Listing } from "@/lib/pokemon/catalog";
import { retailerHistory } from "@/lib/pokemon/pages";
import type { HistorySnapshot } from "@/lib/pokemon/history";
import type { MarketData, Timeline } from "@/lib/pokemon/offerHistory";
import {
  compareEvidence,
  difference,
  durationRange,
  elapsed,
  listingEvidence,
  observedSpan,
  pastSignal,
  usd,
  type Evidence,
} from "@/lib/pokemon/retailHistory";
import { RecordSearch } from "./RecordSearch";

const stamp = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
const time = (ms: number) => {
  const parts = stamp.formatToParts(ms);
  const year = parts.findIndex((p) => p.type === "year");
  return (
    <time dateTime={new Date(ms).toISOString()}>
      {parts
        .slice(0, year + 1)
        .map((p) => p.value)
        .join("")}{" "}
      <span className="inline-block whitespace-nowrap">
        {parts
          .slice(year + 2)
          .map((p) => p.value)
          .join("")}{" "}
        ET
      </span>
    </time>
  );
};
const label = "block text-xs leading-relaxed text-ink-2";
const name = (l: Listing) => retailers[l.store] + (l.variant ? " · " + l.variant : "") + " · " + l.sku;

function returnFact(r: Evidence) {
  const last = r.last ?? r.earlier;
  const early = last && pastSignal(last);
  return last ? (
    <>
      {time(last.time)}
      <span className={label}>
        {early
          ? "Seen again " + elapsed(early.delta) + " later"
          : last.prior
            ? "Earlier record · Time only"
            : [last.price ? usd(last.price) : "", last.window ? durationRange(last.window) : "End unmeasured"]
                .filter(Boolean)
                .join(" · ")}
      </span>
    </>
  ) : (
    <span className="text-ink-2">None recorded</span>
  );
}

function priceFact(r: Evidence) {
  const sold = r.market?.latest;
  const post = r.retailer?.latest;
  const quote = sold && (!post || sold.last >= post.last) ? sold : post;
  const spot = r.data?.spots.find((s) => s.listing === r.l.key && s.kind === "catalog");
  if (quote)
    return (
      <>
        {usd(quote.latest)}
        <span className={label}>
          {quote.merchant === "marketplace" ? "Third party" : quote.merchant === "direct" ? "Retailer" : "Listed"}
          {quote.lastState === "unavailable" && " · Sold out"}
        </span>
        <span className={label}>{time(quote.last)}</span>
      </>
    );
  if (spot)
    return (
      <>
        {usd(spot.cents)}
        <span className={label}>Past catalog · {spot.day} UTC</span>
      </>
    );
  return "—";
}
function lowFact(r: Evidence) {
  if (!r.low) return r.l.store === "costco" ? "No live price" : "—";
  return (
    <>
      {usd(r.low)}
      {r.reference && <span className={label}>{difference(r.low, r.reference)}</span>}
    </>
  );
}
function detail(r: Evidence, timeline?: Timeline) {
  const interval = observedSpan(r.l, r.data, timeline?.rows ?? []);
  if (!interval || (r.last?.window && interval.start === r.last.time)) return null;
  return (
    <p className="mt-2 text-xs leading-relaxed text-ink-2">
      {retailers[r.l.store]} · RestockWire confirmed {usd(interval.price)} at {time(interval.start)}.{" "}
      {interval.sameOffer ? "The same offer appeared" : "Shipping was signalled"} again {elapsed(interval.delta)} later,
      at {time(interval.end)}. These checks can’t establish continuous availability or a sellout time.
    </p>
  );
}

// Keep returns and any early time-only records separate from ordinary
// shipping confirmations. An item already available at first observation
// can have a confirmed low and still have no restock.
export function ProductRecord({
  items,
  archive,
  market,
  timeline,
}: {
  items: Listing[];
  archive: HistorySnapshot;
  market: MarketData;
  timeline?: Timeline;
}) {
  if (!items.length || (!archive && !market)) return null;
  const rows = listingEvidence(items, archive, market);
  return (
    <section className="pane scroll-mt-24 p-4 sm:p-6" id="shipping-record">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <StockIcon name="log" className="text-accent" />
        Shipping history
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-ink-2">
        RestockWire · Restocks in the last 30 days where recorded. Confirmed prices cover all retained shipping records.
      </p>
      <ul className="mt-2 divide-y divide-line">
        {rows.map((r) => {
          const resale = r.market?.latest;
          return (
            <li key={r.l.key} className="py-3 last:pb-0">
              <Link
                className="inline-flex items-center text-sm font-semibold text-accent hover:underline"
                href={retailerHistory(r.l.store)}
              >
                {name(r.l)} →
              </Link>
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-3 text-sm font-medium tabular-nums sm:grid-cols-4">
                <div>
                  <dt className={label}>Last restock</dt>
                  <dd>{archive ? returnFact(r) : "—"}</dd>
                </div>
                <div>
                  <dt className={label}>Last in-stock price record</dt>
                  <dd>
                    {r.confirmedAt ? (
                      <>
                        {r.confirmed ? usd(r.confirmed) : "Stock only"}
                        <span className={label}>{time(r.confirmedAt)}</span>
                      </>
                    ) : (
                      "—"
                    )}
                  </dd>
                </div>
                <div>
                  <dt className={label}>In-stock low</dt>
                  <dd>{lowFact(r)}</dd>
                </div>
                {resale ? (
                  <div>
                    <dt className={label}>Last third-party ask</dt>
                    <dd>
                      {usd(resale.latest)}
                      <span className={label}>
                        {r.reference && difference(resale.latest, r.reference)}
                        {resale.lastState === "unavailable" && " · Sold out"}
                      </span>
                      <span className={label}>{time(resale.last)}</span>
                    </dd>
                  </div>
                ) : (
                  <div>
                    <dt className={label}>Last posted price</dt>
                    <dd>{priceFact(r)}</dd>
                  </div>
                )}
              </dl>
              {detail(r, timeline)}
            </li>
          );
        })}
      </ul>
      <p className="mt-4 border-t border-line pt-3 text-xs leading-relaxed text-ink-2">
        A dash means no comparable price record. An asking price alone doesn’t confirm shipping. In-stock price records
        change when stock or price changes.
      </p>
    </section>
  );
}

export function RecordTable({
  items,
  archive,
  market,
}: {
  items: Listing[];
  archive: HistorySnapshot;
  market: MarketData;
}) {
  const evidence = listingEvidence(items, archive, market);
  const rows = evidence.sort(compareEvidence).map((r) => {
    const { l } = r;
    const terms = [
      l.product.title,
      l.variant,
      l.key,
      l.product.name === "Elite Trainer Box" ? "etb" : "",
      l.product.name.includes("Ultra-Premium") ? "upc" : "",
      l.product.name === "Booster Bundle" ? "bb" : "",
    ];
    return {
      id: l.key,
      keywords: terms.join(" ").toLowerCase(),
      cells: (
        <>
          <th scope="row" className="col-span-2 font-medium sm:py-3 sm:pe-2 [overflow-wrap:anywhere]">
            <Link className="text-accent hover:underline" href={l.path + "#offer-history"}>
              {l.product.title}
              <span className={label}>{name(l)} ↗</span>
            </Link>
            <span className="mt-1 flex flex-wrap items-baseline gap-x-1 text-xs text-ink-2 sm:hidden [&_span]:inline">
              In-stock low ·{" "}
              {r.low ? (
                <>
                  {usd(r.low)} {r.reference ? "(" + difference(r.low, r.reference) + ")" : ""}
                </>
              ) : (
                "—"
              )}
            </span>
          </th>
          <td className="sm:py-3 sm:pe-2">
            <span className="block text-xs font-medium text-ink-2 sm:hidden">Last restock</span>
            {archive ? returnFact(r) : "—"}
            {!!r.returns && (
              <span className={label}>
                {r.returns} in period · {r.week} this past week
              </span>
            )}
            {r.medianGap && <span className={label}>Median gap · {elapsed(r.medianGap)}</span>}
            {r.medianWindow && (
              <span className={label}>
                Median duration · {r.medianWindow} ({r.windows.length} windows)
              </span>
            )}
          </td>
          <td className="hidden py-3 pe-2 sm:table-cell">{lowFact(r)}</td>
          <td className="sm:py-3">
            <span className="block text-xs font-medium text-ink-2 sm:hidden">Last ask</span>
            {priceFact(r)}
          </td>
        </>
      ),
    };
  });
  return (
    <section className="pane scroll-mt-24 space-y-3 p-4 sm:p-6" id="offer-history">
      <h2 className="text-xl font-semibold">Restock dates and prices by item number</h2>
      <p className="max-w-3xl text-sm leading-relaxed text-ink-2">
        Check an exact SKU, TCIN or ASIN. RestockWire separates confirmed restocks from posted prices, including
        third-party and sold-out listings. Open a product for its seller timeline.
      </p>
      <RecordSearch
        rows={rows}
        head={
          <thead className="sr-only text-xs text-ink-2 sm:not-sr-only">
            <tr>
              <th className="w-[38%] pb-2 text-start font-medium">Product</th>
              <th className="w-[32%] pb-2 text-start font-medium sm:w-[24%]">Last restock · up to 30 days</th>
              <th className="hidden pb-2 text-start font-medium sm:table-cell">In-stock low</th>
              <th className="pb-2 text-start font-medium">Last ask</th>
            </tr>
          </thead>
        }
      />
      <p className="text-xs leading-relaxed text-ink-2">
        Prices in USD before tax and shipping. Lows use all retained confirmed shipping prices. A dash means no
        comparable price. Costco’s catalog prices are historical.
      </p>
    </section>
  );
}
