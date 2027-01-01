import { CheckClock } from "./StockRefresh";
import { history, offerHistory, offerTimeline, inventory } from "@/lib/pokemon/publicRead";
import { type HistorySnapshot } from "@/lib/pokemon/history";
import { ProductRecord } from "./RecordTable";
import { RecordFacts } from "./RecordFacts";
import { listingEvidence } from "@/lib/pokemon/retailHistory";
import { groupAnswers, groupFacts, productAnswers, productFacts } from "@/lib/pokemon/recordFacts";
import { groupReports, productReports } from "@/lib/pokemon/reportArchive";
import { EarlierReports } from "./EarlierReports";
import { buyerUrl, buyingPath } from "@/lib/pokemon/buying";
import { retailerHistory } from "@/lib/pokemon/pages";
import { HistoryCard } from "./History";
import { type MarketData, type Timeline } from "@/lib/pokemon/offerHistory";
import { ProductVerdict, MarketIndex, OfferDetails } from "./OfferHistory";
import { selloutPath } from "@/lib/pokemon/pages";
import { CostcoNav } from "./Costco";
import { CurrentNotices, RecentNotices, releaseFeed } from "./Releases";
import { publicNow } from "@/lib/pokemon/publicCycle";
import { publicListing } from "./publicListing";
import { priceGuide, priceGuidePath, tinPrices } from "@/lib/pokemon/prices";
import { noticesPath } from "@/lib/pokemon/events";
import { AlertPreview } from "./AlertPreview";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { JsonLd } from "@/components/seo/JsonLd";
import { Faq } from "@/components/seo/Faq";
import { StockIcon } from "@/components/stock/StockIcon";
import { setupEntry } from "@/lib/pokemon/entry";
import { setupState, setupUrl } from "@/lib/pokemon/setup";
import { base, products, listings, plans, sets, shops, retailers, planSummary, type Retailer, type Listing } from "@/lib/pokemon/catalog";
import {
  account,
  pricing,
  us,
  matrix,
  available,
  stores,
  compare,
  shopUrl,
  seriesUrl,
  formats,
  formatUrl,
  pairs,
  help,
  timingPath,
  multiSets,
  type PageInfo,
  type Card,
} from "@/lib/pokemon/pages";
import { amazonChecks, listingTimingFaq, timingFaq, policies, publicSeconds, planTargets } from "@/lib/pokemon/guides";
import { editionAnswer } from "@/lib/pokemon/editionAnswers";
import { details, manual } from "@/lib/pokemon/details";
import { status, type Stock } from "@/lib/pokemon/signals";


const money = (price: number) => "$" + (price / 100).toFixed(2);
const date = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  timeZoneName: "short",
}).format;
const count = (n: number, noun: string) => n + " " + noun + (n === 1 ? "" : "s");
const skuLabels = { target: "TCIN", walmart: "Item", costco: "Item", amazon: "ASIN" };
const nameList = (keys: Retailer[]) => [...new Set(keys)].map((k) => retailers[k]).join(", ");
const offerLabel = (l: Listing) => retailers[l.store] + (l.variant ? " · " + l.variant : "");
function readRows(data: Map<string, Stock>, current: Awaited<ReturnType<typeof releaseFeed>>["current"]) {
  const restricted = new Set(current.map((r) => r.listing.key));
  const now = publicNow();
  return listings.map((l) => {
    const row = publicListing(l, data, now);
    // The calendar and stock snapshot may change between the two reads.
    if (restricted.has(l.key) && row.state === "available")
      return { ...l, ...row, state: "unknown" as const, price: null };
    return { ...l, ...row };
  });
}
type Row = ReturnType<typeof readRows>[number];
function hasRecentCheck(r: Row) {
  return r.state !== "unknown" && r.state !== "unverified";
}
function caption(r: Row) {
  if (r.state === "drawing") return "Drawing listed · Check Walmart";
  return status[r.state] + (r.state === "available" && r.price ? " · " + money(r.price) : "");
}
function CheckTime({ r }: { r: Row }) {
  return r.at ? (
    <CheckClock at={r.at.getTime()} item={r.key} label="Checked " className="block text-xs tabular-nums text-ink-2" />
  ) : null;
}
function Summary({ r }: { r: Row }) {
  return (
    <span className={r.state === "available" ? "font-semibold text-ok" : "font-medium"}>
      {r.state === "available" && <span aria-hidden className="me-2 inline-block size-2 rounded-full bg-current align-middle" />}
      {caption(r)}
    </span>
  );
}
function More({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="rw-disclosure border-t border-line text-sm">
      <summary>{title}</summary>
      <div className="max-w-3xl space-y-2 pb-3 leading-relaxed text-ink-2">{children}</div>
    </details>
  );
}
function Checked({ r }: { r: Row }) {
  return (
    <span className="block text-xs leading-relaxed text-ink-3">
      {r.at ? (
        <>
          Last check <CheckClock at={r.at.getTime()} item={r.key} />
        </>
      ) : null}
      {r.restock && (
        <span className="block">
          Last restock <time dateTime={r.restock.toISOString()}>{date(r.restock)}</time>
        </span>
      )}
    </span>
  );
}
function External({ url, label, primary = false }: { url: string; label: string; primary?: boolean }) {
  return (
    <a
      href={url}
      rel="noopener noreferrer"
      target="_blank"
      className={primary ? "btn btn-primary w-full sm:w-auto" : "inline-block break-words font-medium text-accent hover:underline"}
    >
      {label} <span aria-hidden>↗</span>
    </a>
  );
}
function RowLink({ r, showProduct = false }: { r: Row; showProduct?: boolean }) {
  return (
    <div className="space-y-2 py-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <Link href={r.path} className="font-semibold hover:text-accent">
          {showProduct ? r.product.title + " · " : ""}
          {offerLabel(r)} →
        </Link>
        <Summary r={r} />
      </div>
      <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2 text-sm">
        <Checked r={r} />
        <External url={r.url} label={skuLabels[r.store] + " " + r.sku} />
      </div>
    </div>
  );
}
function Options({ title, links }: { title: string; links: string[][] }) {
  if (!links.length) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">{title}</h2>
      <ul className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
        {links.map(([path, label, sub]) => (
          <li key={path} className="border-b border-line">
            <Link href={path} className="flex h-full items-center justify-between gap-3 py-3 text-sm hover:text-accent">
              <span>
                <span className="font-medium">{label}</span>
                {sub && <span className="mt-1 block text-xs text-ink-3">{sub}</span>}
              </span>
              <span aria-hidden className="text-accent">
                →
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
function ProductView({ page, product, rows, notices, archive, market, timeline }: { archive:HistorySnapshot; market:MarketData; timeline:Timeline; page: PageInfo; product: Card; rows: Row[]; notices: React.ReactNode }) {
  const { store } = page;
  const setupHref = setupEntry(page.path);
  const matches = rows.filter((r) => r.store === store);
  const reference = priceGuide(product.id);
  const benchmark = reference.kind === "msrp" ? "US MSRP" :
    reference.kind === "variant" ? "5 packs · Target reference" : "Costco bundle reference";
  const primary = matches[0];
  const multiple = matches.length > 1;
  const tip = editionAnswer(product.id, store, primary);
  const pack = formats.find((f) => f.match(product));
  const guide = store && !primary ? manual(product, store) : undefined;
  const policy = primary ? policies[primary.store] : "";
  const alternative = guide?.alternative ? products.find((p) => p.path === guide.alternative) : undefined;
  const costcoOnly = product.stores.every((s) => s === "costco");
  const timingStores = store ? [store] : product.stores;
  const pausedCostco = !guide && costcoOnly && !rows.some(hasRecentCheck) ? rows[0] : undefined;
  const available = rows.filter((r) => r.state === "available" && (!store || r.store === store));
  // A historical price observation cannot establish current checkout availability.
  const pricedOffers = available
    .filter((r) => r.price !== null)
    .sort((a, b) => a.price! - b.price!);
  const answer = store
    ? primary
      ? "At the last check · " + matches.map((r) => offerLabel(r) + " · " + caption(r)).join(". ") + ". " + policy
      : "Manual check only at " + retailers[store] + ". " + guide!.reason
    : available.length
      ? "At the last check · Confirmed online at " + [...pricedOffers, ...available.filter((r) => r.price === null)]
          .map((r) => offerLabel(r) + (r.price === null ? " (check price at retailer)" : " for " + money(r.price))).join(", ") + "."
      : rows.every((r) => r.state === "unavailable")
        ? "All monitored listings for this edition showed out of stock at the last check."
        : "No confirmed online offer for this edition.";
  const observations = pricedOffers.flatMap((r) => r.at ? [{
    "@context": "https://schema.org",
    "@type": "Observation",
    name: retailers[r.store] + " · Observed price for shipping",
    observationDate: r.at.toISOString(),
    observationAbout: {
      "@type": "Product",
      name: r.product.title + (r.variant ? " · " + r.variant : ""),
      sku: r.sku,
      url: r.url,
    },
    measuredProperty: { "@id": "https://schema.org/price" },
    unitText: "USD",
    value: r.price! / 100,
  }] : []);
  const aboveMsrp = reference.kind === "msrp" && pricedOffers.length && pricedOffers[0].price! > reference.cents
    ? pricedOffers[0].price! - reference.cents
    : 0;
  const peers = shops.filter((k) => k !== store);
  const related = products.filter((p) => p !== product && (p.series === product.series || p.name === product.name));
  const watch = "One watch for this edition includes " + nameList(rows.map((r) => r.store)) + ".";
  const q = "Is " + product.title + " in stock " + (store ? "at " + retailers[store] : "online in the US") + "?";
  const info = details(product, store);
  const record = { product, store, rows, evidence: listingEvidence(rows, archive, market), since: archive?.since ?? null, local: archive?.local };
  const reported = productReports({ product, store, rows });
  const productSchema = {
    "@type": "Product",
    name: "Pokémon TCG " + product.title,
    description: info.description,
    brand: { "@type": "Brand", name: "Pokémon" },
    ...(primary && !multiple ? { sku: primary.sku } : {}),
  };
  return (
    <>
      <JsonLd
        data={
          observations.length
            ? [{ "@context": "https://schema.org", ...productSchema, url: base + page.path }, ...observations]
            : {
                "@context": "https://schema.org",
                "@type": "WebPage",
                name: page.title,
                url: base + page.path,
                description: answer,
                about: { "@type": "Thing", name: productSchema.name, description: info.description },
              }
        }
      />
      <section className="pane space-y-3 px-4 pb-1 pt-5 sm:px-6 sm:pt-6">
        <div className="eyebrow">
          {guide
            ? "US online · Buying guide"
            : multiple
              ? "US online · One watch for both designs"
              : primary
                ? "US online · " + skuLabels[primary.store] + " " + primary.sku
                : "US online · " + count(product.stores.length, "monitored retailer")}
        </div>
        {!guide && <ProductVerdict rows={primary ? matches : rows} market={market} archive={archive}/>}
        {multiple ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {matches.map((r) => (
                <div key={r.key} className="space-y-2 rounded-xl border border-line p-4">
                  <h2 className="text-lg font-semibold">{r.variant} collection</h2>
                  <Summary r={r} />
                  <Checked r={r} />
                  <External url={r.url} label={"Check " + r.variant + " · " + skuLabels[r.store] + " " + r.sku} />
                </div>
              ))}
            </div>
          </>
        ) : primary ? (
          <>
            <div className="flex items-center gap-2 text-sm"><Summary r={primary} /></div>
            <Checked r={primary} />
          </>
        ) : guide ? (
          <p className="max-w-3xl text-lg leading-relaxed" data-pokemon-verdict="">{answer}</p>
        ) : null}
        {!pausedCostco && (
          <Link
            href={priceGuidePath + "#" + product.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-pane-2 px-3 py-2.5 text-sm hover:ring-1 hover:ring-accent"
          >
            <span>
              {reference.kind === "variant" && store !== "target" ? (
                <span>Compare 4-pack and 5-pack tin prices</span>
              ) : (
                <>
                  {benchmark} <strong className="ms-1 text-base tabular-nums">{money(reference.cents)}</strong>
                  {reference.kind === "variant" && <span className="block text-xs text-ink-2">Not an official MSRP</span>}
                </>
              )}
              {aboveMsrp > 0 && (
                <span className="mt-0.5 block text-xs text-ink-2">
                  {pricedOffers.length > 1 ? "Lowest offer" : "Offer"} was {money(aboveMsrp)} above MSRP
                </span>
              )}
            </span>
            <span className="font-medium text-accent">Price sources →</span>
          </Link>
        )}
        {guide && (
          <p className="text-sm text-ink-2">No automatic alerts for this retailer and edition.</p>
        )}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          {/* Alerts can be set up whether or not the last stock check answered. */}
          {!guide && setupHref && (
            <Link href={setupHref} className="btn btn-primary w-full sm:w-auto">
              Track this product
            </Link>
          )}
          {pausedCostco ? (
            <External url={pausedCostco.url} label="Check Costco" primary={!setupHref} />
          ) : primary && !multiple && <External url={primary.url} label={"Check " + retailers[primary.store]} />}
          {guide && <External url={guide.url} label={guide.label} />}
          {alternative && (
            <Link href={alternative.path + "/" + store} className="text-sm font-medium text-accent">
              Compare the monitored {alternative.name} →
            </Link>
          )}
          {guide && (
            <Link className="btn btn-ghost btn-sm" href={product.path}>
              See monitored retailers
            </Link>
          )}
        </div>
        {!guide && !pausedCostco && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-2">
            <Link href={timingPath} className="font-medium text-ink hover:underline">
              {costcoOnly ? "Fixed stock checks"
                : timingStores.length === 1 && timingStores[0] === "amazon" ? amazonChecks
                : `Paid plans · ${planTargets}`}
            </Link>
            <span>{`Page refresh · ${publicSeconds}s`}</span>
            {costcoOnly && <span>Stock only · Check price at Costco</span>}
            <Link href={pricing} className="text-accent hover:underline">
              Plans from $5/month
            </Link>
          </div>
        )}
        <div>
          {primary && <More title={"Buying at " + retailers[primary.store]}>{policy}</More>}
          {!guide && !costcoOnly && (
            <More title="Included retailers and price limits">{watch} Choose this price as your alert limit in step 2.</More>
          )}
          <More title="How to identify this edition">
            <p>{info.description}</p>
            <p>{product.note}</p>
            <External url={info.source} label={info.label} />
          </More>
        </div>
      </section>
      {costcoOnly && (!store || store==="costco") && <CostcoNav item={rows[0]} />}
      <RecordFacts
        subject={product.title + (primary ? " at " + retailers[primary.store] : guide ? " at monitored retailers" : "")}
        facts={productFacts(record)}
      />
      {!guide && <ProductRecord items={primary ? matches : rows} archive={archive} market={market} timeline={timeline} />}
      {notices}
      {primary ? <OfferDetails items={matches} market={market} archive={archive} timeline={timeline} path={page.path} /> :
        <MarketIndex items={rows} product market={market} manual={store ? retailers[store] : undefined}/>}
      <HistoryCard data={archive} items={primary ? matches : rows}
        context={primary ? retailers[primary.store] : guide ? "Other stores for this product" : "This product"} detail />
      <EarlierReports view={reported} path={page.path} />
      <section className="pane px-5 pb-2 pt-5 sm:px-6">
        <h2 className="pb-3 text-xl font-semibold">
          {store ? "Other retailers for this edition" : "Compare all " + shops.length + " retailers"}
        </h2>
        <div className="divide-y divide-line">
          {peers.map((k) => {
            const offers = rows.filter((r) => r.store === k);
            return offers.length ? (
              offers.map((r) => <RowLink key={r.key} r={r} />)
            ) : (
              <div key={k} className="space-y-1 py-4">
                <Link className="font-semibold hover:text-accent" href={product.path + "/" + k}>
                  {retailers[k]} · Manual guide →
                </Link>
                <p className="text-sm leading-relaxed text-ink-2">{manual(product, k).reason}</p>
              </div>
            );
          })}
        </div>
      </section>
      <div className="flex flex-wrap gap-3 text-sm text-accent">
        <Link href={costcoOnly?help+"/costco-before-you-drive":store==="walmart"||store==="amazon"?help+"/avoid-marketplace-sellers":help+"/msrp-alerts"}>
          {costcoOnly?"Check before driving":store==="walmart"||store==="amazon"?"How to verify the seller":reference.kind==="variant"?"How to set a price limit":"How to get MSRP alerts"} →
        </Link>
        <Link href={buyerUrl(costcoOnly ? "costco-restock-alerts" : product.id === "30th-celebration-ultra-premium-collection" ? "30th-celebration-upc-price" : "at-msrp")}>
          {costcoOnly ? "Compare Costco buying options" : product.id === "30th-celebration-ultra-premium-collection" ? "Single UPC or two-pack?" : "Find stock at MSRP"} →
        </Link>
        {pack && <Link href={formatUrl(pack.id)}>Compare {pack.name} →</Link>}
        {store && <Link href={shopUrl(store)}>All Pokémon at {retailers[store]} →</Link>}
        {store && multiSets.includes(product.series) && (
          <Link href={seriesUrl(product.series) + "/" + store}>
            {product.series} at {retailers[store]} →
          </Link>
        )}
      </div>
      <Options
        title={store ? "Related products at " + retailers[store] : "Compare related products"}
        links={related.map((p) => [
          p.path + (store ? "/" + store : ""),
          p.title,
          store ? (p.stores.includes(store) ? "Monitored" : "Manual guide") : count(p.stores.length, "monitored retailer"),
        ])}
      />
      <Faq
        title="Buying this edition"
        items={[
          { q, a: answer },
          ...(aboveMsrp > 0 ? [{
            q: "Is " + product.title + " available at MSRP" + (store ? " at " + retailers[store] : "") + "?",
            a: "The lowest confirmed offer was " + money(pricedOffers[0].price!) + ", " + money(aboveMsrp) +
              " above the US MSRP of " + money(reference.cents) + ". Select the MSRP limit to skip higher prices.",
          }] : []),
          reference.kind === "variant" ? {
            q: store === "target" ? "How much is the five-pack tin at Target?" : "How do the two tin prices differ?",
            a: store === "target"
              ? "Target lists the five-pack tin at " + money(reference.cents) + " before tax and shipping. " + reference.note
              : tinPrices(reference),
          } : {
            q: "What is the " + benchmark + " for " + product.title + "?",
            a:
              "The " +
              benchmark +
              " is " +
              money(reference.cents) +
              " before tax and shipping. " +
              (reference.kind === "msrp"
                ? "Retailers may charge a different price."
                : "This historical reference covers the full bundle. Costco alerts track stock only, without price limits.") +
              (guide || costcoOnly ? "" : " You can select this limit for restock alerts."),
          },
          ...(tip ? [tip] : []),
          { q: "What comes in " + product.title + "?", a: info.description },
          ...productAnswers(record),
          ...reported.answers,
          {
            q: guide ? "Can I get a " + retailers[store!] + " alert for this product?" : "Which stores does one watch cover?",
            a: (guide ? "This retailer is currently manual only. " : "") + watch,
          },
          listingTimingFaq(product.title + (store ? " at " + retailers[store] : ""), guide ? [] : timingStores),
        ]}
      />
    </>
  );
}
function Grid({ cards, keys, rows }: { cards: Card[]; keys: Retailer[]; rows: Row[] }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Coverage by product</h2>
      <p className="text-sm text-ink-2">
        Select a listing for details. Manual guides have no alerts. Scroll across for more stores.
      </p>
      <div
        className="pane relative max-h-[68svh] overflow-auto"
        tabIndex={0}
        role="region"
        aria-label="Product and retailer comparison"
      >
        <table className="w-full text-left text-sm">
          <caption className="sr-only">US online stock at {nameList(keys)}</caption>
          <thead className="sticky top-0 z-10 bg-[var(--pane)]">
            <tr className="border-b border-line">
              <th scope="col" className="sticky left-0 bg-[var(--pane)] p-4">
                Product
              </th>
              {keys.map((k) => (
                <th key={k} scope="col" className="p-3">
                  <Link href={shopUrl(k)} className="text-accent">
                    {retailers[k]}
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {cards.map((p) => (
              <tr key={p.id} className="align-top hover:bg-[var(--fill-1)]">
                <th scope="row" className="sticky left-0 z-[1] w-48 min-w-32 bg-[var(--pane)] p-3 font-medium">
                  <Link className="hover:text-accent" href={p.path}>
                    {p.title}
                  </Link>
                </th>
                {keys.map((k) => {
                  const matches = rows.filter((r) => r.product === p && r.store === k);
                  return (
                    <td key={k} className="min-w-32">
                      <Link className="block p-3 hover:underline" href={p.path + "/" + k}>
                        <span className="sr-only">
                          {p.title} at {retailers[k]} ·{" "}
                        </span>
                        {matches.length ? (
                          matches.map((r) => (
                            <span key={r.key} className="block">
                              {r.variant && <strong>{r.variant} · </strong>}
                              <Summary r={r} />
                              <CheckTime r={r} />
                            </span>
                          ))
                        ) : (
                          <span className="text-ink-3">Manual →</span>
                        )}
                      </Link>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
function CostcoAlerts({ cards }: { cards: Card[] }) {
  const plan = plans.find((p) => p.limit >= cards.length);
  // Pass an explicit list so an existing link never gains new products or
  // changes tier when the catalog grows. Only checkout can create a watch.
  const href = setupUrl(setupState({
    step: "1",
    focus: "costco",
    picks: plan ? cards.map((p) => p.id).join(",") : undefined,
  }));
  return (
    <div className="grid w-full gap-2 sm:w-auto">
      <Link href={href} className="btn btn-primary min-h-12 !px-3 max-[360px]:!text-sm">
        <StockIcon name="bell" />
        {plan
          ? cards.length === 1 ? "Track this Costco product" : `Track all ${cards.length} Costco products`
          : "Choose Costco products"}
      </Link>
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-ink-2 sm:text-sm">
        <Link href={pricing} className="font-medium hover:underline">
          {plan ? `$${plan.usd}/mo · up to ${plan.limit} products` : `From $${plans[0].usd}/mo`}
        </Link>
        <span aria-hidden>·</span>
        <Link href={timingPath} className="inline-flex items-center gap-1 text-accent hover:underline">
          <StockIcon name="time" />Fixed checks · Page refresh {publicSeconds}s
        </Link>
      </div>
    </div>
  );
}

function CostcoProducts({ cards, rows }: { cards: Card[]; rows: Row[] }) {
  return (
    <ul aria-label="Costco products" className="divide-y divide-line border-t border-line">
      {cards.map((p) => {
        const path = p.path + "/costco";
        const matches = rows.filter((r) => r.product === p);
        // The alert link never depends on the last stock check.
        const href = setupEntry(path);
        return (
          <li key={p.id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 py-3 sm:grid-cols-[1fr_auto_auto] sm:gap-x-6 sm:py-4">
            <Link href={path} className="group block text-sm sm:text-base">
              <span className="mb-1 block text-xs font-medium text-ink-2">{p.series}</span>
              <span className="font-semibold group-hover:text-accent">
                {p.name} <span aria-hidden className="text-accent">→</span>
              </span>
            </Link>
            <div className="col-span-2 space-y-1 sm:col-span-1 sm:text-end">
              {matches.map((r) => (
                <div key={r.key} className="flex flex-wrap items-baseline gap-x-2 text-xs text-ink-2 sm:block sm:text-sm">
                  <Summary r={r} />
                  <CheckTime r={r} />
                  {hasRecentCheck(r) && r.state !== "available" && (
                    <span className="text-xs tabular-nums sm:block">Reference {money(priceGuide(p.id).cents)}</span>
                  )}
                </div>
              ))}
            </div>
            <Link
              href={href ?? path}
              aria-label={href ? `Track ${p.title} at Costco` : `View product · ${p.title} at Costco`}
              className="btn btn-ghost btn-sm col-start-2 row-start-1 min-h-11 max-[375px]:!px-3 sm:col-start-3"
            >
              {href ? <><StockIcon name="bell" className="max-[375px]:hidden" /> Track</> : "View product"}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function CatalogList({ cards, store, rows }: { cards: Card[]; store?: Retailer; rows: Row[] }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">{store ? "Products at " + retailers[store] : "Browse by product"}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {cards.map((p) => {
          const matches = rows.filter((r) => r.product === p);
          return (
            <Link
              href={p.path + (store ? "/" + store : "")}
              key={p.id}
              className="pane flex flex-col justify-between gap-3 p-5 hover:ring-1 hover:ring-accent"
            >
              <div className="space-y-2">
                <p className="eyebrow">{p.series}</p>
                <h3 className="text-lg font-semibold">{p.name} →</h3>
                <p className="text-sm leading-relaxed text-ink-2">
                  {store && !matches.length ? manual(p, store).reason : details(p, store).description}
                </p>
              </div>
              {store ? (
                matches.length ? (
                  matches.map((r) => (
                    <div className="space-y-1 text-sm" key={r.key}>
                      {r.variant && <strong>{r.variant} · </strong>}
                      <Summary r={r} />
                      <Checked r={r} />
                    </div>
                  ))
                ) : (
                  <span className="text-sm font-medium text-ink-2">Manual guide · No alerts</span>
                )
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {matches.map((r) => (
                    <li key={r.key} className="py-2">
                      <div className="flex flex-wrap justify-between gap-x-2">
                        <span>{offerLabel(r)}</span>
                        <Summary r={r} />
                      </div>
                      <CheckTime r={r} />
                    </li>
                  ))}
                </ul>
              )}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function TopLinks({ page, rows }: { page: PageInfo; rows: Row[] }) {
  const { kind, store, series } = page;
  const overview = kind === "home" || kind === "us";
  const stats = (s: string, k?: Retailer) => {
    const inSet = products.filter((p) => p.series === s);
    const num = k ? inSet.filter((p) => p.stores.includes(k)).length : inSet.length;
    return k ? num + " of " + inSet.length + " monitored" : count(num, "product");
  };
  return (
    <>
      {overview && (
        <div id="watchlist-picks" className="scroll-mt-28">
          <Options
            title="Watch list picks"
            links={products.filter((p) => p.pick).map((p) => [p.path, p.title, nameList(p.stores)])}
          />
          <p className="mt-3 text-sm text-ink-2">
            Use the retailer pages to compare prices for the same edition. Our picks include frequently restocked sets and
            harder-to-find boxes. A fresh listing is never guaranteed.
          </p>
        </div>
      )}
      {overview && <Options title="Browse by series" links={sets.map((s) => [seriesUrl(s), s, stats(s)])} />}
      {(overview || kind === "stores" || kind === "series") && (
        <Options
          title={series ? "Find " + series + " by retailer" : "Browse by retailer"}
          links={shops.map((k) => {
            const path = series
              ? (multiSets.includes(series) ? seriesUrl(series) : products.find((p) => p.series === series)!.path) + "/" + k
              : shopUrl(k);
            return [
              path,
              retailers[k],
              series ? stats(series, k) : count(rows.filter((r) => r.store === k).length, "monitored listing"),
            ];
          })}
        />
      )}
      {kind === "shop" && store && (
        <Options
          title={"Series at " + retailers[store]}
          links={sets.map((s) => [
            (multiSets.includes(s) ? seriesUrl(s) : products.find((p) => p.series === s)!.path) + "/" + store,
            s,
            stats(s, store),
          ])}
        />
      )}
      {overview && (
        <Options
          title="Browse by package"
          links={formats.map((f) => [formatUrl(f.id), f.name, count(products.filter(f.match).length, "product")])}
        />
      )}
      {["stores", "compare", "shop", "pair"].includes(kind) && (
        <Options
          title="Compare two retailers"
          links={pairs
            .filter((p) => p !== page.pair && (!store || p.a === store || p.b === store))
            .map((p) => [
              p.path,
              p.name,
              count(products.filter((x) => x.stores.includes(p.a) && x.stores.includes(p.b)).length, "product") +
                " monitored at both",
            ])}
        />
      )}
    </>
  );
}
export async function StockView({ page, before }: { page: PageInfo; before?:number }) {
  const { kind, series, store, pair, format, product } = page;
  const cards = products.filter(
    (p) => (!series || series === p.series) && (!format || format.match(p)) && (!product || product === p),
  );
  const keys = pair ? [pair.a, pair.b] : store ? [store] : shops;
  const items = listings.filter((l) => cards.includes(l.product) && keys.includes(l.store));
  const [archive, data, feed, market, timeline] = await Promise.all([
    history(),
    inventory().catch(() => null),
    releaseFeed({ items }),
    offerHistory(),
    product && store ? offerTimeline(items,before) : null,
  ]);
  const notices = (
    <>
      <CurrentNotices rows={feed.current} hideEmpty={!product || !items.some((l) => ["amazon", "walmart"].includes(l.store))} />
      <RecentNotices rows={feed.past} />
    </>
  );
  const all = readRows(data ?? new Map(), feed.current);
  const context = all.filter((r) => cards.includes(r.product));
  const rows = context.filter((r) => keys.includes(r.store));
  const open = rows.filter((r) => r.state === "available");
  const observed = rows.filter(hasRecentCheck);
  const checked = Math.max(0, ...rows.map((r) => r.at?.getTime() ?? 0));
  const numOpen = new Set(open.map((r) => r.product)).size;
  const tracked = [...new Set(rows.map((r) => r.product))];
  const monitoredProducts = tracked.length;
  const costco = kind === "shop" && store === "costco" && tracked.length > 0;
  const manualCards = costco ? cards.filter((p) => !tracked.includes(p)) : [];
  const guides = cards.length * keys.length - new Set(rows.map((r) => r.path)).size;
  const common = pair ? cards.filter((p) => p.stores.includes(pair.a) && p.stores.includes(pair.b)).length : 0;
  const intro = pair
    ? count(common, "product") +
      (common === 1 ? " has" : " have") +
      " automatic checks at both stores. Compare prices only for matching editions. A separate multipack can have a different number of boosters."
    : page.description;
  const answer = !rows.length
    ? "These editions currently have manual guides only at " + nameList(keys) + ". Check each product for monitored alternatives."
    : !observed.length
      ? "No online offer is on record for these listings. Open a retailer link to check directly."
      : open.length
        ? count(numOpen, "product") +
          " had confirmed online stock at " +
          nameList([...new Set(open.map((r) => r.store))]) +
          "."
        : "The last check found no eligible online offers among " +
          count(rows.length, "monitored listing") +
          ". Check individual listings for restrictions.";
  const setupHref = setupEntry(page.path);
  const at = store ? " at " + retailers[store] : "";
  const group =
    ["shop", "series", "seriesShop", "format", "pair"].includes(kind) && rows.length > 0
      ? {
          subject: pair
            ? "Pokémon cards at " + retailers[pair.a] + " and " + retailers[pair.b]
            : series
              ? series + " products" + at
              : format
                ? "Pokémon " + format.name
                : "Pokémon cards" + at,
          rows,
          evidence: listingEvidence(rows, archive, market),
          since: archive?.since ?? null,
        }
      : null;
  const reported = group ? groupReports(group) : null;
  const showCards = ["us", "format", "series", "shop", "seriesShop"].includes(kind);
  const showTable = kind === "coverage" || kind === "pair";
  const showStores = kind === "stores" || kind === "pair" || kind === "compare";
  const showOffers = kind === "available" || kind === "home";
  const itemLinks = showOffers
    ? open.slice(0, kind === "home" ? 5 : undefined).map((r) => [r.path, r.product.title + " at " + offerLabel(r)])
    : showStores && !pair
      ? pairs.map((p) => [p.path, p.name])
      : (costco ? [...tracked, ...manualCards] : cards).map((p) => [p.path + (store ? "/" + store : ""), p.title]);
  return (
    <>
      {product ? (
        <>
          <ProductView page={page} product={product} rows={context} notices={notices} archive={archive} market={market} timeline={timeline} />
        </>
      ) : (
        <>
          {itemLinks.length > 0 && (
            <JsonLd
              data={{
                "@context": "https://schema.org",
                "@type": "ItemList",
                name: page.title,
                itemListElement: itemLinks.map(([path, name], i) => ({
                  "@type": "ListItem",
                  position: i + 1,
                  url: base + path,
                  name,
                })),
              }}
            />
          )}
          <section className="pane space-y-4 px-4 pb-1 pt-5 sm:px-6 sm:pt-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 space-y-1 sm:flex-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-accent">
                  <StockIcon name={store ? "storefront" : "cards"} />US online stock
                </div>
                <p className="max-w-3xl text-lg font-semibold leading-snug">
                  {kind === "home" ? `Paid plans · ${planTargets}` :
                    !rows.length ? "Manual guides only" : !observed.length ? "No confirmed online offers" :
                    open.length ? count(numOpen, "product") + " in stock at last check" : "No confirmed online offers"}
                </p>
                {kind === "home" ? (
                  <p className="text-sm text-ink-2">
                    Page refresh · {publicSeconds}s ·{" "}
                    <Link href={timingPath} className="text-accent hover:underline">How it works</Link>
                  </p>
                ) : store && rows.length && !costco ? (
                  <Link href={timingPath} className="text-sm text-ink-2 hover:underline">
                    {store === "amazon" ? amazonChecks : store === "costco" ? "Costco shipping · Fixed checks" : store === "walmart" ? `Paid plans · ${planTargets}` : `${retailers[store]} shipping · ${planTargets}`} · Page refresh {publicSeconds}s
                  </Link>
                ) : !observed.length && <p className="text-sm text-ink-2">Check availability at the retailer.</p>}
              </div>
              {costco ? (
                <CostcoAlerts cards={tracked} />
              ) : (
                <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 sm:w-auto">
                  {rows.length > 0 && setupHref && (
                    <Link href={setupHref} className="btn btn-primary">
                      <StockIcon name="bell" /> Set up alerts
                    </Link>
                  )}
                  <Link href={pricing} className="text-sm font-medium text-accent hover:underline">
                    From $5/month
                  </Link>
                </div>
              )}
            </div>
            <p className="max-w-3xl text-sm leading-relaxed" data-pokemon-verdict="">
              {answer}{" "}
              <a href="#offer-history" className="font-semibold text-accent hover:underline">Price history ↓</a>
              {open.length>0 && kind!=="available" && <> · <Link href={available} className="text-accent hover:underline">All recent offers →</Link></>}
            </p>
            <nav className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-accent" aria-label="Stock and buying guides">
              {store && <Link href={retailerHistory(store)}>{retailers[store]} restock dates →</Link>}
              <Link href={buyingPath}>Buying guide →</Link>
              <Link href={buyerUrl(costco ? "costco-restock-alerts" : store === "walmart" ? "walmart-drawings" : "at-msrp")}>
                {costco ? "Warehouse or shipping?" : store === "walmart" ? "Drawing times" : "In stock at MSRP"} →
              </Link>
            </nav>
            {costco && <CostcoNav />}
            {costco ? <CostcoProducts cards={tracked} rows={rows} /> : (
              <dl className="grid grid-cols-3 gap-2">
                {([
                  ["cards", "Tracked", monitoredProducts, monitoredProducts === 1 ? "product" : "products"],
                  ["storefront", "Listings", rows.length, count(new Set(rows.map((r) => r.store)).size, "retailer")],
                  ["shop", "In stock", observed.length ? numOpen : "—", observed.length ? count(open.length, "offer") : "None on record"],
                ] as const).map(([icon, label, value, hint]) => (
                  <div className={"min-w-0 rounded-2xl px-2 py-3 sm:px-4 " + (icon === "shop" && open.length ? "bg-[var(--ok-soft)]" : "bg-[var(--fill-1)]")} key={label}>
                    <dt className="flex items-center gap-1.5 text-xs font-medium text-ink-2 sm:text-sm">
                      <StockIcon name={icon} className="max-[375px]:hidden" />{label}
                    </dt>
                    <dd className="display mt-2 text-2xl tabular-nums">{value}</dd>
                    <dd className="mt-1 text-xs text-ink-2">{hint}</dd>
                  </div>
                ))}
              </dl>
            )}
            {checked > 0 && (
              <p className="text-xs text-ink-3">
                Latest listing check · <CheckClock at={checked} items={rows.map(r => r.key)} />
              </p>
            )}
            <More title={store ? "Buying at " + retailers[store] : kind === "home" ? "How stock alerts work" : "What we check"}>
              <p>{intro}</p>
              {guides > 0 && <p>{count(guides, "manual guide")} · No automatic alerts for these listings.</p>}
              {kind === "seriesShop" && store && <p>{policies[store]}</p>}
            </More>
          </section>
          {group && <RecordFacts subject={group.subject} facts={groupFacts(group)} />}
          <nav
            className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6"
            aria-label="Pokémon stock tools"
          >
            {([
              [available, "In stock", "shop"],
              [us, "Products", "cards"],
              [priceGuidePath, "MSRP", "tag"],
              [noticesPath, "Releases", "bell"],
              [matrix, "Coverage", "storefront"],
              [compare, "Compare", "chart"],
            ] as const)
              .filter(([path]) => page.path !== path)
              .map(([path, label, icon]) => (
                <Link key={path} href={path} className="pane pane-hover inline-flex min-h-11 items-center gap-2 px-3 !rounded-xl font-medium">
                  <StockIcon name={icon} className="text-accent" />{label}
                </Link>
              ))}
          </nav>
          {notices}
          {showOffers && open.length > 0 && (
            <section className="pane px-5 py-4">
              <h2 className="text-xl font-semibold">Offers at last check</h2>
              <div className="divide-y divide-line">
                {open.slice(0, kind === "home" ? 5 : undefined).map((r) => (
                  <RowLink r={r} key={r.key} showProduct />
                ))}
              </div>
              {kind === "home" && open.length > 5 && (
                <Link className="text-sm text-accent" href={available}>
                  See all {open.length} offers →
                </Link>
              )}
            </section>
          )}
          {kind === "available" && !open.length && (
            <Options title="Check each retailer directly" links={shops.map((k) => [shopUrl(k), retailers[k], policies[k]])} />
          )}
          <MarketIndex items={rows} market={market} />
          <HistoryCard data={archive} items={rows} context={pair ? pair.name : store ? retailers[store] : series ?? format?.name ?? "US listings"} detail={!!store||!!series} />
          {showStores && (
            <section className="grid gap-3 sm:grid-cols-2">
              {keys.map((k) => (
                <div className="pane space-y-2 p-5" key={k}>
                  <h2 className="text-lg font-semibold">
                    <Link href={shopUrl(k)} className="text-accent">
                      {retailers[k]} →
                    </Link>
                  </h2>
                  <p className="text-sm font-medium">
                    {count(cards.filter((p) => p.stores.includes(k)).length, "monitored product")} ·{" "}
                    {count(open.filter((r) => r.store === k).length, "confirmed offer")}
                  </p>
                  <p className="text-sm leading-relaxed text-ink-2">{policies[k]}</p>
                  {!pair && (
                    <details className="rw-disclosure border-t border-line text-sm">
                      <summary>Stock and prices at {retailers[k]}</summary>
                      <div className="divide-y divide-line">
                        {rows.filter((r) => r.store === k).map((r) => (
                          <Link key={r.key} href={r.path} className="block py-2 hover:text-accent">
                            <span className="block">{r.product.title}{r.variant && " · " + r.variant}</span>
                            <Summary r={r} />
                            <CheckTime r={r} />
                          </Link>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              ))}
            </section>
          )}
          {reported && <EarlierReports view={reported} path={page.path} />}
          {showTable && <Grid cards={cards} keys={keys} rows={rows} />}
          {kind === "home" && <AlertPreview />}
          <nav className="grid gap-2 sm:grid-cols-3" aria-label="Shopping questions">
            {([
              [selloutPath, "How fast do boxes sell out?", "time"],
              [store === "costco" ? help+"/costco-before-you-drive" : store==="walmart" || store==="amazon" ? help+"/avoid-marketplace-sellers" : help+"/msrp-alerts",
                store === "costco" ? "Before a warehouse trip" : store==="walmart" || store==="amazon" ? "Check the seller" : "How to track MSRP", "tag"],
              [help+"/are-paid-alerts-worth-it", "Is a $5 plan worth it?", "bell"]
            ] as const).map(([href,label,icon])=><Link key={href} className="pane pane-hover flex min-h-12 items-center gap-2 px-4 py-3 text-sm font-medium" href={href}><StockIcon name={icon} className="text-accent"/>{label} →</Link>)}
          </nav>
          <TopLinks page={page} rows={rows} />
          {costco && manualCards.length > 0 && (
            <More title={`Other editions · ${count(manualCards.length, "manual guide")}`}>
              <CatalogList cards={manualCards} store={store} rows={rows} />
            </More>
          )}
          {showCards && !costco && <CatalogList cards={cards} store={store} rows={rows} />}
          {kind === "seriesShop" && series && (
            <Options
              title={"Check " + series + " at another store"}
              links={shops.filter((k) => k !== store).map((k) => [seriesUrl(series) + "/" + k, retailers[k]])}
            />
          )}
          {kind === "home" && (
            <section className="pane space-y-3 p-6">
              <h2 className="text-xl font-semibold">One product, one slot</h2>
              <p className="max-w-3xl text-ink-2">
                {planSummary} All monitored retailers included.
              </p>
              <div className="flex flex-wrap items-center gap-4">
                {setupHref && <Link className="btn btn-primary" href={setupHref}>Set up alerts</Link>}
                <Link className="text-sm text-accent" href={pricing}>
                  Compare plans
                </Link>
              </div>
            </section>
          )}
          <Faq
            title="About these checks"
            items={[
              {
                q: store
                  ? "How many " + (series ? series + " " : "") + "products have alerts at " + retailers[store] + "?"
                  : pair
                    ? "Which Pokémon products can I track at both stores?"
                    : "What does this page cover?",
                a:
                  (pair ? count(common, "product") + " monitored at both stores. " : "") +
                  count(monitoredProducts, "monitored product") +
                  " across " +
                  count(rows.length, "retailer listing") +
                  ". We also have " +
                  count(guides, "manual guide") +
                  " across " +
                  nameList(keys) +
                  ". Manual guides do not send alerts.",
              },
              { q: "Is there a confirmed online offer?", a: answer },
              ...(group ? groupAnswers(group) : []),
              ...(reported?.answers ?? []),
              ...(series === "Phantasmal Flames" || series === "White Flare"
                ? cards.flatMap((p) => {
                    const comparison = editionAnswer(p.id);
                    return comparison ? [comparison] : [];
                  })
                : []),
              store
                ? listingTimingFaq(`Pokémon ${series ?? "stock"} at ${retailers[store]}`, rows.length ? [store] : [])
                : rows.length && rows.every((r) => r.store === "costco")
                  ? listingTimingFaq("these Costco bundles", ["costco"])
                  : timingFaq,
              {
                q: "Does this include local pickup?",
                a: "These pages cover online orders in the United States. Enter your delivery address at checkout to verify eligibility. Local shelf and pickup stock may differ.",
              },
            ]}
          />
        </>
      )}
      <nav aria-label="Stock and membership resources" className="flex flex-wrap gap-x-5 gap-y-3 text-sm text-accent">
        {[
          [stores, "Retailers"],
          [matrix, "Coverage"],
          [help + "/stock-status", "Stock labels"],
          [timingPath, "Stock checks and alert speed"],
          [pricing, "Pricing"],
          [help, "Membership help"],
          [account, "My alerts"],
        ]
          .filter(([path]) => path !== page.path)
          .map(([path, label]) => (
            <Link key={path} href={path}>
              {label}
            </Link>
          ))}
      </nav>
    </>
  );
}
