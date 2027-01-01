import { PendingLink as Link } from "@/components/ui/PendingLink";
import { StockIcon } from "@/components/stock/StockIcon";
import { retailers, shops, type Listing } from "@/lib/pokemon/catalog";
import { routeName, routes, observedState, type Route, type Merchant } from "@/lib/pokemon/offer";
import {
  namedSellers,
  recordedRange,
  summarize,
  type Quoted,
  type HistoryItem,
  type MarketData,
  type Release,
  type Timeline,
  type TimelinePoint,
} from "@/lib/pokemon/offerHistory";
import { eventNames } from "@/lib/pokemon/events";
import { warehouseItem } from "@/lib/pokemon/costcoReadings";
import { durationRange, priceSteps } from "@/lib/pokemon/retailHistory";
import type { HistorySnapshot } from "@/lib/pokemon/history";
import type { State } from "@/lib/pokemon/signals";

const money = (n: number) => "$" + (n / 100).toFixed(2);
const day = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
});
const stamp = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  timeZoneName: "short",
});
const link = "font-semibold text-accent hover:underline";
const date = (at: number) => day.format(at);
const name = (l: Listing) => retailers[l.store] + (l.variant ? " · " + l.variant : "");
const plural = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");
function When({ at, short = false }: { at: number; short?: boolean }) {
  return (
    <time className="tabular-nums" dateTime={new Date(at).toISOString()}>
      {short ? date(at) : stamp.format(at)}
    </time>
  );
}
function who(m: Merchant, l: Listing) {
  return m === "direct"
    ? retailers[l.store] + " direct"
    : m === "marketplace"
      ? "Third-party"
      : "Seller unspecified";
}
type Live = Listing & { state: State; price: number | null };
// A price on the first design is not evidence that the second one can ship.
function designVerdict(rows: Live[], market: MarketData) {
  if (rows.length !== 2) return;
  const [a, b] = rows;
  if (!a.variant || !b.variant || a.store !== b.store || a.product.id !== b.product.id) return;
  const shop = retailers[a.store];
  if (a.state === "unavailable" && b.state === "unavailable") {
    const status = a.variant + " and " + b.variant + " were both sold out for shipping at " + shop + ".";
    // Public sold-out snapshots intentionally omit prices. Never copy one design's quote to the other.
    const [left, right] = rows.map((row) => {
      const item = market?.items.get(row.key);
      const latest = item && summarize(item.quotes.filter((q) => q.listing === row.key && q.route === "shipping"))?.latest;
      if (latest?.lastState === "unavailable" && latest.merchant !== "marketplace" && latest.latest > 0)
        return money(latest.latest);
    });
    if (!left || !right) return status;
    return status + (left === right
      ? " Last listed at " + left + " each."
      : " Last listed at " + left + " for " + a.variant + " and " + right + " for " + b.variant + ".");
  }
  const [available, other] = a.state === "available" ? [a, b] : [b, a];
  if (available.state !== "available" || other.state !== "unavailable") return;
  return shop + " listed " + available.variant + " for shipping" +
    (available.price !== null ? " at " + money(available.price) : "") + ". " + other.variant + " was sold out online.";
}
type PriceRange = NonNullable<ReturnType<typeof recordedRange>>;
function lowLabel(range: PriceRange) {
  if (range.lowSpot?.kind === "comparison") return "Seller comparison";
  if (range.lowSpot) return range.lowSpot.kind === "catalog" ? "Catalog only" : "Spot check";
  const best = range.quote!.best;
  if (best.lowState === "unavailable") return "Sold out when seen";
  if (best.route === "preorder") return "Preorder listing";
  if (best.route === "store") return "Store listing";
  if (best.merchant === "marketplace") return "Third-party listing";
  if (best.lowState === "available") return "Stock signal";
  return "Price only";
}
function lowFact(range: PriceRange, at = "") {
  const price = money(range.low);
  if (range.lowSpot?.kind === "comparison")
    return (
      "The lowest of " +
      range.lowSpot.offers +
      " third-party offers in a separate check" +
      at +
      " was " +
      price +
      "."
    );
  if (range.lowSpot?.kind === "catalog") return "An earlier catalog price" + at + " was " + price + ".";
  if (!range.lowSpot && range.quote?.best.lowState === "unavailable")
    return "The lowest listing" + at + " showed sold out at " + price + ".";
  return "The lowest asking price" + at + " was " + price + ".";
}
function quoteSource(q: Quoted, l: Listing) {
  if (q.merchant === "marketplace")
    return (
      (q.seller ? q.seller + "’s" : "a") + " third-party " + (q.route === "preorder" ? "preorder" : "listing")
    );
  if (q.route === "store") return "an in-store listing";
  if (q.route === "preorder") return "a preorder";
  return q.merchant === "direct" ? "the " + retailers[l.store] + " listing" : "the listing";
}
function latestFact(l: Live, data?: HistoryItem) {
  const range = data && recordedRange(data);
  const summary = range?.quote;
  if (!summary) {
    if (range?.lowSpot && range.lowSpot.kind !== "catalog") return lowFact(range);
    if (l.store === "costco" && range?.lowSpot)
      return (
        "An earlier catalog check showed " +
        money(range.low) +
        ". Costco’s stock feed does not include today’s price."
      );
    if (l.store === "costco")
      return "Costco reports order status without a price. The bundle reference is separate.";
    if (data?.events.length) return eventText(data.events[0]);
    return data?.activity.length ? "No item price was recorded in the available checks." : "";
  }
  const q = summary.latest;
  const low = range.low < q.latest ? lowFact(range) : "";
  if (l.state === "available" && l.price === q.latest && q.merchant !== "marketplace")
    return (
      low ||
      (data?.confirmedLow === l.price ? "That matches the lowest price we’ve confirmed with shipping stock." : "")
    );
  const label = q.lastState === "unavailable" ? " (sold out)" : "";
  const latest =
    "On " + date(q.last) + ", RestockWire recorded " + money(q.latest) + " for " + quoteSource(q, l) + label + ".";
  return [latest, low].filter(Boolean).join(" ");
}

export function ProductVerdict({ rows, market, archive }: { rows: Live[]; market: MarketData; archive?: HistorySnapshot }) {
  if (!rows.length) return null;
  const l = rows[0],
    shop = retailers[l.store];
  const data = market?.items.get(l.key);
  const direct = rows.filter((r) => r.state === "available");
  const one = rows.length === 1;
  const verdict: Record<State, string> = {
    marketplace:
      shop + " showed this edition from a third-party seller, not from " + shop + " itself.",
    available: shop + " listed this edition for shipping" + (l.price ? " at " + money(l.price) : "") + ".",
    unavailable: shop + " showed this edition as sold out for shipping.",
    preorder: shop + " listed a preorder. A preorder is separate from regular shipping.",
    store: shop + " listed this edition for in-store purchase only. Check your location before traveling.",
    invitation: shop + " required an invitation. An invitation request does not secure a purchase.",
    no_offer: shop + " showed no featured online offer for this edition.",
    unverified: "RestockWire tracks this edition at " + shop + ".",
    unknown: "RestockWire tracks this edition at " + shop + ".",
    drawing: "Check " + shop + " for drawing entry. A drawing is separate from regular shipping.",
  };
  const cheapest = direct.filter((r) => r.price).sort((a, b) => a.price! - b.price!)[0];
  const best = rows
    .flatMap((r) => {
      const item = market?.items.get(r.key);
      const range = item && recordedRange(item);
      return range ? [{ r, low: range.low, range }] : [];
    })
    .sort((a, b) => a.low - b.low)[0];
  const designs = designVerdict(rows, market);
  const intro = one
    ? verdict[l.state]
    : direct.length
      ? "At the last check, shipping was confirmed at " +
        direct.map(name).join(", ") +
        (cheapest ? ", starting at " + money(cheapest.price!) : "") +
        "."
      : "No confirmed shipping offer across " + plural(rows.length, "listing") + ".";
  const keys = new Set(rows.map(r => r.key));
  const last = archive?.events.find(r => keys.has(r.l.key) && r.time <= archive.asOf && (r.prior || r.time >= archive.since));
  const detail = one ? latestFact(l, data) : !designs && best ? lowFact(best.range, " at " + name(best.r)) : "";
  return (
    <div className="max-w-3xl space-y-1.5" data-pokemon-verdict="">
      <p className="text-base leading-relaxed text-ink sm:text-lg">
        {designs ?? intro} {detail}
      </p>
      {last && <p className="text-sm text-ink-2">
        {last.prior ? "Earlier restock record" : "Last confirmed restock"} · {name(last.l)} · <When at={last.time} />
        {last.price && " · " + money(last.price)}
        {last.window ? " · " + durationRange(last.window) + " after confirmation" : ""}
      </p>}
      <div className="flex flex-wrap items-center gap-x-4 text-sm">
        {(market || archive) && <a className={link + " inline-flex min-h-9 items-center gap-1.5"} href="#shipping-record">
          <StockIcon name="log" /> Shipping history ↓
        </a>}
        <a className={link + " inline-flex min-h-9 items-center"} href="#offer-history">Prices &amp; buying options ↓</a>
      </div>
    </div>
  );
}

function SellerPrices({ data, l }: { data: HistoryItem; l: Listing }) {
  const rows = namedSellers(data);
  if (!rows.length || (rows.length === 1 && rows[0].merchant === "direct")) return null;
  return (
    <details className="rw-disclosure rounded-xl border border-line px-4 text-sm">
      <summary>Prices by seller · {plural(rows.length, "named seller")}</summary>
      <ul className="divide-y divide-line border-t border-line">
        {rows.map(({ key, seller, merchant, latest, spot, n, low, average, high }) => (
          <li key={key} className="grid gap-2 py-3 sm:grid-cols-2 sm:items-center">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p className="flex items-baseline justify-between gap-3 sm:justify-start">
                <strong>{seller}</strong>
                <span className="text-xs text-ink-2">{who(merchant, l)}</span>
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-2">
                {latest && (
                  <>
                    Last {money(latest.latest)} · {routeName[latest.route]} · <When at={latest.last} short /> ·{" "}
                    {plural(n, "quote")}
                    {latest.lastState === "unavailable" && " · Sold out"}
                  </>
                )}
                {spot && (
                  <span className="block">
                    Spot check · {money(spot.cents)} · {spot.at ? <When at={spot.at} short /> : spot.day + " UTC"}
                  </span>
                )}
              </p>
            </div>
            <dl className="grid grid-cols-3 gap-2 tabular-nums sm:text-end">
              {[
                ["Low", money(low)],
                ["Average", average === null ? "—" : money(average)],
                ["High", money(high)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-ink-2">{label}</dt>
                  <dd className="font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <p className="pb-3 text-xs leading-relaxed text-ink-2">
        Spot checks count toward the low and high only. A dash means no regular quote was recorded.
      </p>
    </details>
  );
}

function PriceMovement({ l, timeline }: { l: Listing; timeline?: Timeline }) {
  if (!timeline || timeline.before) return null;
  const series = priceSteps(l, timeline.rows);
  if (!series) return null;
  return (
    <figure className="space-y-2">
      <figcaption className="text-sm leading-relaxed font-semibold [overflow-wrap:anywhere]">
        Recent shipping prices · {series.seller ?? retailers[l.store]}{" "}
        <span className="font-normal text-ink-2">({series.direct ? "retailer" : "third party"})</span>
      </figcaption>
      <ol className="space-y-2 text-xs">
        {series.steps.map(s => (
          <li key={s.last + "-" + s.price} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 tabular-nums sm:grid-cols-[13rem_1fr_auto]">
            <div className="text-ink-2">
              <When at={s.last} /> · {observedState[s.state]}
            </div>
            <span aria-hidden="true" className="col-span-2 row-start-2 h-1.5 overflow-hidden rounded-full bg-[var(--fill-1)] sm:col-span-1 sm:row-start-1 sm:col-start-2">
              <span className="block h-full rounded-full bg-accent" style={{ width: (s.price / series.peak * 100) + "%" }} />
            </span>
            <strong className="min-w-16 text-right">{money(s.price)}</strong>
          </li>
        ))}
      </ol>
      <p className="text-xs leading-relaxed text-ink-2">One seller, one item. Last sighting at each successive asking price. A listed price doesn’t establish a sale.</p>
    </figure>
  );
}

function PricePanel({ l, data }: { l: Listing; data: HistoryItem }) {
  const range = recordedRange(data);
  const summary = range?.quote;
  const shop = retailers[l.store];
  if (!summary && range?.lowSpot)
    return (
      <div className="rounded-xl bg-pane-2 p-4">
        <p className="text-sm font-medium">
          {range.lowSpot.kind === "catalog" ? "Earlier catalog price" : "Earlier price check"} ·{" "}
          {range.lowSpot.day} UTC
        </p>
        <p className="display mt-1 text-2xl tabular-nums">{money(range.low)}</p>
        <p className="mt-1 text-sm text-ink-2">
          {range.lowSpot.kind === "catalog"
            ? "Current stock checks do not return a price."
            : "No regular quote history yet."}{" "}
          Confirm the total at {shop}.
        </p>
      </div>
    );
  if (!summary)
    return (
      <div className="rounded-xl bg-pane-2 px-4 py-3 text-sm">
        <strong>No recorded listing price</strong>
        <p className="mt-1 text-ink-2">
          {l.store === "costco"
            ? "Costco’s stock check does not quote a price. Reference prices stay out of this history."
            : "A missing price is never counted as $0. Event prices are shown separately."}
        </p>
      </div>
    );
  const q = summary.latest;
  const metrics = [
    ["Last listed", q.latest, date(q.last), q.lastState === "unavailable" ? "Sold out when seen" : ""],
    [
      "Recorded low",
      range.low,
      range.lowSpot
        ? range.lowSpot.at
          ? date(range.lowSpot.at)
          : range.lowSpot.day + " UTC"
        : date(summary.lowAt),
      lowLabel(range),
    ],
    ["Listing average", summary.average, plural(summary.n, "quote"), ""],
    [
      "Recorded high",
      range.high,
      range.highSpot
        ? range.highSpot.at
          ? date(range.highSpot.at)
          : range.highSpot.day + " UTC"
        : date(summary.highAt),
      "",
    ],
  ] as const;
  const merchants: Merchant[] = ["direct", "marketplace", "unspecified"];
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {metrics.map(([title, value, note, context], i) => (
          <div
            key={title}
            className={
              "min-w-0 rounded-2xl px-3 py-3.5 sm:p-4 " + (i === 1 ? "bg-[var(--accent-soft)]" : "bg-pane-2")
            }
          >
            <dt className="text-xs font-medium text-ink-2 sm:text-sm">{title}</dt>
            <dd className={"display mt-1 text-2xl tabular-nums sm:text-3xl " + (i === 1 ? "text-accent" : "")}>
              {money(value)}
            </dd>
            <dd className="mt-1 text-xs text-ink-2">
              {note}
              {context && <span className="mt-0.5 block font-medium">{context}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
        <strong className="break-words [overflow-wrap:anywhere]">{q.seller ?? shop + " listing"}</strong>
        <span className="text-ink-2">
          {who(q.merchant, l)} · {routeName[q.route]} · Last seen <When at={q.last} />
        </span>
      </div>
      <table className="w-full table-fixed text-start text-xs tabular-nums sm:text-sm">
        <caption className="sr-only">
          {name(l)} prices by seller type for {l.product.title}
        </caption>
        <thead className="text-ink-2">
          <tr>
            {["Seller", "Low", "Average", "High"].map((t, i) => (
              <th key={t} className={i ? "pb-1.5 text-end font-medium" : "w-[35%] pb-1.5 text-start font-medium"}>
                {t}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {merchants.map((m) => {
            const source = recordedRange(data, m);
            const line = source?.quote;
            if (!source && (m !== "direct" || l.store === "target")) return null;
            return (
              <tr key={m} className="border-t border-line">
                <th scope="row" className="py-2 pe-1 text-start font-medium">
                  {who(m, l)}
                  {line && (
                    <span className="block text-[11px] font-normal text-ink-2">{plural(line.n, "quote")}</span>
                  )}
                </th>
                {source ? (
                  [source.low, line?.average, source.high].map((n, i) => (
                    <td key={i} className="text-end">
                      {n ? money(n) : "—"}
                    </td>
                  ))
                ) : (
                  <td colSpan={3} className="text-end text-ink-2">
                    No direct price recorded
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-xs leading-relaxed text-ink-2">
        USD asking prices, including sold-out listings. The average counts each seller, price or buying option
        change once since <When at={summary.first} short />. Spot checks affect the range only. Event prices, taxes
        and shipping are separate.
      </p>
    </div>
  );
}
function SpotChecks({ data }: { data: HistoryItem }) {
  if (!data.spots.length) return null;
  return (
    <div className="rounded-xl border border-line px-4 py-1">
      <h3 className="pt-2 text-sm font-semibold">Additional price checks</h3>
      <ul className="divide-y divide-line text-sm">
        {data.spots.map((s) => (
          <li key={s.day + s.kind} className="flex items-baseline justify-between gap-3 py-2">
            <div>
              <p>
                {s.kind === "comparison"
                  ? "Lowest of " + s.offers + " third-party offers"
                  : s.kind === "invitation"
                    ? "Invitation price"
                    : s.kind === "catalog"
                      ? "Catalog price"
                      : s.merchant === "marketplace"
                        ? "Third-party listing"
                        : "Listing price"}
                {s.seller && " · " + s.seller}
              </p>
              <p className="mt-0.5 text-xs text-ink-2">
                {s.at ? <When at={s.at} /> : s.day + " UTC"}
                {s.area && " · ZIP " + s.area}
              </p>
            </div>
            <strong className="tabular-nums">{money(s.cents)}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

function eventText(e: Release) {
  if (e.withdrawn) return "Notice withdrawn.";
  if (e.kind === "queue" && e.listing.startsWith("costco-")) return "A Costco waiting room was observed for this item.";
  if (e.kind === "queue") return "Scheduled drop. Entry was not verified.";
  if (e.kind === "drawing" && e.starts && e.last < e.starts)
    return "Drawing announced. Open entry was not verified.";
  if (e.kind === "drawing") return "Drawing entry was listed.";
  return eventNames[e.kind] + " was listed.";
}
function Notices({ records }: { records: Release[] }) {
  if (!records.length) return null;
  return (
    <div className="divide-y divide-line">
      {records.map((e, i) => (
        <div key={i} className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm">
          <div className="space-y-1">
            <p className="font-semibold">{eventText(e)}</p>
            {e.starts && (
              <p>
                <When at={e.starts} />
                {e.ends && (
                  <>
                    {" "}
                    – <When at={e.ends} />
                  </>
                )}
              </p>
            )}
            {e.releaseDate && <p>Release date · {e.releaseDate}</p>}
            <p className="text-xs text-ink-2">
              First seen <When at={e.first} /> · Last seen <When at={e.last} />
            </p>
          </div>
          {e.cents && (
            <strong className="tabular-nums">
              {money(e.cents)} · {eventNames[e.kind]} price
            </strong>
          )}
        </div>
      ))}
    </div>
  );
}
type Context = { market: MarketData; archive?: HistorySnapshot; warehouse?: string; warehouseAt?: string | null };
function RoutePanel({
  l,
  data,
  market,
  archive,
  warehouse,
  warehouseAt,
}: Context & { l: Listing; data: HistoryItem }) {
  const listings = data.activity.filter((r) => r.route === "shipping" || r.route === "preorder");
  const checked = Math.max(0, ...listings.map((r) => r.last));
  function describe(route: Route) {
    const records = data.events.filter((e) => e.kind === route);
    const path = data.activity.find((a) => a.route === route);
    const quotes = summarize(data.quotes.filter((r) => r.route === route));
    const prices = quotes
      ? quotes.low === quotes.high
        ? money(quotes.low)
        : money(quotes.low) + "–" + money(quotes.high)
      : "";
    let fact = "";
    let at = path?.last;
    let note = "";
    const calendar = market?.checks.get(l.store + "-" + route);
    const listingRoute = route === "shipping" || route === "preorder";
    const first = Math.min(
      path?.first ?? Infinity,
      calendar?.first ?? Infinity,
      ...records.map((r) => r.first),
      ...(listingRoute ? listings.map((r) => r.first) : []),
    );
    if (route === "shipping") {
      fact = data.confirmedLow
        ? "Lowest confirmed in stock · " + money(data.confirmedLow)
        : data.confirmed
          ? "Stock confirmation recorded"
          : "No confirmed shipping record";
      if (data.confirmed) {
        note =
          "Last confirmed change " +
          date(data.confirmed) +
          (data.confirmedPrice ? " at " + money(data.confirmedPrice) : "");
      } else if (path?.state === "marketplace") note = "A marketplace offer doesn’t confirm retailer stock.";
      else if (path) note = "Last observation · " + observedState[path.state];
      if (path?.sellers) note += " · " + plural(path.sellers, "named seller");
      at = checked || at;
    } else if (route === "store" && l.store === "costco") {
      const covered = l.sku === warehouseItem;
      const local = covered ? (archive?.local.filter((r) => !warehouse || r.warehouse === warehouse) ?? []) : [];
      const returns = local.filter((r) => r.restocked);
      fact = !covered
        ? "No warehouse feed for this item"
        : !archive
          ? "No warehouse history in this period"
          : !local.length
            ? "No warehouse history in this period"
            : returns.length
              ? plural(returns.length, "warehouse restock")
              : "No recorded warehouse restock";
      note = covered
        ? (warehouse ? "Warehouse #" + warehouse : "US warehouses") + " · Last 30 days"
        : "Online stock is separate.";
      if (returns.length) note += " · Last return " + date(Date.parse(returns[0].checked_at));
      if (covered && warehouse && warehouseAt) at = Date.parse(warehouseAt);
    } else if (route === "store") {
      fact = path ? "In-store listing seen" : "No store-only listing recorded";
      note = "A store-only label doesn’t confirm local stock.";
      at = checked || at;
    } else if (route === "preorder") {
      const third = summarize(data.quotes.filter((q) => q.route === route && q.merchant === "marketplace"));
      fact = records.length
        ? plural(records.length, "retailer preorder")
        : third
          ? "Third-party preorder seen"
          : path?.mentions
            ? "Preorder signal seen"
            : "No preorder recorded";
      note = records.length
        ? "Last notice " + date(records[0].last)
        : third
          ? "Last seller listing " + date(third.latest.last) + ". No retailer preorder confirmed."
          : "Checked with the product listing.";
      at = checked || at;
    } else if (route === "invitation") {
      fact = records.length
        ? plural(records.length, "invitation notice")
        : path?.positive
          ? "Invitation signal seen"
          : "No invitation recorded";
      note =
        records.length || path?.positive
          ? "Last seen " + date(records[0]?.last ?? path!.positive!)
          : "Amazon request button";
    } else if (route === "queue" && l.store === "costco") {
      const seen = records.filter(r => !r.withdrawn);
      fact = seen.length ? plural(seen.length, "verified waiting room") : "No item-level queue confirmation";
      note = seen.length ? "Last observed " + date(seen[0].last) + ". Entry can close at any time."
        : "A sitewide waiting room does not confirm access to this item.";
      at = calendar?.last;
    } else {
      const word = route === "drawing" ? "drawing" : "queue";
      fact = records.length
        ? plural(records.length, word + " notice")
        : path?.mentions
          ? "Calendar listing seen"
          : "No " + word + " recorded";
      note = records.length ? eventText(records[0]) : "Walmart’s public " + word + " calendar";
      at = calendar?.last ?? at;
    }
    return { fact, note, at, first, prices };
  }
  return (
    <div className="space-y-3">
      <h3 className="text-base font-semibold">Buying options at {retailers[l.store]}</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        {routes[l.store].map((route) => {
          const { fact, note, at, first, prices } = describe(route);
          return (
            <section key={route} className="space-y-1.5 rounded-xl border border-line p-3.5">
              <h4 className="flex items-center gap-2 text-sm font-semibold text-accent">
                <StockIcon
                  name={
                    route === "store"
                      ? "pin"
                      : route === "shipping"
                        ? "shop"
                        : route === "preorder"
                          ? "tag"
                          : "time"
                  }
                />
                {routeName[route]}
              </h4>
              <p className="font-semibold leading-snug">{fact}</p>
              {prices && <p className="text-sm tabular-nums">Main listing · {prices}</p>}
              {note && <p className="text-sm text-ink-2">{note}</p>}
              {!!at && (
                <p className="text-xs text-ink-2">
                  {Number.isFinite(first) && date(first) !== date(at) && (
                    <>
                      Records from <When at={first} short /> ·{" "}
                    </>
                  )}
                  {route === "queue" && l.store === "costco" ? "Site check" : "Last check"} · <When at={at} />
                </p>
              )}
            </section>
          );
        })}
      </div>
      <Notices records={data.events} />
    </div>
  );
}

function RecordRow({ p, l }: { p: TimelinePoint; l: Listing }) {
  const seller =
    p.track === "warehouse"
      ? "Costco warehouse #" + p.warehouse
      : p.seller ||
        (p.merchant === "direct"
          ? retailers[l.store]
          : p.merchant === "marketplace"
            ? "Third-party seller"
            : null);
  const label =
    p.track === "warehouse"
      ? p.level === "INSTOCK"
        ? "In stock"
        : p.level === "LOWSTOCK"
          ? "Low stock"
          : p.level === "NOSTOCK"
            ? "Out of stock"
            : "Tracking"
      : p.track === "confirmed"
        ? "Stock confirmed at this check"
        : p.state === "not_listed"
          ? "Not listed"
          : observedState[p.state];
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 py-3 sm:grid-cols-[13rem_minmax(0,1fr)_auto] sm:gap-x-5">
      <div className="col-span-2 text-xs text-ink-2 sm:col-span-1 sm:pt-1">
        <When at={p.first} />
        {p.last > p.first && (
          <span className="mt-0.5 block">
            Last seen <When at={p.last} />
          </span>
        )}
      </div>
      <div className="min-w-0 text-sm leading-relaxed [overflow-wrap:anywhere]">
        <p className="font-semibold">
          {l.variant && l.variant + " · "}
          {seller ?? label}
          {p.seller && p.merchant === "marketplace" && (
            <span className="ms-2 inline-block rounded-md bg-pane-2 px-1.5 py-0.5 text-xs font-medium text-ink-2">
              Third-party
            </span>
          )}
        </p>
        <p className="text-ink-2">
          {routeName[p.route]}
          {seller && " · " + (p.state === "marketplace" ? "Listed" : label)}
          {p.track === "signal" && (p.cents ? " · Seller offer" : " · Earlier status only")}
        </p>
        {p.starts && (
          <p className="text-xs text-ink-2">
            Scheduled <When at={p.starts} />
            {p.ends && (
              <>
                {" "}
                – <When at={p.ends} />
              </>
            )}
          </p>
        )}
      </div>
      <span className="text-end text-sm font-semibold tabular-nums">
        {p.cents ? money(p.cents) : <span className="text-xs font-normal text-ink-2">No price</span>}
      </span>
    </li>
  );
}
function TimelinePanel({ items, timeline, path }: { items: Listing[]; timeline: Timeline; path: string }) {
  const byKey = new Map(items.map((l) => [l.key, l]));
  return (
    <section id="listing-timeline" className="scroll-mt-24 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">Seller &amp; stock history</h3>
        <span className="text-xs text-ink-2">Eastern time · USD</span>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-ink-2">
        Even one observation is shown. Matching checks are grouped. A stock signal alone doesn’t prove checkout.
      </p>
      {timeline?.rows.length ? (
        <ol className="mt-1 divide-y divide-line">
          {timeline.rows.map((p) => {
            const l = byKey.get(p.listing);
            return l && <RecordRow key={p.listing + p.track + p.first + "/" + p.warehouse} p={p} l={l} />;
          })}
        </ol>
      ) : (
        <p className="mt-3 text-sm text-ink-2">
          No observations in this period.
        </p>
      )}
      {(timeline?.before || timeline?.older) && (
        <nav className="mt-2 flex flex-wrap justify-between gap-3" aria-label="Seller history pages">
          {timeline.before && (
            <Link className="btn btn-ghost btn-sm" href={path + "#listing-timeline"}>
              ← Latest changes
            </Link>
          )}
          {timeline.older && (
            <Link
              className="btn btn-ghost btn-sm ms-auto"
              href={path + "?before=" + timeline.older + "#listing-timeline"}
            >
              Older changes →
            </Link>
          )}
        </nav>
      )}
    </section>
  );
}

export function OfferDetails({
  items,
  market,
  archive,
  timeline,
  path,
  warehouse,
  warehouseAt,
}: Context & {
  items: Listing[];
  timeline: Timeline;
  path: string;
}) {
  if (!items.length) return null;
  return (
    <section className="pane scroll-mt-24 space-y-5 p-4 sm:p-6" id="offer-history">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <StockIcon name="chart" className="text-accent" /> {retailers[items[0].store]} price &amp; stock history
        </h2>
        <a className={link + " text-sm"} href="#listing-timeline">
          See changes ↓
        </a>
      </div>
      {items.map((l) => {
        const data = market?.items.get(l.key);
        if (!data) return null;
        return (
          <div key={l.key} className="space-y-4">
            {l.variant && (
              <h3 className="text-lg font-semibold">
                {l.variant} · {l.sku}
              </h3>
            )}
            <PricePanel l={l} data={data} />
            <PriceMovement l={l} timeline={timeline} />
            <SellerPrices data={data} l={l} />
            {(!data.spots.every((s) => s.kind === "catalog") || data.quotes.length > 0) && (
              <SpotChecks data={data} />
            )}
            <RoutePanel
              l={l}
              data={data}
              market={market}
              archive={archive}
              warehouse={warehouse}
              warehouseAt={warehouseAt}
            />
          </div>
        );
      })}
      <TimelinePanel items={items} timeline={timeline} path={path} />
    </section>
  );
}
function PriceList({ items, market, product }: { items: Listing[]; market: MarketData; product: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((l) => {
        const data = market?.items.get(l.key);
        const range = data && recordedRange(data);
        const q = range?.quote;
        const direct = data && recordedRange(data, "direct");
        const third = data && recordedRange(data, "marketplace");
        const summary =
          range && q
            ? "Low " + money(range.low) + " · Avg " + money(q.average) + " · High " + money(range.high)
            : range
              ? "Earlier catalog price " + money(range.low)
              : data?.activity.length
                ? "No price recorded"
                : "No price recorded";
        return (
          <li key={l.key}>
            <Link
              href={l.path + "#offer-history"}
              className="group grid items-center gap-2 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_1rem] sm:gap-3"
            >
              <div className="min-w-0">
                <div className={"font-semibold " + link}>
                  {product ? name(l) : l.product.title + (l.variant ? " · " + l.variant : "")}
                  <span className="ms-1 sm:hidden">→</span>
                </div>
                <div className="mt-0.5 text-xs text-ink-2">
                  {routes[l.store].map((r) => routeName[r]).join(" · ")}
                </div>
              </div>
              <div className="text-sm tabular-nums">
                <span className="font-medium">{summary}</span>
                {q && (
                  <span className="mt-0.5 block text-xs text-ink-2">
                    {direct && "Direct low " + money(direct.low)}
                    {direct && third && " · "}
                    {third && "Third-party low " + money(third.low)}
                    {!third && !direct && "Seller unspecified"}
                    {" · "}
                    {plural(q.n, "quote")}
                  </span>
                )}
                {!!data?.events.length && (
                  <span className="block text-xs text-ink-2">
                    {plural(data.events.length, "release notice")} · Latest {date(data.events[0].last)}
                  </span>
                )}
              </div>
              <span aria-hidden className="hidden text-accent sm:block">
                →
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function MarketIndex({
  items,
  market,
  product = false,
  manual,
  alertHref,
}: {
  items: Listing[];
  market: MarketData;
  product?: boolean;
  manual?: string;
  /** Where the alert setup opens from the end of this block. Costco pages pass it. */
  alertHref?: string;
}) {
  const groups = shops
    .map((s) => ({ store: s, rows: items.filter((l) => l.store === s) }))
    .filter((g) => g.rows.length);
  const small = product || (groups.length === 1 && items.length <= 6);
  const priced = items.filter((l) => {
    const data = market?.items.get(l.key);
    return data && recordedRange(data);
  });
  return (
    <section className="pane scroll-mt-24 space-y-3 p-4 sm:p-6" id="offer-history">
      <h2 className="flex items-center gap-2 text-xl font-semibold">
        <StockIcon name="chart" className="text-accent" />
        {manual
          ? manual + " price & stock history"
          : product
            ? "Price history by retailer"
            : "Price & stock history by product"}
      </h2>
      {manual && (
        <p className="text-sm text-ink-2">
          No matching monitored listing at {manual}. No price or restock is inferred from another retailer.
        </p>
      )}
      {!items.length ? (
        !manual && (
          <p className="text-sm text-ink-2">Manual guides only. No recorded offers for these combinations.</p>
        )
      ) : (
        <>
          <p className="text-sm text-ink-2">
            {manual && <strong>Other retailers · </strong>}
            {market &&
              (priced.length
                ? priced.length + " of " + plural(items.length, "listing") + " with recorded prices. "
                : "No recorded listing prices yet. ")}
            Select a listing for seller changes, buying options and dates.
          </p>
          {small ? (
            <PriceList items={items} market={market} product={product} />
          ) : (
            <div className="divide-y divide-line">
              {groups.map(({ store, rows }) => (
                <details className="rw-disclosure" key={store} open={groups.length === 1 && rows.length <= 12}>
                  <summary>
                    <span>
                      {retailers[store]}{" "}
                      <span className="ms-1 text-sm font-normal text-ink-2">{plural(rows.length, "listing")}</span>
                    </span>
                  </summary>
                  <PriceList items={rows} market={market} product={false} />
                </details>
              ))}
            </div>
          )}
          {!!priced.length && (
            <p className="text-xs leading-relaxed text-ink-2">
              USD asking prices, including sold-out listings. Each change in seller, price or buying option counts
              once. Spot checks affect the range only. Event prices are separate.
            </p>
          )}
        </>
      )}
      {alertHref && (
        <div className="border-t border-line pt-3">
          <Link className="btn btn-primary btn-sm" href={alertHref}>
            <StockIcon name="bell" /> Alert me at the next restock
          </Link>
        </div>
      )}
    </section>
  );
}
