/**
 * Answer pages for the two products on the wire that are not phones: Apple HomeView and Apple TV 4K. One template
 * draws them all, one page per entry of content/gear-questions.ts. The shape is the one this site's iPhone Duo
 * answer pages use: the question is the H1, a bold answer sentence opens the page and every H2, tables carry the
 * detail, a short FAQ closes, and the structured data is a WebPage with dateModified, a BreadcrumbList, a FAQPage,
 * a Dataset or a HowTo, and an ItemList of the stores with a listing.
 *
 * Three reads feed every figure: the status rows behind "now" (lib/content/gearNow.ts), the confirmed restocks from
 * the product's first logged day (restockTimes.ts productRestockTimes) and the newest restock rows (stock/queries
 * restockFeed). The log is only days old (gearSince), so a sentence that leans on history prints its sample; a usual
 * hour needs PATTERN_MIN restocks on PATTERN_MIN_DAYS days; a median shelf time needs SELLOUT_MIN timed restocks;
 * and a read that fails is reported as a failed read, never printed as a zero.
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { Breadcrumbs } from "@/components/seo/Related";
import { RichFaq } from "@/components/content/RichFaq";
import { JsonLd } from "@/components/seo/JsonLd";
import { NearMeFinder, type NearMeData } from "@/components/content/NearMeFinder";
import { Measured, Points, Stat, StatGrid, StepStrip, type Point } from "@/components/ui/Viz";
import { getFacts, tokenValue } from "@/lib/content/facts";
import { photo, src, srcSet } from "@/lib/content/images";
import type { Faq, Source } from "@/lib/content/types";
import { GEAR, appleFamilyUrl, appleName, catalogFor, cityLine, storeByNumber, storePath, storesIndexPath, storesOf, type CatalogItem, type Store } from "@/lib/apple/catalog";
import type { GearKey } from "@/lib/apple/catalog-core";
import { ALL_CODES, COUNTRIES, US, formatPrice, prefixOf, theName, type Country, type CountryCode } from "@/lib/apple/countries";
import { CHECK_NOTE, PAID_PLANS, PLANS, REMIND_NOTE, SPEED } from "@/lib/plans";
import { PATTERN_MIN, PATTERN_MIN_DAYS, WEEKDAY_MIN_SPAN, hourLabel, localStamp } from "@/lib/content/siteFacts";
import { busiestWindow, productRestockTimes, type RestockTimes } from "@/lib/content/restockTimes";
import { gearCountries, gearSnapshotFrom, gearWorld, type GearCountryNow, type GearSnapshot } from "@/lib/content/gearNow";
import { modelStock, restockFeed, type RestockRow } from "@/lib/stock/queries";
import { alertHref, itemListJsonLd, listWords, plural } from "@/lib/seo/enrich";
import { productPath } from "@/lib/seo/products";
import { treeOf } from "@/lib/seo/tree";
import { t } from "@/lib/i18n/server";
import { GEAR_COUNTRY_QUESTION_SLUGS, GEAR_SINCE_INTL, GEAR_SINCE_US, gearQuestionOf, gearQuestionsOf, gearSince, type GearQuestion, type GearQuestionKind } from "@/content/gear-questions";

const SITE = "https://restockwire.com";
const ORG = { "@id": `${SITE}/#organization` };
const APPLE_PICKUP = "https://www.apple.com/shop/shipping-pickup";
const WIKI_MEDIAN = "https://en.wikipedia.org/wiki/Median";
const WIKI_INVENTORY = "https://en.wikipedia.org/wiki/Inventory";
/** Date of our read of Apple's buy pages: versions, prices and countries of sale all rest on it. */
const APPLE_READ = "December 6, 2026";
/** How many of the newest restock rows one page asks for. */
const FEED_LIMIT = 12;
/** restockTimes.selloutFrom hands back nothing under this many timed restocks; the copy quotes the same bar. */
const SELLOUT_MIN = 10;
/** Stores with a listing are named one by one up to this many; past it the page counts them per region. */
const NAMED_STORES_MAX = 40;
/** The ItemList of stores with a listing is emitted up to this many entries. */
const ITEM_LIST_MAX = 100;
const n = (x: number) => x.toLocaleString("en-US");
/** Whole percents; a share that would round to zero without being zero prints as "<1%". */
const pct = (x: number) => (x > 0 && x < 0.005 ? "<1%" : `${Math.round(x * 100)}%`);
const LONG = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
const longDate = (ymd: string) => LONG.format(new Date(`${ymd}T12:00:00Z`));
const SHORT = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const shortDate = (ymd: string) => SHORT.format(new Date(`${ymd}T12:00:00Z`));
const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
/** "six" for a small count inside a sentence, digits beyond ten. */
const numWord = (x: number) => NUMBER_WORDS[x] ?? n(x);
const cap = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
const productOf = (key: GearKey) => GEAR.find((g) => g.key === key)!;
/** How one version is called in a row: style plus finish for the HomeView, the storage size for the single-finish Apple TV 4K. */
const versionOf = (key: GearKey, i: Pick<CatalogItem, "storage" | "color">) => (key === "homeview" ? `${i.storage} ${i.color}` : i.storage);
/** The catalogue grouped by style, in catalogue order: [{ style: "Tabletop", finishes: [...] }, ...]. */
function stylesOf(items: CatalogItem[]): { style: string; finishes: string[] }[] {
  const out: { style: string; finishes: string[] }[] = [];
  for (const i of items) {
    const row = out.find((o) => o.style === i.storage);
    if (row) row.finishes.push(i.color); else out.push({ style: i.storage, finishes: [i.color] });
  }
  return out;
}
/** The live product page of a country, resolved through that country's tree (never a typed path). */
function boardHref(key: GearKey, cc: CountryCode): string {
  const tree = treeOf(cc);
  const product = tree.productBySlug(productOf(key).slug);
  return product ? productPath(product, tree.root) : prefixOf(cc) || "/";
}

/** Where a question page lives: top level for the US, behind the country prefix elsewhere. */
export function gearQuestionPath(q: Pick<GearQuestion, "slug">, cc: CountryCode = "us"): string {
  return `${prefixOf(cc)}/${q.slug}`;
}

/** Is there such a page in this country? The US has all of them; abroad only restock hours, and only where Apple sells the product. */
export function gearQuestionExists(q: GearQuestion, cc: CountryCode): boolean {
  if (cc === "us") return true;
  return GEAR_COUNTRY_QUESTION_SLUGS.includes(q.slug) && catalogFor(q.key, cc).length > 0;
}

function words(q: GearQuestion, c: Country) {
  const us = c.cc === "us";
  const name = productOf(q.key).name;
  const total = storesOf(c.cc).length;
  /** The country's stores as a noun phrase: a count for the US and for other countries, singular where there is one store. */
  const stores = total === 1 ? `the Apple Store ${c.inName}` : us ? `the ${total} US Apple Stores` : `the ${total} Apple Stores ${c.inName}`;
  // Country editions exist for the restock-hours question alone, so their title and H1 are spelled out here.
  const title = us ? q.title : `${name} Restock Hours at ${total === 1 ? "the Apple Store" : "Apple Stores"} ${c.inName}`;
  const h1 = us ? q.h1 : total === 1 ? `What time does the Apple Store ${c.inName} restock the ${name}?` : `What time do Apple Stores ${c.inName} restock the ${name}?`;
  return { us, name, total, stores, title, h1, versions: catalogFor(q.key, c.cc).length };
}

const DESCRIPTIONS: Record<GearQuestionKind, (w: { name: string; stores: string; versions: number }) => string> = {
  "restock-times": (w) => `When ${w.stores} put the ${w.name} back up for pickup: confirmed restocks by store-clock hour, by day and by store. Read every ${SPEED.checkSec} seconds.`,
  "back-in-stock": (w) => `Live: how many of ${w.stores} show the ${w.name} available for pickup this minute, plus the newest confirmed restocks. Read every ${SPEED.checkSec} seconds.`,
  "stock-checker": (w) => `${w.name} availability: which of ${w.stores} list it for pickup now, counted by state, plus every other country selling it. ${SPEED.checkSec}-second reads.`,
  "stock-alerts": (w) => `${w.name} restocks, pushed to your phone: the Apple Stores you name are read every ${SPEED.fastSec} seconds, and a push leaves about ${SPEED.alertSec} seconds after a confirmed restock.`,
  "near-me": (w) => `Closest Apple Stores with the ${w.name}: ${w.stores} sorted by distance from you or a ZIP, each with its pickup listing now. ${SPEED.checkSec}-second reads.`,
  "where-to-buy": (w) => `Buying the ${w.name} today: which of ${w.stores} list it for pickup this minute, and Apple's price in every country where it is on sale.`,
  "sell-out-times": (w) => `Seconds an ${w.name} restock stays listed for pickup at ${w.stores}, timed between reads ${SPEED.checkSec} seconds apart. The sample size is printed with it.`,
  "restocks-most": (w) => `The ${numWord(w.versions)} ${w.name} versions, ranked: confirmed restocks of each and how many of ${w.stores} list it for pickup now. Read every ${SPEED.checkSec} seconds.`,
};

/** hreflang ties together the country editions of the restock-hours page; every other question is a US-only page with none. */
function languages(q: GearQuestion): Record<string, string> | undefined {
  if (!GEAR_COUNTRY_QUESTION_SLUGS.includes(q.slug)) return undefined;
  const codes = gearCountries(q.key);
  return { ...Object.fromEntries(codes.map((cc) => [COUNTRIES[cc].hreflang, gearQuestionPath(q, cc)])), "x-default": gearQuestionPath(q, "us") };
}

export function gearQuestionMetadata(key: GearKey, kind: GearQuestionKind, country: Country = US): Metadata {
  const q = gearQuestionOf(key, kind);
  if (!q || !gearQuestionExists(q, country.cc)) return {};
  const w = words(q, country);
  const description = DESCRIPTIONS[kind](w);
  const path = gearQuestionPath(q, country.cc);
  return {
    title: { absolute: `${w.title} · RestockWire` },
    description,
    alternates: { canonical: path, languages: languages(q) },
    openGraph: { url: path, type: "article", siteName: "RestockWire", description, title: w.title },
  };
}

// ---------------------------------------------------------------- building blocks, styled as the Duo answer pages are

const th = "border-b border-line-2 py-2 pe-3 text-start font-semibold text-ink";
const td = "py-2 pe-3 align-top tabular-nums";
const tdText = "py-2 pe-3 align-top";
const rowTh = "py-2 pe-3 text-start font-medium text-ink";
const DASH = "–";

function Table({ caption, head, children, min = "24rem" }: { caption: string; head: string[]; children: ReactNode; min?: string }) {
  return (
    <div className="my-5 overflow-x-auto">
      <table className="w-full border-collapse text-sm" style={{ minWidth: min }}>
        <caption className="mb-2 text-start text-xs text-ink-3">{caption}</caption>
        <thead><tr>{head.map((h) => <th key={h} scope="col" className={th}>{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Keyword lines inside the prose pane, with the pane's list indent switched off. */
function Keys({ items }: { items: Point[] }) {
  return <Points items={items} className="my-3 ml-0!" />;
}

interface Chip { href: string; label: string }

function ChipLinks({ items }: { items: Chip[] }) {
  if (items.length === 0) return null;
  return <div className="my-3 flex flex-wrap gap-1.5">{items.map((l) => <Link key={l.href} href={l.href} className="chip chip-sm no-underline!">{l.label}</Link>)}</div>;
}

function Steps({ steps }: { steps: { title: ReactNode; hint: ReactNode }[] }) {
  return <StepStrip className="lg:grid-cols-3! my-4" steps={steps} />;
}

/**
 * The photos these pages borrow from content/images.json, each with the alt text and caption written for this
 * template: the captions stored with the files are about phones, so the shared Figure component is not used here.
 */
const PHOTOS: Record<string, { alt: string; caption: string }> = {
  "closed-sign-return-time": { alt: "A Closed sign with a will-return clock hanging on a shop door", caption: "No store posts a restock hour on its door. The log is the only timetable there is." },
  "apple-store-entrance-busy": { alt: "A glass-walled store lit from inside at dusk", caption: "Lights on at dusk. A restock goes on the log at whatever hour the listing returns." },
  "apple-store-pickup-counter": { alt: "The Apple logo on a white wall inside a bright mall atrium", caption: "A mall Apple Store. A pickup order is reserved online and collected inside." },
  "texting-city-street": { alt: "A woman in a pink jacket reading her phone beside a railing on a city street", caption: "The push names the store and the version. The reservation is then made on apple.com." },
  "apple-store-glass-canopy": { alt: "An Apple Store with glass walls under a curved wooden roof on the Chicago riverfront", caption: "Apple Michigan Avenue in Chicago, one of the stores read on every pass." },
  "apple-store-crowd-inside": { alt: "People in face masks gathered at the glass entrance of a store", caption: "A storefront says little about stock. The pickup listing is what gets read." },
  "guide-watch-wrist": { alt: "A smartwatch on a wrist with a notification on its screen, in black and white", caption: "The alert is a push: the product, the version, the store." },
  "guide-focus-desk": { alt: "A woman at a desk looking at her phone beside an open laptop", caption: "No reloading at the desk. The stores you named are read for you." },
  "phone-map": { alt: "A hand holding a phone with a street map on the screen", caption: "Distance comes first: a pickup order is collected in person." },
  "nyc-street": { alt: "A wide Midtown Manhattan avenue lined with high-rise buildings", caption: "In a dense city, more than one Apple Store can sit within a short trip." },
  "compare-pickup-bag": { alt: "A paper shopping bag passing from one person's hands to another's", caption: "Pickup ends like this: reserved on apple.com, handed over at the store." },
  "courier-delivery": { alt: "A courier in a red uniform handing a parcel to a customer at a doorway", caption: "Delivery from apple.com is the other channel. Its dates are not on the wire." },
  "ranking-queue": { alt: "People standing in line outside a shop on a covered street", caption: "Shelf time is counted in reads of a listing, not in the length of a line." },
  "apple-store-night": { alt: "The Apple logo glowing behind a dark glass storefront at night", caption: "After closing the listing is still read, and a restock is timed whenever it appears." },
  "reports-delivery-boxes": { alt: "Two cardboard boxes stacked on the ground in front of yellow loading docks", caption: "Deliveries are invisible to the wire. A version returning to the pickup listing is not." },
  "compare-two-stores": { alt: "Pedestrians and shop lights reflected in a glass storefront", caption: "Two versions of one product can behave like two different products." },
};

/** A self-hosted photo with this template's own words; same markup and sizes as components/content/Figure. */
function Shot({ id }: { id: string }) {
  const p = photo(id);
  const own = PHOTOS[id];
  if (!p || !own) return null;
  return (
    <figure className="my-6">
      {/* eslint-disable-next-line @next/next/no-img-element -- fixed-width WebP files served as they are; the optimizer adds nothing */}
      <img
        src={src(p, 800)}
        srcSet={srcSet(p)}
        sizes="(min-width: 768px) 720px, 100vw"
        width={p.width}
        height={p.height}
        alt={own.alt}
        loading="lazy"
        decoding="async"
        className="h-auto w-full rounded-[20px] border border-line bg-ink/5 object-cover"
        style={{ aspectRatio: `${p.width} / ${p.height}` }}
      />
      <figcaption className="mt-2 text-xs text-ink-3">
        {own.caption} · {t().content.photoCredit(<a href={p.creditUrl} target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-ink">{p.credit} / Pexels</a>)}
      </figcaption>
    </figure>
  );
}

// ---------------------------------------------------------------- one page's facts, already as sentences

interface Ctx {
  q: GearQuestion;
  c: Country;
  us: boolean;
  name: string;
  short: string;
  /** The catalogue's one-line note on the product ("4th generation"). */
  blurb: string;
  total: number;
  /** The country's stores as a noun phrase, with the count. */
  stores: string;
  items: CatalogItem[];
  /** More than one version on sale (the HomeView); false for a single model (the Apple TV 4K). */
  many: boolean;
  /** "version" or "model", whichever the product has. */
  unit: string;
  styles: { style: string; finishes: string[] }[];
  money: string;
  /** Every version carries the same price. */
  onePrice: boolean;
  snap: GearSnapshot;
  rt: RestockTimes;
  feed: RestockRow[];
  world: GearCountryNow[];
  asOf: string;
  since: string;
  count: number;
  /** Confirmed restocks from day one: the history's count, or the live feed's while the cached history trails it. */
  n: number;
  /** The live state in one sentence. */
  live: string;
  /** The restock log in one sentence. */
  history: string;
  /** The busiest window with its share, or the reason no hour is named. */
  pattern: string;
  hasPattern: boolean;
  /** The same window sentence with the sample spelled out. */
  windowLine: (of: string) => string;
  /** Median shelf time, or the reason none is quoted. */
  lasts: string;
  productHref: string;
  alert: string;
  buy: string;
  path: string;
  /** Another question page of this product in this country, with the registry's anchor text; null where there is none. */
  page: (kind: GearQuestionKind) => Chip | null;
}

function build(q: GearQuestion, c: Country, snap: GearSnapshot, rt: RestockTimes, feed: RestockRow[], world: GearCountryNow[], asOf: string): Ctx {
  const w = words(q, c);
  const g = productOf(q.key);
  const items = catalogFor(q.key, c.cc);
  const many = items.length > 1;
  const money = formatPrice(c, items[0]?.price ?? 0);
  const count = snap.now.length;
  const since = gearSince(c.cc);
  const live = snap.unknown
    ? `The live ${w.name} read did not come back for this request.`
    : w.total === 1
      ? `${appleName(storesOf(c.cc)[0])}, the one Apple Store ${c.inName}, ${count > 0 ? "shows" : "does not show"} the ${w.name} as available for pickup, as read at ${asOf}.`
      : count > 0
        ? `${count} of ${w.stores} ${count === 1 ? "shows" : "show"} the ${w.name} as available for pickup, as read at ${asOf}.`
        : `Not one of ${w.stores} shows the ${w.name} as available for pickup, as read at ${asOf}.`;
  // The history sits behind a five-minute cache while the feed is read live. Just after a restock the feed holds
  // rows the history lacks, and "none so far" printed over a table with a row in it would be false. The larger of
  // the two counts is a safe floor, and a feed that is full means the true count may be higher still.
  const lag = !rt.unknown && feed.length > rt.n;
  const restocks = rt.unknown ? 0 : Math.max(rt.n, feed.length);
  const nStores = lag ? new Set(feed.map((r) => r.store.storeNumber)).size : rt.stores;
  const fromLog = rt.latest ? { at: rt.latest.at, store: storeByNumber(rt.latest.storeNumber), item: items.find((i) => i.partNumber === rt.latest!.partNumber) } : null;
  const latest = feed[0] ? { at: new Date(feed[0].at).toISOString(), store: feed[0].store, item: feed[0].item } : fromLog;
  const floor = lag && feed.length >= FEED_LIMIT ? "at least " : "";
  const newest = latest?.store ? `; the newest is ${latest.item && many ? `the ${versionOf(q.key, latest.item)}` : "one"} at ${appleName(latest.store)}, ${localStamp(latest.at, latest.store)} on the store's clock` : "";
  const history = rt.unknown
    ? `The ${w.name} restock log did not come back for this request.`
    : restocks === 0
      ? `The log shows no confirmed ${w.name} restock ${c.inName} since reads began on ${longDate(since)}.`
      : `Since ${longDate(since)} the log holds ${floor}${plural(restocks, "confirmed restock")} of the ${w.name}, at ${plural(nStores, "Apple Store")} ${c.inName}${newest}.`;
  const hasPattern = !rt.unknown && rt.peakHour !== null;
  const win = busiestWindow(rt.byHour);
  const windowLine = (of: string) => `${cap(hourLabel(win.from))} to ${hourLabel(win.to % 24)}, store time, is the busiest ${win.to - win.from}-hour stretch: ${pct(win.share)} of ${of} landed inside it.`;
  const pattern = hasPattern
    ? windowLine("them")
    : `That is under the bar for a usual hour, set at ${PATTERN_MIN} restocks on ${PATTERN_MIN_DAYS} separate days; until the log clears it, RestockWire names none.`;
  const sell = rt.sellout;
  const lasts = sell
    ? `${n(sell.medianSec)} seconds is the median shelf time across ${n(sell.n)} timed ${w.name} restocks, and ${pct(sell.within20min)} of them were gone inside 20 minutes.`
    : `No median shelf time yet: under ${SELLOUT_MIN} ${w.name} restocks have been timed from listing to sell-out, and RestockWire quotes a figure only from ${SELLOUT_MIN}.`;
  return {
    q, c, us: w.us, name: w.name, short: g.short, blurb: g.blurb, total: w.total, stores: w.stores, items, many, unit: many ? "version" : "model", styles: stylesOf(items), money,
    onePrice: items.every((i) => i.price === items[0]?.price), snap, rt, feed, world, asOf, since, count, n: restocks, live, history, pattern, hasPattern, windowLine, lasts,
    productHref: boardHref(q.key, c.cc),
    alert: alertHref({ model: q.key, country: c.cc }),
    buy: appleFamilyUrl(q.key, c.cc),
    path: gearQuestionPath(q, c.cc),
    page: (kind) => { const o = gearQuestionOf(q.key, kind); return o && o.slug !== q.slug && gearQuestionExists(o, c.cc) ? { href: gearQuestionPath(o, c.cc), label: o.label } : null; },
  };
}

/** The price sentence. It appears in the body and in a FAQ answer in the same words, so an answer engine quotes one version of it. */
const PRICE_SENTENCE = `From $${PLANS.plus.priceUsd} a month, the Apple Stores you name are read every ${SPEED.fastSec} seconds and a push goes out about ${SPEED.alertSec} seconds after a restock there is confirmed.`;
const RHYTHM = `Two clocks run: each Apple Store is read every ${SPEED.checkSec} seconds, and a store named in a paid alert every ${SPEED.fastSec} seconds.`;
const CONFIRM = "A change goes on the log only once a second read confirms it, and the first time a store is seen with a version is a sighting, not a restock.";

// ---------------------------------------------------------------- sections

interface Section { id: string; nav: string; h2: string; body: ReactNode }

/** What is on sale, at what price, and how many stores list each version: once on every page. */
function versionsSection(x: Ctx): Section {
  const tree = treeOf(x.c.cc);
  // The style pages (tabletop, wall-mounted) come from the country's own tree; a tree without them yields no chip.
  const styleChips = x.many ? x.styles.flatMap((s) => { const p = tree.productFor(x.q.key, s.style); return p.kind === "storage" ? [{ href: productPath(p, tree.root), label: `${s.style} only` }] : []; }) : [];
  const lineup = x.styles.map((s) => `${s.style.toLowerCase()} in ${listWords(s.finishes)}`).join("; ");
  return {
    id: "versions", nav: x.many ? "Styles and finishes" : "The model on the wire",
    h2: x.many ? `What ${x.name} styles and finishes are on sale, and how many stores list each?` : `Which ${x.name} does RestockWire follow, and at what price?`,
    body: (
      <>
        <p><b>{x.many
          ? `${cap(numWord(x.items.length))} versions${x.onePrice ? ` at ${x.money} each` : ""} ${x.c.inName}: ${lineup}.`
          : `One model is on the wire: the ${x.name} (${x.blurb.toLowerCase()}, ${x.items[0]?.storage ?? ""}), ${x.money} ${x.c.inName}. Older generations are not read.`}</b> The source for versions and prices is <a href={x.buy} target="_blank" rel="noopener">Apple&apos;s buy page</a>, as read on {APPLE_READ}.</p>
        <Table caption={`Stores ${x.c.inName} with each ${x.name} ${x.unit} available for pickup, read ${x.asOf}`} head={[x.many ? "Style and finish" : "Model", "Price at Apple", `Listed now, of ${plural(x.total, "store")}`, "Most recent listing"]}>
          {x.snap.byConfig.map((v) => (
            <tr key={v.item.partNumber} className="border-b border-line">
              <th scope="row" className={rowTh}>{versionOf(x.q.key, v.item)}</th>
              <td className={td}>{formatPrice(x.c, v.item.price)}</td>
              <td className={`${td} ${!x.snap.unknown && v.stores > 0 ? "font-semibold text-ok" : ""}`}>{x.snap.unknown ? DASH : v.stores}</td>
              <td className={td}>{x.snap.unknown ? DASH : v.stores > 0 ? "listed at this minute" : v.lastAvailableAt && v.lastStore ? `${appleName(v.lastStore)} · ${localStamp(v.lastAvailableAt, v.lastStore)}` : `none since ${shortDate(x.since)}`}</td>
            </tr>
          ))}
        </Table>
        <ChipLinks items={[{ href: x.productHref, label: `Live ${x.name} board, all stores` }, ...styleChips]} />
      </>
    ),
  };
}

/** The stores with a listing at this minute: named one by one while they are few, counted per region when they are many. */
function nowSection(x: Ctx, h2: string): Section {
  const byRegion = new Map<string, typeof x.snap.now>();
  for (const s of x.snap.now) byRegion.set(s.store.state, [...(byRegion.get(s.store.state) ?? []), s]);
  const regions = [...byRegion.keys()].sort();
  const few = x.count > 0 && x.count <= NAMED_STORES_MAX;
  const tree = treeOf(x.c.cc);
  const product = tree.productBySlug(productOf(x.q.key).slug);
  const regionHref = (name: string) => { const place = tree.regionPlace(name); return product && place ? productPath(product, tree.canonicalPlace(place)) : x.productHref; };
  const noun = x.us ? "state" : x.c.regionNoun ?? "region";
  return {
    id: "now", nav: "On the shelf now", h2,
    body: (
      <>
        <p><b>{x.live}</b>{!x.snap.unknown && x.count > 0 && <> {few ? `Each of them is named below${x.many ? ", with the versions it lists" : ""}.` : `The table counts them by ${noun}; a ${noun}'s name opens its stores.`}</>}</p>
        {few && regions.map((r) => (
          <div key={r}>
            <h3><Link href={regionHref(r)}>{r}</Link></h3>
            <ul>
              {byRegion.get(r)!.map((s) => (
                <li key={s.store.storeNumber}><Link href={storePath(s.store)}>{appleName(s.store)}</Link>, {cityLine(s.store)}{x.many ? <>: {s.items.map((i) => versionOf(x.q.key, i)).join(", ")}</> : null}</li>
              ))}
            </ul>
          </div>
        ))}
        {!x.snap.unknown && !few && x.total > 1 && (
          <Table caption={`Stores with the ${x.name} available for pickup, ${noun} by ${noun}, read ${x.asOf}`} head={[cap(noun), "Listing it now", "Apple Stores there"]} min="20rem">
            {x.snap.byRegion.map((r) => (
              <tr key={r.name} className={`border-b border-line ${r.now > 0 ? "bg-ok/[0.06]" : ""}`}>
                <th scope="row" className={rowTh}><Link href={regionHref(r.name)}>{r.name}</Link></th>
                <td className={`${td} ${r.now > 0 ? "font-semibold text-ok" : ""}`}>{r.now}</td>
                <td className={td}>{r.total}</td>
              </tr>
            ))}
          </Table>
        )}
        {!x.snap.unknown && x.count === 0 && (
          <Keys items={[
            { text: <>apple.com words this state as <b className="text-ink">&quot;Currently unavailable&quot;</b>, one store at a time; a full sell-out is that line at every store</> },
            { text: <>{x.history}</> },
            { text: <>An alert on two or three stores within reach does the reloading for you</>, step: true },
          ]} />
        )}
      </>
    ),
  };
}

/** The newest confirmed restocks, a row apiece. */
function latestSection(x: Ctx): Section {
  const rows = x.feed.slice(0, 10);
  const chips = [x.page("restock-times"), x.page("sell-out-times")].filter((l): l is Chip => l !== null);
  return {
    id: "latest", nav: "Newest restocks", h2: `Which Apple Store put the ${x.name} back most recently?`,
    body: (
      <>
        <p><b>{x.history}</b> {CONFIRM}</p>
        {rows.length > 0 && (
          <Table caption={`Newest confirmed ${x.name} restocks ${x.c.inName}, most recent on top; each time is the store's own`} head={["Store time", "Apple Store", ...(x.many ? ["Version"] : []), "On the shelf now?"]}>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line">
                <td className={td}>{localStamp(new Date(r.at).toISOString(), r.store)}</td>
                <th scope="row" className={rowTh}><Link href={storePath(r.store)}>{appleName(r.store)}</Link>, {cityLine(r.store)}</th>
                {x.many && <td className={td}>{versionOf(x.q.key, r.item)}</td>}
                <td className={`${td} ${r.nowAvailable ? "font-semibold text-ok" : ""}`}>{r.nowAvailable == null ? DASH : r.nowAvailable ? "listed" : "gone"}</td>
              </tr>
            ))}
          </Table>
        )}
        <ChipLinks items={chips} />
      </>
    ),
  };
}

/** Hour of day, date and store: the core of the restock-hours page, stated only as far as the log reaches. */
function timesSections(x: Ctx): Section[] {
  const rt = x.rt;
  const blocks = [[0, 6], [6, 9], [9, 12], [12, 15], [15, 18], [18, 24]] as const;
  const total = rt.byHour.reduce((a, b) => a + b, 0);
  const days = rt.daily.slice(-14);
  const top: { store: Store; restocks: number; days: number; lastAt: string }[] = [];
  for (const row of rt.topStores.slice(0, 10)) { const store = storeByNumber(row.storeNumber); if (store) top.push({ store, restocks: row.restocks, days: row.days, lastAt: row.lastAt }); }
  return [
    {
      id: "hour", nav: "Hour of day", h2: `Which hours of the day carry the most ${x.name} restocks?`,
      body: (
        <>
          <p><b>{rt.unknown ? x.history : x.n === 0 ? `No hour can be named yet. ${x.history}` : x.hasPattern ? x.windowLine(`the ${n(rt.n)} confirmed restocks since ${longDate(x.since)}`) : `${x.history} ${x.pattern}`}</b></p>
          {total > 0 && (
            <Table caption={`${n(total)} confirmed ${x.name} ${total === 1 ? "restock" : "restocks"} ${x.c.inName} since ${longDate(x.since)}, split by the hour on each store's clock`} head={["Store time", "Confirmed restocks", "Share of all"]} min="18rem">
              {blocks.map(([a, b]) => { const k = rt.byHour.slice(a, b).reduce((p, v) => p + v, 0); return (
                <tr key={a} className="border-b border-line">
                  <th scope="row" className={rowTh}>{hourLabel(a)}–{hourLabel(b % 24)}</th>
                  <td className={td}>{n(k)}</td>
                  <td className={td}>{pct(k / total)}</td>
                </tr>
              ); })}
            </Table>
          )}
          <Keys items={[
            { text: <>Each hour here is read off <b className="text-ink">the clock of the store itself</b>; no restock is converted to one shared time zone</> },
            { text: <>One restock = one store showing a version as unavailable, then <b className="text-ink">available again</b>, with a second read agreeing</> },
            { text: <>The bar for a usual hour is <b className="text-ink">{PATTERN_MIN} restocks on {PATTERN_MIN_DAYS} days</b>; for a usual weekday, a log that spans {WEEKDAY_MIN_SPAN} days</>, no: !x.hasPattern },
          ]} />
        </>
      ),
    },
    {
      id: "day", nav: "Daily count", h2: `On how many days has the ${x.name} been restocked?`,
      body: (
        <>
          <p><b>{rt.unknown ? x.history : x.n === 0 ? `On none so far: the log shows no confirmed restock since ${longDate(x.since)}.` : rt.n === 0 ? x.history : `${cap(plural(rt.days, "day"))} out of ${plural(rt.daily.length, "logged day")} since ${longDate(x.since)} brought at least one confirmed ${x.name} restock ${x.c.inName}.`}</b> Each day on the log has a row, empty days included{rt.n < x.n ? "; the daily table is rebuilt every five minutes and can trail the newest restocks" : ""}.</p>
          {days.length > 0 && !rt.unknown && (
            <Table caption={`Confirmed ${x.name} restocks ${x.c.inName} per day, newest first; dates follow each store's calendar (${plural(days.length, "day")} shown)`} head={["Date", "Confirmed restocks", "Stores restocking"]} min="18rem">
              {[...days].reverse().map((d) => (
                <tr key={d.date} className="border-b border-line">
                  <th scope="row" className={rowTh}>{shortDate(d.date)}</th>
                  <td className={td}>{n(d.restocks)}</td>
                  <td className={td}>{n(d.stores)}</td>
                </tr>
              ))}
            </Table>
          )}
        </>
      ),
    },
    {
      id: "stores", nav: "Store ranking", h2: `Where does the ${x.name} come back most often?`,
      body: (
        <>
          <p><b>{top.length === 0
            ? x.n > 0 ? `${x.history} The store ranking is rebuilt every five minutes and picks these up on its next pass.` : `No ranking yet: not one store has a confirmed ${x.name} restock on the log, and the table appears with the first.`
            : `${appleName(top[0].store)} in ${cityLine(top[0].store)} leads with ${plural(top[0].restocks, "confirmed restock")} over ${plural(top[0].days, "day")} since ${longDate(x.since)}.`}</b> A high count is no timetable; it can simply mean the store sells out often.</p>
          {top.length > 0 && (
            <Table caption={`Apple Stores ${x.c.inName} ranked by confirmed ${x.name} restocks since ${longDate(x.since)}`} head={["Apple Store", "Confirmed restocks", "Days with one", "Newest, store time"]}>
              {top.map((row) => (
                <tr key={row.store.storeNumber} className="border-b border-line">
                  <th scope="row" className={rowTh}><Link href={storePath(row.store)}>{appleName(row.store)}</Link>, {cityLine(row.store)}</th>
                  <td className={td}>{n(row.restocks)}</td>
                  <td className={td}>{row.days}</td>
                  <td className={td}>{localStamp(row.lastAt, row.store)}</td>
                </tr>
              ))}
            </Table>
          )}
        </>
      ),
    },
  ];
}

/** Version against version: which returns most often, and which sits at the most stores. */
function rankSection(x: Ctx, h2: string): Section {
  const restocks = new Map(x.rt.byPart.map((p) => [p.partNumber, p]));
  const rows = x.snap.byConfig.map((v) => ({ ...v, restocks: restocks.get(v.item.partNumber)?.restocks ?? 0 }));
  const most = [...rows].sort((a, b) => b.restocks - a.restocks)[0];
  const widest = [...rows].sort((a, b) => b.stores - a.stores)[0];
  const shelf = `Most widely listed at this minute: the ${versionOf(x.q.key, widest.item)}, at ${widest.stores} of ${plural(x.total, "store")}.`;
  const answer = x.snap.unknown || x.rt.unknown
    ? "The version figures did not come back for this request."
    : x.rt.n === 0
      ? `${x.n === 0 ? `No version has a confirmed restock on the log since ${longDate(x.since)}` : "The per-version counts are rebuilt every five minutes and have not caught the newest restocks"}. ${shelf}`
      : `Most restocked since ${longDate(x.since)}: the ${versionOf(x.q.key, most.item)}, ${n(most.restocks)} confirmed. ${shelf}`;
  return {
    id: "rank", nav: "Versions ranked", h2,
    body: (
      <>
        <p><b>{answer}</b> Read the two columns differently: a long restock count marks a version that keeps selling out and returning, a long store count marks one that is plainly on the shelf.</p>
        <Table caption={`${x.name} versions ${x.c.inName} by confirmed restocks since ${longDate(x.since)}, with the stores listing each (read ${x.asOf})`} head={["Style and finish", "Restocks confirmed", `Listed now, of ${plural(x.total, "store")}`]}>
          {[...rows].sort((a, b) => b.restocks - a.restocks || b.stores - a.stores).map((v) => (
            <tr key={v.item.partNumber} className="border-b border-line">
              <th scope="row" className={rowTh}>{versionOf(x.q.key, v.item)}</th>
              <td className={td}>{x.rt.unknown ? DASH : n(v.restocks)}</td>
              <td className={`${td} ${!x.snap.unknown && v.stores > 0 ? "font-semibold text-ok" : ""}`}>{x.snap.unknown ? DASH : v.stores}</td>
            </tr>
          ))}
        </Table>
      </>
    ),
  };
}

/** Seconds from a restock to its sell-out. */
function selloutSection(x: Ctx): Section {
  const sell = x.rt.sellout;
  return {
    id: "sellout", nav: "Shelf time", h2: `How quickly is a restocked ${x.name} gone?`,
    body: (
      <>
        <p><b>{x.lasts}</b> Shelf time runs from the first read that shows a version listed to the first read that shows it gone, which makes each figure exact to within one read interval.</p>
        {sell ? (
          <StatGrid cols={3} className="my-4">
            <Stat value={n(sell.medianSec)} unit="s" label={<><a href={WIKI_MEDIAN} target="_blank" rel="noopener">median</a> shelf time · {n(sell.n)} restocks on the stopwatch</>} tone="warn" />
            <Stat value={pct(sell.within2min)} label="sold out inside 2 minutes" />
            <Stat value={n(sell.fastestSec)} unit="s" label="quickest sell-out on the log" />
          </StatGrid>
        ) : (
          <Keys items={[
            { text: <>On the stopwatch so far: <b className="text-ink">under {SELLOUT_MIN}</b> restocks, listing to sell-out, since {longDate(x.since)}</>, no: true },
            { text: <><b className="text-ink">{x.snap.unknown ? DASH : x.count} of {plural(x.total, "store")}</b> {x.total === 1 ? "lists" : "list"} it at this minute; a version that never leaves the shelf gives the stopwatch nothing to stop</> },
            { text: <>The median posts here on its own with timed restock number {SELLOUT_MIN}</>, step: true },
          ]} />
        )}
        <Measured title="How the stopwatch works">
          Reads are {SPEED.checkSec} seconds apart, {SPEED.fastSec} at a store named in a paid alert. A listing that opens and closes between two reads is never seen, and each timed figure is a ceiling on the true one. A restock still on the shelf has no end time and stays out of the sample.
        </Measured>
      </>
    ),
  };
}

/** The read schedule, and what makes it onto the log. */
function checksSection(x: Ctx): Section {
  return {
    id: "checks", nav: "Read schedule", h2: `How fresh is the ${x.name} read at each store?`,
    body: (
      <>
        <p><b>{RHYTHM}</b> {CONFIRM}</p>
        <StatGrid cols={3} className="my-4">
          <Stat value={SPEED.checkSec} unit="s" label={x.total === 1 ? `from one read of the Apple Store ${x.c.inName} to the next` : `from one read of any Apple Store ${x.c.inName} to the next`} />
          <Stat value={SPEED.fastSec} unit="s" label="from one read to the next at a store a paid alert names" tone="accent" />
          <Stat value={`~${SPEED.alertSec}`} unit="s" label="confirmed restock to push sent" />
        </StatGrid>
        <Keys items={[
          { text: <>What is read: the in-store pickup availability apple.com returns to any shopper, and nothing else</> },
          { text: <>A failed or empty read is logged as unknown, <b className="text-ink">never</b> as a sell-out</> },
          { text: <>The method, read by read: <Link href="/how-restock-alerts-work">how the wire works</Link></>, step: true },
        ]} />
      </>
    ),
  };
}

/** The same lookup done by hand on apple.com. */
function appleSection(x: Ctx): Section {
  return {
    id: "apple", nav: "By hand", h2: `What does apple.com say about ${x.name} pickup, and how do you read it?`,
    body: (
      <>
        <p><b>On Apple&apos;s <a href={x.buy} target="_blank" rel="noopener">{x.name} buy page</a>, pick {x.many ? "a style and finish" : "the model"}, choose pickup and type your {x.us ? "ZIP" : "postcode or city"}. apple.com then marks each nearby store available today or currently unavailable, for that single {x.unit} at that single moment</b> (<a href={APPLE_PICKUP} target="_blank" rel="noopener">Apple: Delivery and Pickup</a>).</p>
        <Steps steps={[
          x.many
            ? { title: "Pick one style and finish", hint: "apple.com answers a single version per lookup; switch the finish and the answer changes." }
            : { title: "Go to the buy page", hint: "One model is on sale, so each store gives one answer." },
          { title: "Ask for pickup near you", hint: "The reply covers the stores around the place you typed, never the whole country." },
          { title: "Read the wording per store", hint: "Available today is reservable on the spot. Currently unavailable describes this moment only and predicts nothing." },
        ]} />
        <p>RestockWire makes that same lookup for {x.stores} every {SPEED.checkSec} seconds and keeps the one thing apple.com drops: the last time each store had it.</p>
      </>
    ),
  };
}

/** Alerts: what one covers, what a plan costs, how to start one. */
function alertSection(x: Ctx, long: boolean): Section {
  return {
    id: "alerts", nav: "Get the push", h2: long ? `What does one ${x.name} alert watch, and what does it cost?` : `How do you hear about an ${x.name} restock without reloading?`,
    body: (
      <>
        <p><b>{long ? `One alert = one Apple Store × one ${x.name} ${x.unit}. Once it runs, that store moves to reads every ${SPEED.fastSec} seconds, and a confirmed restock there sends a push about ${SPEED.alertSec} seconds later.` : `Set an alert. ${PRICE_SENTENCE}`}</b>{long ? <> {PLANS.plus.name} is ${PLANS.plus.priceUsd} a month for {PLANS.plus.limit} alerts; reading the live board costs nothing.</> : null}</p>
        <Steps steps={[
          x.many
            ? { title: "Choose the versions", hint: "A style-and-finish pair is one alert; the push names only what you picked." }
            : { title: "Start the alert setup", hint: `It opens with the ${x.name} already chosen; there is one model.` },
          { title: "Name the stores within reach", hint: "Pickup means going there. Two or three stores you can get to today beat one across the state." },
          { title: "Allow notifications", hint: "iPhone: put RestockWire on the Home Screen first. With no device set up, the alert comes by email." },
        ]} />
        {long && (
          <>
            <Table caption="Plans by the number of alerts they run" head={["Plan", "Per month", `Alerts running (one store × one ${x.unit} each)`]} min="18rem">
              {PAID_PLANS.map((k) => (
                <tr key={k} className="border-b border-line">
                  <th scope="row" className={rowTh}>{PLANS[k].name}</th>
                  <td className={td}>${PLANS[k].priceUsd}</td>
                  <td className={td}>{PLANS[k].limit}</td>
                </tr>
              ))}
            </Table>
            <Keys items={[
              { text: <>One push per restock: it fires when a store with none on the shelf <b className="text-ink">lists the {x.unit} again</b></> },
              { text: <>After that, {REMIND_NOTE}</> },
              { text: <>{x.name} alerts and iPhone alerts draw on the same plan allowance</> },
              { text: <>Reserving stays with you: RestockWire sends the push, the pickup order is placed on apple.com</>, no: true },
            ]} />
          </>
        )}
        <p><Link href={x.alert} className="btn btn-primary no-underline!">Start an {x.name} alert</Link></p>
      </>
    ),
  };
}

/** Each country where Apple sells the product. */
function countriesSection(x: Ctx): Section | null {
  if (x.world.length === 0) return null;
  const all = x.world.length === ALL_CODES.length;
  return {
    id: "countries", nav: "Country by country", h2: `Which countries have the ${x.name} at Apple Stores?`,
    body: (
      <>
        <p><b>{all
          ? `All ${x.world.length} countries on the wire: Apple sells the ${x.name} in each, and every Apple Store in them is read.`
          : `${cap(numWord(x.world.length))} of the ${ALL_CODES.length} countries on the wire: ${listWords(x.world.map((r) => theName(r.country)), 8)}. Apple sells the ${x.name} in none of the others, and every Apple Store in those ${numWord(x.world.length)} is read.`}</b> Each price is Apple&apos;s own for that country, as read on {APPLE_READ}.</p>
        <Table caption={`${x.name} country by country: stores with it available for pickup (read ${x.asOf}) and Apple's local price`} head={["Country", "Listing it now", "Apple Stores", "Price at Apple", "Tax note"]} min="30rem">
          {x.world.map((r) => (
            <tr key={r.country.cc} className={`border-b border-line ${r.now ? "bg-ok/[0.06]" : ""}`}>
              <th scope="row" className={rowTh}><Link href={boardHref(x.q.key, r.country.cc)}>{r.country.name}</Link></th>
              <td className={`${td} ${r.now ? "font-semibold text-ok" : ""}`}>{r.now == null ? DASH : r.now}</td>
              <td className={td}>{r.total}</td>
              <td className={td}>{formatPrice(r.country, r.price)}</td>
              <td className={`${tdText} text-ink-3`}>{r.country.taxNote}</td>
            </tr>
          ))}
        </Table>
      </>
    ),
  };
}

/** The channels the product is sold through, and the one the wire reads. */
function channelsSection(x: Ctx): Section {
  return {
    id: "channels", nav: "Three channels", h2: `Through which channels is the ${x.name} sold, and which does the wire read?`,
    body: (
      <>
        <p><b>Apple sells the {x.name} over the counter at its stores and ships it from apple.com. RestockWire reads the first, in-store pickup at every Apple Store; delivery dates and other sellers are outside the wire.</b></p>
        <Table caption={`Where the ${x.name} can be bought, and what RestockWire sees of each channel`} head={["Channel", "How it works", "On the wire"]} min="26rem">
          <tr className="border-b border-line">
            <th scope="row" className={rowTh}>Pickup at an Apple Store</th>
            <td className={tdText}>Reserve on apple.com, collect at the store (<a href={APPLE_PICKUP} target="_blank" rel="noopener">Apple: Delivery and Pickup</a>)</td>
            <td className={tdText}>Yes, all stores, read every {SPEED.checkSec} seconds</td>
          </tr>
          <tr className="border-b border-line">
            <th scope="row" className={rowTh}>Delivery from apple.com</th>
            <td className={tdText}>Sent to your address; <a href={x.buy} target="_blank" rel="noopener">the buy page</a> quotes the date</td>
            <td className={tdText}>Not read</td>
          </tr>
          <tr className="border-b border-line">
            <th scope="row" className={rowTh}>Third-party sellers</th>
            <td className={tdText}>Stock and prices set by each seller</td>
            <td className={tdText}>Not read</td>
          </tr>
        </Table>
        <Keys items={[
          { text: <>Of the three, only pickup flips from &quot;unavailable&quot; to &quot;today&quot; inside minutes; that makes it the channel worth an alert</> },
          { text: <>One country, one Apple price: <b className="text-ink">{x.money}</b> {x.c.inName} at every store</> },
        ]} />
      </>
    ),
  };
}

/** What the US finder needs: which stores list what, the alert link pattern, the product's two names. */
function finderData(x: Ctx): NearMeData {
  return {
    stock: Object.fromEntries(x.snap.now.map((s) => [s.store.storeNumber, s.items.map((i) => versionOf(x.q.key, i))])),
    total: x.items.length,
    alertPattern: alertHref({ model: x.q.key, store: "STORE_NUMBER" }),
    asOf: x.asOf,
    name: x.name,
    short: x.short,
  };
}

function nearSection(x: Ctx): Section {
  return {
    id: "find", nav: "Use the finder", h2: "How does the finder rank the stores around you?",
    body: (
      <>
        <p><b>The finder above sorts all {x.total} US Apple Stores by distance from your location or ZIP, inside your browser, and flags which of the closest ones list the {x.name} at this minute.</b></p>
        <Steps steps={[
          { title: "Tap Locate me, or enter a ZIP", hint: "The sorting runs on your device; your position is sent nowhere." },
          { title: "Check each store's badge", hint: `A green badge means the store lists the ${x.short} now; a grey one, nothing on its shelf at this minute.` },
          { title: "Set an alert on two or three", hint: `Each store you name moves to reads every ${SPEED.fastSec} seconds.` },
        ]} />
        <Keys items={[
          { text: <><b className="text-ink">Distance</b> sets what stock is worth to you, since a pickup order is collected in person</> },
          { text: <>Watch the close store that is empty today before the stocked one a long drive away</>, step: true },
        ]} />
      </>
    ),
  };
}

// ---------------------------------------------------------------- question by question: lead, section order, FAQ, photos

interface Plan { lead: ReactNode; sections: Section[]; faq: Faq[]; figures: [string, string]; dataset?: { name: string; description: string; variables: string[] }; howTo?: boolean }

function plan(x: Ctx): Plan {
  const { q, name } = x;
  const alertsPage = x.page("stock-alerts");
  const faqAlert: Faq = { q: `Will RestockWire tell me when the ${name} comes back?`, a: `${PRICE_SENTENCE} Each alert covers one store and one ${x.unit}${alertsPage ? `; [${alertsPage.label}](${alertsPage.href}) has the rest` : ""}.` };
  const faqReserve: Faq = { q: `Does RestockWire hold or reserve the ${name}?`, a: `No: the push tells you a store lists it, and you place the pickup order yourself on apple.com, where Apple holds it at that store ([Apple: Delivery and Pickup](${APPLE_PICKUP})). RestockWire is independent of Apple.` };
  const faqHow: Faq = { q: "How old can a number on this page be?", a: `The page was read at ${x.asOf}. ${RHYTHM}` };
  const faqSince: Faq = { q: `When did RestockWire start logging the ${name}?`, a: `On ${longDate(x.since)} ${x.c.inName}: US stores went on the wire on ${longDate(GEAR_SINCE_US)}, every other country on ${longDate(GEAR_SINCE_INTL)}. Any figure here that leans on history states its sample, and no usual hour is named under ${PATTERN_MIN} restocks on ${PATTERN_MIN_DAYS} separate days.` };
  const codes = gearCountries(q.key);
  const boardLink = (cc: CountryCode) => `[${theName(COUNTRIES[cc])}](${boardHref(q.key, cc)})`;
  const faqCountries: Faq = { q: `Which countries does the ${name} wire cover?`, a: codes.length === ALL_CODES.length
    ? `All ${codes.length} countries RestockWire reads, each with a live board of its own. Five of them: ${listWords(codes.slice(0, 5).map(boardLink))}.`
    : `${cap(numWord(codes.length))}, the ones where Apple sells it: ${listWords(codes.map(boardLink), 8)}. Each link opens that country's live board.` };
  const lineup = x.styles.map((s) => `${s.style.toLowerCase()} in ${listWords(s.finishes)}`).join("; ");
  const faqVersions: Faq = x.many
    ? { q: `How many ${name} versions are on the wire?`, a: `${cap(numWord(x.items.length))} ${x.c.inName}${x.onePrice ? `, ${x.money} each` : ""}: ${lineup} ([apple.com](${x.buy}), read ${APPLE_READ}).` }
    : { q: `Which generation of the ${name} is on the wire?`, a: `The one Apple sells now: ${x.blurb.toLowerCase()}, ${x.items[0]?.storage ?? ""}, ${x.money} ${x.c.inName} ([apple.com](${x.buy}), read ${APPLE_READ}). Older generations are not read.` };
  const versions = versionsSection(x);
  const checks = checksSection(x);
  const countries = countriesSection(x);
  const withCountries = (list: Section[]) => (countries ? [...list, countries] : list);
  const place = x.us ? "US state" : x.c.regionNoun ?? "region";

  switch (q.kind) {
    case "restock-times":
      return {
        lead: <><b className="text-ink">{x.history}</b> {x.rt.n > 0 ? x.pattern : x.live}</>,
        sections: [latestSection(x), ...timesSections(x), ...(x.many ? [rankSection(x, `Which ${name} style and finish returns most?`)] : []), selloutSection(x), alertSection(x, false)],
        faq: [
          { q: `Does Apple publish ${name} restock times?`, a: `No, Apple announces no store restocks, so the only timetable is what was observed. ${x.history}` },
          faqSince,
          { q: `What counts as one ${name} restock?`, a: `One store showing one ${x.unit} as unavailable and then available again. ${CONFIRM}` },
          faqAlert,
          faqCountries,
        ],
        figures: ["closed-sign-return-time", "apple-store-entrance-busy"],
        dataset: { name: `${name} restock hours, Apple Stores ${x.c.inName}`, description: `Confirmed ${name} restocks at ${x.stores} from ${longDate(x.since)} on, counted by store-clock hour, by date, by store and by version; read by RestockWire from apple.com in-store pickup every ${SPEED.checkSec} seconds.`, variables: ["hour on the store's clock", "store-local date", "Apple Store", `${name} version`, "count of confirmed restocks"] },
      };
    case "back-in-stock":
      return {
        lead: <><b className="text-ink">{x.snap.unknown ? x.live : x.count > 0 ? `Yes. ${x.live}` : `Not at this minute. ${x.live}`}</b> {x.history}</>,
        sections: withCountries([latestSection(x), nowSection(x, `Where is the ${name} back on the shelf at this minute?`), selloutSection(x), versions, alertSection(x, false), checks]),
        faq: [
          { q: `Can I pick up the ${name} at an Apple Store at this minute?`, a: `${x.live} ${x.history}` },
          faqVersions,
          faqHow,
          faqAlert,
          faqReserve,
        ],
        figures: ["apple-store-pickup-counter", "texting-city-street"],
        dataset: { name: `${name} back in stock: live pickup listings, Apple Stores ${x.c.inName}`, description: `The stores among ${x.stores} with the ${name} listed for in-store pickup at the newest read, version by version, with the most recent confirmed restocks from ${longDate(x.since)} on.`, variables: ["Apple Store", `${name} version`, "pickup listing at the newest read", "newest confirmed restock, store time"] },
      };
    case "stock-checker":
      return {
        lead: <><b className="text-ink">{x.live}</b> The checker is the {x.us ? "state" : "region"} table under this line, rebuilt from apple.com reads {SPEED.checkSec} seconds apart.</>,
        sections: withCountries([nowSection(x, `Which Apple Stores show the ${name} as available, ${x.us ? "state by state" : "region by region"}?`), latestSection(x), versions, checks, appleSection(x), alertSection(x, false)]),
        faq: [
          { q: `What does this ${name} checker show?`, a: `Which of ${x.stores} list the ${name} for pickup, rebuilt each time the page loads. ${RHYTHM}` },
          faqVersions,
          faqHow,
          faqCountries,
          faqAlert,
        ],
        figures: ["apple-store-glass-canopy", "apple-store-crowd-inside"],
        dataset: { name: `${name} pickup availability by ${place}, live`, description: `Per ${place} with an Apple Store: how many stores list the ${name} for in-store pickup at the newest read and which versions, plus each other country that sells it; from RestockWire reads of apple.com ${SPEED.checkSec} seconds apart.`, variables: [place, `Apple Stores with the ${name} listed for pickup`, `${name} versions listed`, "country", "Apple's local price"] },
      };
    case "stock-alerts":
      return {
        lead: <><b className="text-ink">Name the {x.unit} and the Apple Stores within reach. Those stores move to reads every {SPEED.fastSec} seconds, and a confirmed restock sends a push about {SPEED.alertSec} seconds later.</b> {x.live}</>,
        sections: [alertSection(x, true), nowSection(x, `Does any Apple Store list the ${name} while you set this up?`), checks, selloutSection(x), versions],
        faq: [
          { q: "How many seconds pass between a restock and the push?", a: `A store in a paid alert is read every ${SPEED.fastSec} seconds, and the push leaves about ${SPEED.alertSec} seconds after a second read confirms the restock. The last leg, from Apple's or Google's push service to your phone, is outside what RestockWire measures.` },
          { q: `Which plan do I need for ${name} alerts?`, a: `Any paid one: ${listWords(PAID_PLANS.map((k) => `${PLANS[k].name} runs ${PLANS[k].limit} alerts for $${PLANS[k].priceUsd} a month`))}, an alert being one store and one ${x.unit}. Reading live stock on RestockWire is free.` },
          { q: "Is there an app to download?", a: "No store download: on an iPhone you add RestockWire to the Home Screen from Safari and allow notifications there, while Android and desktop browsers use their own notifications ([phone alerts guide](/phone-alerts)). With no device set up, the alert arrives by email." },
          { q: "How many pushes does one restock send?", a: `One when the store lists the ${x.unit} again. After that, ${REMIND_NOTE}.` },
          faqReserve,
        ],
        figures: ["guide-watch-wrist", "guide-focus-desk"],
        howTo: true,
      };
    case "near-me":
      return {
        lead: <><b className="text-ink">{x.live}</b> Under this line, the finder sorts all {x.total} US Apple Stores by distance from your location or ZIP and marks the close ones that list it.</>,
        sections: withCountries([nearSection(x), nowSection(x, `Which Apple Stores list the ${name}, wherever you are?`), versions, alertSection(x, false)]),
        faq: [
          { q: "Does the finder need my location?", a: "No: a five-digit ZIP ranks the stores from that ZIP's Census center, using one small file of ZIP centers picked by its first three digits. Your location, if you do share it, stays on your device." },
          { q: "Why is my closest Apple Store empty?", a: `A store shows the ${name} only while apple.com lists it for pickup there. ${x.lasts}` },
          faqHow,
          faqCountries,
          faqReserve,
        ],
        figures: ["phone-map", "nyc-street"],
      };
    case "where-to-buy":
      return {
        lead: <><b className="text-ink">{x.live}</b> Apple&apos;s price {x.c.inName} is {x.money}{x.many && x.onePrice ? `, the same for all ${numWord(x.items.length)} versions` : ""}.</>,
        sections: withCountries([nowSection(x, `Which Apple Stores can hand over the ${name} today?`), channelsSection(x), versions, appleSection(x), alertSection(x, false)]),
        faq: [
          { q: `Where is the ${name} in stock for pickup today?`, a: `${x.live} Pickup is reserved on apple.com and collected at the store; apple.com delivery and other sellers are not read here.` },
          { q: `What does Apple charge for the ${name}?`, a: `${x.money} ${x.c.inName}${x.many && x.onePrice ? ` for each of the ${numWord(x.items.length)} versions` : ""}, per [apple.com](${x.buy}) as read on ${APPLE_READ} (${x.c.taxNote}). The country table on this page lists Apple's price wherever it is sold.` },
          faqCountries,
          faqAlert,
          faqReserve,
        ],
        figures: ["compare-pickup-bag", "courier-delivery"],
      };
    case "sell-out-times":
      return {
        lead: <><b className="text-ink">{x.lasts}</b> {x.live}</>,
        sections: [selloutSection(x), latestSection(x), checks, ...(x.many ? [rankSection(x, `Which ${name} versions vanish, and which sit on the shelf?`)] : []), versions, alertSection(x, false)],
        faq: [
          { q: `Is the ${name} hard to catch on the shelf?`, a: `${x.lasts} ${x.live}` },
          { q: "Where does the stopwatch start and stop?", a: `It starts at the first read that shows a version listed at a store and stops at the first read that shows it gone. With reads ${SPEED.checkSec} seconds apart (${SPEED.fastSec} at alert stores), each figure is a ceiling and a shorter listing can slip between two reads.` },
          faqSince,
          faqAlert,
        ],
        figures: ["ranking-queue", "apple-store-night"],
        dataset: { name: `${name} shelf time after a restock, Apple Stores ${x.c.inName}`, description: `Seconds each confirmed ${name} restock stayed listed for in-store pickup at ${x.stores} from ${longDate(x.since)} on, timed between reads ${SPEED.checkSec} seconds apart, with the number of restocks timed.`, variables: ["seconds from first listing to sell-out", "restocks timed", `${name} version`, "stores listing it at the newest read"] },
      };
    case "restocks-most": {
      const shelves = x.styles.map((s) => `${new Set(x.snap.now.filter((st) => st.items.some((i) => i.storage === s.style)).map((st) => st.store.storeNumber)).size} list a ${s.style.toLowerCase()} version`);
      return {
        lead: <><b className="text-ink">{x.history}</b> Under it, all {numWord(x.items.length)} versions are ranked by confirmed restocks, each with the number of stores listing it at this minute.</>,
        sections: [rankSection(x, `How do the ${numWord(x.items.length)} ${name} versions rank by restocks?`), latestSection(x), versions, selloutSection(x), alertSection(x, false)],
        faq: [
          { q: `${cap(x.styles.map((s) => s.style.toLowerCase()).join(" or "))}: which ${name} is on more shelves?`, a: x.snap.unknown ? x.live : `At ${x.asOf}, of ${x.stores}, ${listWords(shelves)}. That is one minute's count and no forecast.` },
          { q: "Is the most restocked version the easiest to buy?", a: "Not on that count alone, because a version restocks often when it keeps selling out. The number of stores listing it now is the better sign, and for a sold-out version, an alert on stores within reach." },
          faqSince,
          faqAlert,
        ],
        figures: ["reports-delivery-boxes", "compare-two-stores"],
        dataset: { name: `${name} versions: confirmed restocks and pickup listings, Apple Stores ${x.c.inName}`, description: `Per ${name} version (${x.items.length} ${x.c.inName}): confirmed restocks at ${x.stores} from ${longDate(x.since)} on, and the stores listing it for pickup at the newest read.`, variables: [`${name} version`, "count of confirmed restocks", "stores listing it at the newest read", "most recent listing"] },
      };
    }
  }
}

// ---------------------------------------------------------------- the page

export async function GearQuestionPage({ product, kind, country = US }: { product: GearKey; kind: GearQuestionKind; country?: Country }) {
  const q = gearQuestionOf(product, kind)!;
  const c = country;
  const w = words(q, c);
  const parts = catalogFor(product, c.cc).map((i) => i.partNumber);
  const wantWorld = c.cc === "us" && kind !== "stock-alerts" && kind !== "sell-out-times" && kind !== "restocks-most";
  const [rows, rt, feed, facts, world] = await Promise.all([
    modelStock(product, c.cc),
    productRestockTimes(product, c.cc, gearSince(c.cc)),
    restockFeed({ parts, country: c.cc, limit: FEED_LIMIT, kind: "restock" }),
    getFacts(c.cc),
    wantWorld || kind === "restock-times" ? gearWorld(product) : Promise.resolve([] as GearCountryNow[]),
  ]);
  const snap = gearSnapshotFrom(product, c.cc, rows);
  const asOf = tokenValue("asOf", facts) ?? "";
  const x = build(q, c, snap, rt, feed, wantWorld ? world : [], asOf);
  const p = plan(x);
  const g = productOf(product);
  const others = gearQuestionsOf(product).filter((o) => o.slug !== q.slug && gearQuestionExists(o, c.cc));
  const elsewhere = kind === "restock-times" ? world.filter((r) => r.country.cc !== c.cc) : [];
  const sources: Source[] = [
    { label: `Apple, ${g.name} buy page: the versions on sale and their prices, as read on ${APPLE_READ}`, url: x.buy },
    { label: "Apple, Delivery and Pickup: Apple's own account of in-store pickup", url: APPLE_PICKUP },
    { label: "Wikipedia, Inventory: the retail term behind \"in stock\"", url: WIKI_INVENTORY },
  ];
  const description = DESCRIPTIONS[kind](w);
  const url = `${SITE}${x.path}`;
  const ld: Record<string, unknown>[] = [
    { "@context": "https://schema.org", "@type": "WebPage", "@id": url, url, name: w.title, description, isPartOf: { "@id": `${SITE}/#website` }, about: ORG, author: ORG, publisher: ORG, dateModified: facts.at },
    ...(p.dataset ? [{
      "@context": "https://schema.org", "@type": "Dataset", "@id": `${url}#dataset`, name: p.dataset.name, description: p.dataset.description, url,
      creator: ORG, publisher: ORG, isAccessibleForFree: true, temporalCoverage: `${x.since}/..`, spatialCoverage: `Apple Stores ${c.inName}`,
      variableMeasured: p.dataset.variables,
      measurementTechnique: `Reads of apple.com in-store pickup availability every ${SPEED.checkSec} seconds, every ${SPEED.fastSec} seconds at stores with an alert; a change is logged once a second read confirms it; first sightings are left out`,
      ...(rt.unknown || x.n === 0 ? {} : { size: `${n(x.n)} restocks, each confirmed by a second read` }),
    }] : []),
    ...(p.howTo ? [{
      "@context": "https://schema.org", "@type": "HowTo", name: `Setting an ${g.name} restock alert for an Apple Store`,
      step: [
        { "@type": "HowToStep", position: 1, name: `Pick the ${x.unit}`, text: `In the alert setup, choose the ${g.name} ${x.many ? "versions" : "model"} to follow.` },
        { "@type": "HowToStep", position: 2, name: "Name the stores", text: `Select the Apple Stores you could collect from; one store with one ${x.unit} makes one alert.` },
        { "@type": "HowToStep", position: 3, name: "Allow notifications", text: "Sign in by email, pick a plan and allow notifications; an iPhone needs RestockWire on its Home Screen first." },
      ],
    }] : []),
    ...(!snap.unknown && x.count > 0 && x.count <= ITEM_LIST_MAX ? [itemListJsonLd(`Apple Stores ${c.inName} listing the ${g.name} for pickup, read ${asOf}`, snap.now.map((s) => s.store))] : []),
  ];
  // The clock of this render is the moment the facts were read: a wall-clock call here would make the render impure.
  const readAt = new Date(facts.at).getTime();
  const restocks24 = feed.filter((r) => readAt - new Date(r.at).getTime() < 86_400_000).length;

  return (
    <div className="mx-auto max-w-3xl px-4 pt-8">
      <JsonLd data={ld} />
      <Breadcrumbs items={[{ href: prefixOf(c.cc) || "/", label: w.us ? "RestockWire" : c.short }, { href: x.productHref, label: g.name }, { label: q.label }]} />
      <h1 className="display mt-3 text-3xl sm:text-5xl">{w.h1}</h1>
      <p className="mt-4 text-lg leading-relaxed text-ink-2">{p.lead}</p>
      <p className="mt-3 text-sm text-ink-3">Read {asOf} · on the log since {longDate(x.since)} · {w.stores.replace(/^the /, "")} · checks {CHECK_NOTE}</p>
      <StatGrid cols={3} className="mt-6">
        <Stat value={snap.unknown ? DASH : `${x.count}/${w.total}`} label={`${w.total === 1 ? "Apple Store" : "Apple Stores"} ${c.inName} with it available for pickup, read ${asOf}`} tone={x.count > 0 ? "ok" : "muted"} live={!snap.unknown} />
        <Stat value={rt.unknown ? DASH : n(x.n)} label={`${x.n === 1 ? "restock" : "restocks"} confirmed since ${longDate(x.since)}${restocks24 > 0 && restocks24 < FEED_LIMIT ? (restocks24 >= x.n ? (x.n === 1 ? " · inside the last 24 hours" : " · all inside the last 24 hours") : ` · ${restocks24} of them inside the last 24 hours`) : ""}`} tone={x.n > 0 ? "plain" : "muted"} />
        <Stat value={x.money} label={`Apple's price ${c.inName}${x.many && x.onePrice ? " · same for each version" : ""}`} size="sm" />
      </StatGrid>
      {kind === "near-me" && <div className="mt-6"><NearMeFinder data={finderData(x)} /></div>}
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href={x.alert} className="btn btn-primary">Alert me to {g.short} restocks</Link>
        <Link href={x.productHref} className="btn btn-ghost">Open the live {g.short} board</Link>
      </div>
      <nav aria-label="Jump to a section" className="mt-6 flex flex-wrap gap-2 text-sm">
        {p.sections.map((s) => <a key={s.id} href={`#${s.id}`} className="chip px-3 py-1.5 text-xs">{s.nav}</a>)}
      </nav>

      <div className="pane prose-site mt-8 p-6 sm:p-8">
        {p.sections.map((s, i) => (
          <section key={s.id} id={s.id} className="scroll-mt-24">
            <h2>{s.h2}</h2>
            {s.body}
            {i === 0 && <Shot id={p.figures[0]} />}
            {i === 2 && <Shot id={p.figures[1]} />}
          </section>
        ))}
        {elsewhere.length > 0 && (
          <section id="elsewhere" className="scroll-mt-24">
            <h2>What are the {g.name} restock hours in other countries?</h2>
            <p><b>Each country where Apple sells the {g.name} has its own edition of this page, built from its own Apple Stores and their local clocks.</b></p>
            <ChipLinks items={elsewhere.map((r) => ({ href: gearQuestionPath(q, r.country.cc), label: r.country.name }))} />
          </section>
        )}
        <section id="more" className="scroll-mt-24">
          <h2>More from the {g.name} wire</h2>
          <ChipLinks items={[
            ...others.map((o) => ({ href: gearQuestionPath(o, c.cc), label: o.label })),
            // A country edition exists for restock hours alone; the alert page and the where-to-buy page are US pages that speak for every country.
            ...(w.us ? [] : gearQuestionsOf(product).filter((o) => o.kind === "stock-alerts" || o.kind === "where-to-buy").map((o) => ({ href: gearQuestionPath(o), label: o.label }))),
            { href: x.productHref, label: `${g.name} live board` },
            ...GEAR.filter((o) => o.key !== product && catalogFor(o.key, c.cc).length > 0).map((o) => ({ href: boardHref(o.key, c.cc), label: `${o.name} live board` })),
            { href: storesIndexPath(c.cc), label: "Apple Store directory" },
          ]} />
          <p className="text-sm text-ink-3">Cite this page: quote any figure on it with a link back. RestockWire is independent of Apple and reads only the pickup availability apple.com shows every shopper, far more often than a shopper would.</p>
        </section>
      </div>
      <div className="mt-10"><RichFaq items={p.faq} facts={facts} title="Short answers" /></div>
      <section className="mt-8 text-sm" aria-labelledby="src-h">
        <h2 id="src-h" className="text-lg font-semibold">Sources and method</h2>
        <ol className="mt-2 list-decimal space-y-1 ps-5 text-ink-2">
          <li>RestockWire&apos;s own reads since {longDate(x.since)}: each {g.name} {x.unit} at {w.stores}, every {SPEED.checkSec} seconds (every {SPEED.fastSec} seconds where an alert is set); the figures on this page were read at {asOf}.</li>
          {sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-ink">{s.label}</a></li>)}
        </ol>
      </section>
    </div>
  );
}
