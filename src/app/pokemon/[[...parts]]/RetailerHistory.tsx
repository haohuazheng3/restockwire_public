import { Faq } from "@/components/seo/Faq";
import { JsonLd } from "@/components/seo/JsonLd";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { base, listings, retailers, shops, type Retailer } from "@/lib/pokemon/catalog";
import { buyerUrl } from "@/lib/pokemon/buying";
import { costcoPath, directoryPath, warehouses } from "@/lib/pokemon/costcoDirectory";
import { localListing } from "@/lib/pokemon/local";
import { minimumEvents } from "@/lib/pokemon/history";
import { history, offerHistory, publication } from "@/lib/pokemon/publicRead";
import { help, historyPath, retailerHistory, selloutPath, shopUrl } from "@/lib/pokemon/pages";
import {
  type Evidence,
  compareEvidence,
  historicalAmazon,
  durationRange,
  elapsed,
  listingEvidence,
  medianRange,
  observedSpan,
  usd,
  weeklyFacts,
} from "@/lib/pokemon/retailHistory";
import { CurrentNotices, RecentNotices, releaseFeed } from "./Releases";
import { Log, Patterns, period, Stamp } from "./History";
import { RecordTable } from "./RecordTable";
import { EarlierReports } from "./EarlierReports";
import { groupReports } from "@/lib/pokemon/reportArchive";

const notes = {
  target: {
    question: "When should I check Target for Pokémon cards?",
    answer:
      "Use the shipping records for your exact TCIN. A pickup slot, a same-day delivery estimate or a price on a sold-out box can’t establish a shipping drop.",
    follow: "Does a restock at one Target store count?",
    detail:
      "No. This log covers US online shipping. Select your delivery ZIP at Target to verify the offer before paying.",
    action: [buyerUrl("at-msrp"), "Check boxes at MSRP"],
  },
  amazon: {
    question: "Did Amazon restock or did a reseller take over?",
    answer:
      "We check Amazon’s own offers, including Other Sellers. A reseller taking the top spot doesn’t prove that Amazon sold out. Some listings have more offers than we can see.",
    follow: "Does an invitation count as a return?",
    detail:
      "No. An invitation lets you request a chance to order. A missing featured offer also leaves other sellers’ availability open.",
    action: [help + "/avoid-marketplace-sellers", "Verify an Amazon seller"],
  },
  walmart: {
    question: "Is a Walmart drawing a scheduled restock?",
    answer:
      "A Walmart drawing has an entry period. Only a separate Walmart-sold shipping offer can count as a restock. The price next to a marketplace seller can be different.",
    follow: "Can I rely on the same Walmart drop time next week?",
    detail:
      "No. Check each drawing or queue notice for its own window. A posted start time alone doesn’t confirm a chance to check out.",
    action: [buyerUrl("walmart-drawings"), "Check Walmart drawing times"],
  },
  costco: {
    question: "How often does Costco restock Pokémon online?",
    answer:
      "Count returns by Costco item number. Online checks report whether ordering is available, without a price. Waiting rooms and warehouse reports follow different schedules.",
    follow: "Do warehouse changes count as online drops?",
    detail:
      "No. Only item " +
      localListing.sku +
      " has local records. Check each warehouse before leaving. A shelf report cannot establish when the store sold its last box.",
    action: [buyerUrl("costco-restock-alerts"), "Compare Costco alerts"],
  },
} as const;
const anchor = "inline-flex min-h-10 items-center text-sm font-medium text-accent hover:underline";

function EarlierEvidence({ store, evidence }: { store: Retailer; evidence: Evidence[] }) {
  if (store === "amazon") {
    return <>Our December 20–22 archive shows five earlier drops. None had a verified sellout time.</>;
  }
  if (store === "costco") {
    return <>These item numbers cover complete bundles. Only item {localListing.sku} has separate warehouse records.</>;
  }
  if (store === "walmart") {
    const example = evidence.find((r) => r.market?.latest.lastState === "marketplace");
    const q = example?.market?.latest;
    if (example && q)
      return (
        <>
          A third party listed {example.l.product.title} at {usd(q.latest)} on <Stamp time={q.last} />. That price
          doesn’t establish Walmart’s own stock.
        </>
      );
  }
  if (store === "target") {
    const example = evidence.find((r) => r.retailer?.latest.lastState === "unavailable");
    const q = example?.retailer?.latest;
    if (example && q)
      return (
        <>
          Target still displayed {usd(q.latest)} for {example.l.product.title} (TCIN {example.l.sku}) when shipping was
          sold out on <Stamp time={q.last} />.
        </>
      );
  }
  return <>A listed price doesn’t establish when shipping became available.</>;
}

function AmazonObservations() {
  return (
    <section className="pane scroll-mt-28 space-y-3 p-4 sm:p-6" id="amazon-observations">
      <h2 className="text-lg font-semibold">What happened after these Amazon drops?</h2>
      <p className="max-w-3xl text-sm leading-relaxed">
        RestockWire matched five US restocks on December 20–22, 2026 (ET) to shipping signals for the same ASIN. In each
        case the featured offer changed or disappeared. That leaves the actual sellout time unknown.
      </p>
      <ol className="divide-y divide-line">
        {historicalAmazon.map((r) => (
          <li key={r.l.key} className="grid items-center gap-x-4 gap-y-2 py-3 text-sm sm:grid-cols-3">
            <div>
              <Link className="font-medium text-accent hover:underline" href={r.l.path}>
                {r.l.product.title} →
              </Link>
              <p className="text-xs leading-relaxed text-ink-2">
                {r.l.sku} · <Stamp time={r.confirmed} />
              </p>
            </div>
            <div>
              <p className="font-medium">Seen again {elapsed(r.delta)} later</p>
              <p className="text-xs leading-relaxed text-ink-2">
                <Stamp time={r.observed} />
              </p>
            </div>
            <div>
              <p>{r.next}</p>
              <p className="text-xs leading-relaxed text-ink-2">
                <Stamp time={r.changed} />
              </p>
            </div>
          </li>
        ))}
      </ol>
      <p className="text-xs leading-relaxed text-ink-2">
        Time from public confirmation to the last positive signal before the seller change. These dates carry no
        checkout price and no continuous stock record. These five examples stay outside our timing statistics.
      </p>
    </section>
  );
}

export async function RetailerHistory({ store }: { store: Retailer }) {
  const items = listings.filter((l) => l.store === store);
  const [data, market, feed, snapshot] = await Promise.all([
    history(),
    offerHistory(),
    releaseFeed({ store, items }),
    publication(),
  ]);
  const name = retailers[store];
  const info = notes[store];
  const evidence = listingEvidence(items, data, market).sort(compareEvidence);
  const confirmed = evidence.filter((r) => r.confirmedAt).sort((a, b) => b.confirmedAt! - a.confirmedAt!);
  const quotes = evidence.filter((r) => r.market || r.retailer);
  const marketplace = evidence.filter((r) => r.market);
  const records = data?.events.filter((r) => r.l.store === store) ?? [];
  const current = records.filter((r) => !r.prior);
  const recentLog = store === "amazon" ? current : records;
  const week = data && weeklyFacts(data, items);
  const latest = current[0];
  const closed = current.filter((r) => r.window);
  const median = medianRange(closed);
  const spans = confirmed.flatMap((r) => {
    const span = observedSpan(r.l, r.data, snapshot?.timeline.get(r.l.key) ?? []);
    return span && !r.last?.window && !r.returns ? [{ l: r.l, span }] : [];
  });
  const locations = store === "costco" && data ? new Map(warehouses.map((w) => [w.id, w])) : null;
  const local = locations && data ? data.local.filter((r) => r.restocked && locations.has(r.warehouse)) : [];
  const title = name + " Pokémon card restock history";
  const reported = groupReports({ subject: "Pokémon cards at " + name, rows: items });
  return (
    <>
      <section className="pane space-y-4 p-4 sm:p-6">
        <p data-pokemon-verdict="" className="max-w-3xl text-base leading-relaxed sm:text-lg">
          {!data ? (
            "RestockWire tracks " +
            name +
            (store === "walmart" ? "" : " shipping restocks") +
            " across " +
            items.length +
            " listings."
          ) : latest ? (
            <>
              RestockWire last confirmed a {name} shipping restock for{" "}
              <Link href={latest.l.path} className="font-medium text-accent">
                {latest.l.product.title}
                {latest.l.variant && " · " + latest.l.variant}
              </Link>{" "}
              on <Stamp time={latest.time} />
              {latest.price && " at " + usd(latest.price)}.
              {latest.window
                ? " The first out-of-stock reading puts its duration at " +
                  durationRange(latest.window) +
                  " after confirmation."
                : " No sellout time was established."}
            </>
          ) : (
            <>
              RestockWire recorded no confirmed {name} {store === "walmart" ? "restocks" : "shipping restocks"} across{" "}
              {items.length} listings since <Stamp time={data.since} />.{" "}
              <EarlierEvidence store={store} evidence={evidence} />
            </>
          )}
        </p>
        <dl className="grid grid-cols-3 gap-2">
          {[
            ["Restocks", data ? current.length : "—"],
            ["Measured ends", data ? closed.length : "—"],
            [
              store === "costco" ? "Local returns" : "SKUs with prices",
              store === "costco" ? (data ? local.length : "—") : market ? quotes.length : "—",
            ],
          ].map(([title, n]) => (
            <div key={title} className="rounded-xl bg-pane-2 p-3">
              <dt className="text-xs text-ink-2">{title}</dt>
              <dd className="display mt-1 text-2xl tabular-nums">{n}</dd>
            </div>
          ))}
        </dl>
        {data && (
          <p className="text-xs text-ink-2">
            Restocks · {period(data)} through <Stamp time={data.asOf} /> · Up to 30 days. Prices cover all retained
            listings.
          </p>
        )}
        <nav className="flex flex-wrap gap-x-5 gap-y-1">
          <a className={anchor} href="#offer-history">
            Find an item ↓
          </a>
          {store === "amazon" && (
            <a className={anchor} href="#amazon-observations">
              Five past drops ↓
            </a>
          )}
          <Link className={anchor} href={shopUrl(store)}>
            Current {name} stock →
          </Link>
          <Link className={anchor} href={info.action[0]}>
            {info.action[1]} →
          </Link>
        </nav>
      </section>
      <section className="pane space-y-3 p-4 sm:p-6">
        <h2 className="text-lg font-semibold">{info.question}</h2>
        <p className="max-w-3xl text-sm leading-relaxed">{info.answer}</p>
        {week && (
          <p className="text-sm leading-relaxed text-ink-2">
            Since <Stamp time={week.since} /> · {week.count} confirmed {week.count === 1 ? "return" : "returns"} across{" "}
            {week.productCount} {week.productCount === 1 ? "product" : "products"}.
            {current.length < minimumEvents && " Too few returns to establish a typical day or hour."}
          </p>
        )}
        {(store === "amazon" || store === "walmart") && market && (
          <p className="text-sm text-ink-2">
            {marketplace.length} of {items.length} listings have third-party shipping prices on record. A seller change
            alone never counts as a drop.
          </p>
        )}
        {store === "costco" && (
          <div className="flex flex-wrap gap-x-5">
            <Link className={anchor} href={directoryPath}>
              Warehouse records for {localListing.sku} →
            </Link>
            <Link className={anchor} href={costcoPath(undefined, "queue")}>
              Waiting room checks →
            </Link>
          </div>
        )}
      </section>
      {!!recentLog.length && (
        <section className="pane p-4 sm:p-6">
          <h2 className="text-lg font-semibold">Most recent {name} shipping returns</h2>
          <Log rows={recentLog.slice(0, 20)} />
          <p className="text-xs text-ink-2">Earlier incomplete records are excluded from counts and patterns.</p>
        </section>
      )}
      {data && (
        <section className="pane space-y-2 p-4 sm:p-6">
          <h2 className="text-lg font-semibold">How long did {name} Pokémon stock last?</h2>
          <p className="text-sm leading-relaxed">
            {median
              ? "Median time after confirmation · " + median + " across " + closed.length + " measured returns."
              : closed.length
                ? "We have " +
                  closed.length +
                  " measured " +
                  (closed.length === 1 ? "window" : "windows") +
                  ". A typical time needs " +
                  minimumEvents +
                  "."
                : "No complete sellout window yet. We need a confirmed return followed by a verified out-of-stock reading."}
          </p>
          {closed.length > 0 && <Log rows={closed.slice(0, 5)} sellout />}
          {!closed.length && !!spans.length && (
            <div className="space-y-2 pt-1">
              <h3 className="text-sm font-semibold">Separate in-stock observations</h3>
              {spans.slice(0, 3).map(({ l, span }) => (
                <p className="text-sm leading-relaxed text-ink-2" key={l.key}>
                  <Link className="font-medium text-accent" href={l.path + "#shipping-record"}>
                    {l.product.title}
                  </Link>{" "}
                  · {usd(span.price)} confirmed <Stamp time={span.start} />.{" "}
                  {span.sameOffer ? "Same offer" : "Another shipping signal"} at <Stamp time={span.end} /> (
                  {elapsed(span.delta)} apart).
                </p>
              ))}
              <p className="text-xs text-ink-2">
                Orders may have been unavailable between these checks. These intervals are excluded from sellout
                statistics.
              </p>
            </div>
          )}
          <Link href={selloutPath} className={anchor}>
            Compare sellout records →
          </Link>
        </section>
      )}
      {store === "amazon" && <AmazonObservations />}
      <Patterns rows={current} />
      <CurrentNotices rows={feed.current} hideEmpty />
      <RecentNotices rows={feed.past} />
      {!!local.length && locations && (
        <section className="pane p-4 sm:p-6">
          <h2 className="text-lg font-semibold">Warehouse returns · Item {localListing.sku}</h2>
          {local.slice(0, 8).map((r) => (
            <p key={r.warehouse + r.checked_at}>
              <Link className={anchor} href={costcoPath(locations.get(r.warehouse), "in-store", localListing)}>
                {locations.get(r.warehouse)!.label}
              </Link>{" "}
              · <Stamp time={Date.parse(r.checked_at)} />
            </p>
          ))}
        </section>
      )}
      <RecordTable items={items} archive={data} market={market} />
      <EarlierReports view={reported} path={retailerHistory(store)} />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: title,
          url: base + retailerHistory(store),
          numberOfItems: items.length,
          itemListElement: evidence.map(({ l }, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: [l.product.title, l.variant, l.sku].filter(Boolean).join(" · "),
            url: base + l.path + "#offer-history",
          })),
        }}
      />
      <Faq
        title="Reading this history"
        items={[
          { q: info.follow, a: info.detail },
          ...(store === "costco"
            ? [
                {
                  q: "How long does a Costco warehouse have stock after opening?",
                  a: "Local reports can lag. They don’t tell us when boxes reached the floor or the last sale happened. Check the warehouse time and call before driving.",
                },
              ]
            : []),
          {
            q: "Which price can I compare with MSRP?",
            a: "Use the in-stock low for the exact edition. The last asking price can include sold-out listings and third parties. Tax and shipping are extra.",
          },
          {
            q: "Can I use a past price to place an order?",
            a: "No. Open the current listing and verify the seller and delivery option. Costco reports orderability without a live price.",
          },
          ...reported.answers,
        ]}
      />
      <nav className="flex flex-wrap gap-x-5">
        <Link href={historyPath} className={anchor}>
          All US history →
        </Link>
        {shops
          .filter((s) => s !== store)
          .map((s) => (
            <Link href={retailerHistory(s)} key={s} className={anchor}>
              {retailers[s]} →
            </Link>
          ))}
      </nav>
    </>
  );
}
