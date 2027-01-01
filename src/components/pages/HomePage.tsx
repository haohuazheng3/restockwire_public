/**
 * A country's home: / (the US) and /{cc}. The live board for one model (stores with it, restocks, last check,
 * the latest restocks) beside the alert setup, then the keyword sections, FAQ and sources. The US keeps its
 * hand-written copy (content/home.ts); another country's copy is built from its own live numbers, prices,
 * tax rule and stores; its title follows the per-country formula in the SEO plan §12.
 */
import { StockIcon } from "@/components/stock/StockIcon";
import type { Metadata } from "next";
import { bidi } from "@/lib/i18n/format";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { MODELS, isGearKey, modelByKey, STORE_INDEX, appleFamilyUrl, storesOf, catalogFor, partNumbersFor, placeTarget, mapPath, restocksPath, type ModelKey } from "@/lib/apple/catalog";
import { prefixOf, type Country } from "@/lib/apple/countries";
import { restockFeed, restockCounts, stockByStore, placeStats, restockStats, storesWithStockNow } from "@/lib/stock/queries";
import { STATS_DAYS } from "@/lib/stock/window";
import { HomeAlertSetup } from "@/components/alerts/AlertSetup";
import { buildPhoneCatalog } from "@/components/alerts/catalog";
import { wizardStartFrom } from "@/lib/wizardStart";
import { startFromPool } from "@/lib/alertStart";
import { productFor, productPath, storePlace } from "@/lib/seo/products";
import { RestockFeed } from "@/components/restocks/RestockFeed";
import { Dot } from "@/components/stock/StatusBits";
import { LiveChecked } from "@/components/site/LiveChecked";
import { BrowseModels, BrowsePopular } from "@/components/seo/Browse";
import { BrowseCountryModels, BrowseCountryPopular } from "@/components/seo/CountryBrowse";
import { RelatedBlock } from "@/components/seo/Related";
import { JsonLd } from "@/components/seo/JsonLd";
import { HOME_TITLES } from "@/content/titles";
import { HOME_INTRO, HOME_SECTIONS, HOME_FAQ, HOME_SOURCES } from "@/content/home";
import { ORG_ID, SITE_DESCRIPTION, SITE_FEATURES } from "@/lib/seo/siteLd";
import { SellOutTimes } from "@/components/restocks/SellOutTimes";
import { sellouts } from "@/lib/stock/sellouts";
import { getFacts } from "@/lib/content/facts";
import { Inline } from "@/components/content/Inline";
import { KeywordSections, slugId, type KeywordSection } from "@/components/content/KeywordSections";
import { RichFaq, SourceList } from "@/components/content/RichFaq";
import { alertHref, itemListJsonLd } from "@/lib/seo/enrich";
import { Last24Hours } from "@/components/restocks/Last24Hours";
import { recentByConfig } from "@/lib/stock/recent";
import type { Faq } from "@/lib/content/types";
import { hreflangFor } from "./shared";
import { englishLocale, pathInLocale, type Locale } from "@/lib/i18n/locales";
import { dict } from "@/lib/i18n/dict";
import { pageLocale, t } from "@/lib/i18n/server";
import { namesFor } from "@/lib/i18n/names";
import { duoRestockTimes } from "@/lib/content/restockTimes";
import { RestockLeaderboard } from "@/components/restocks/RestockLeaderboard";
import { RestockStreak } from "@/components/restocks/RestockStreak";
import { restockLeaderboard, restockStreak } from "@/lib/content/wire";
import { alertsSentAt, stockFromRows, wireNowFrom } from "@/lib/content/wireNow";
import { WireNow } from "@/components/restocks/WireNow";

type SearchParams = Record<string, string | string[] | undefined>;

/** Home metadata. US: the fixed copy plus hreflang. Elsewhere: built from the country formula. */
export function homeMetadata(c: Country, loc: Locale = englishLocale(c.cc)): Metadata {
  const languages = hreflangFor("home", loc);
  if (c.cc === "us") {
    return {
      title: { absolute: `${HOME_TITLES.main.title} · RestockWire` },
      description: HOME_TITLES.description,
      alternates: { canonical: "/", languages },
      openGraph: { type: "website", siteName: "RestockWire", title: HOME_TITLES.main.title, description: HOME_TITLES.description, url: "/" },
    };
  }
  const P = dict(loc.lang).place;
  const title = P.homeTitle(c.cc);
  const description = P.homeDescription(c.cc);
  const url = pathInLocale(prefixOf(c.cc), loc);
  return { title: { absolute: `${title} · RestockWire` }, description, alternates: { canonical: url, languages }, openGraph: { type: "website", siteName: "RestockWire", title, description, url, ...(loc.native ? { locale: loc.tag.replace("-", "_") } : {}) } };
}

/** Home: the Duo restock board first (that is what visitors come for), the alert setup (phones × stores) beside it, the pitch below. */
export async function HomePage({ country: c, searchParams: sp }: { country: Country; searchParams: SearchParams }) {
  if (c.cc !== "us") return <IntlHome c={c} sp={sp} />;
  const start = wizardStartFrom((k) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined));
  // This board lists phones. A link that starts an alert on the HomeView or the Apple TV 4K leaves the Duo board up.
  const model: ModelKey = isGearKey(start.initialModel) ? "duo" : start.initialModel;
  const usStores = storesOf("us");
  const usNumbers = usStores.map((s) => s.storeNumber);
  const [facts, sell, recent, leaders, streak, duoRows, stockNowAll, duoStats, duoClock, duoSell, alerts] = await Promise.all([getFacts(), sellouts({ country: "us" }), recentByConfig({ country: "us" }), restockLeaderboard({ country: "us", model: "duo" }), restockStreak({ country: "us", model: "duo" }), stockByStore("duo", {}, "us"), storesWithStockNow(undefined, "us"), placeStats({ model: "duo", tz: "America/New_York", country: "us" }), restockStats(usNumbers, "America/New_York", STATS_DAYS, "duo"), sellouts({ country: "us", parts: partNumbersFor("duo") }), alertsSentAt(usNumbers)]);
  const now = wireNowFrom({ stores: usStores, stock: stockFromRows(duoRows), others: { pro: stockNowAll["18-pro"], max: stockNowAll["18-pro-max"] }, clock: duoClock, stats: duoStats, sell: duoSell, alerts, configsTotal: 8 });
  const sections = HOME_TITLES.h2.map((h) => ({ id: slugId(h.keyword), h2: h.title, ...HOME_SECTIONS[h.keyword] }));
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      // Organization and WebSite come from the root layout (lib/seo/siteLd.ts).
      { "@type": "WebApplication", name: "RestockWire iPhone stock checker", url: "https://restockwire.com", description: SITE_DESCRIPTION, featureList: SITE_FEATURES, applicationCategory: "UtilitiesApplication", operatingSystem: "Web; iPhone and Android as a Home Screen app", offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: "Free to browse: live stock, restock hours, the map and the log. Alerts start at $5 a month." }, publisher: { "@id": ORG_ID } },
    ],
  };
  return (
    <div className="mx-auto max-w-6xl px-4">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />

      <header className="pt-5 sm:pt-8">
        <h1 className="display text-balance text-2xl sm:text-4xl">{HOME_TITLES.main.h1}</h1>
      </header>
      <Board model={model} c={c} />
      <div className="mt-5">
        <WireNow d={now} label="in the US" name="the US" stores={usStores} country="us"
          restockTimesHref="/when-does-iphone-duo-restock" alertHref={alertHref({ model: "duo" })}
          context={<Inline text={HOME_INTRO} facts={facts} />} />
      </div>

      {/* The country-wide answer to "did the Duo restock in the last 24 hours, and which configuration?", in one sentence and a table. */}
      <div className="mt-6"><Last24Hours data={recent} label="in the US" stores={usStores} country="us" alert={alertHref({ model: "duo" })} compact /></div>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <RestockLeaderboard data={leaders} label="in the US" limit={5} regions="state" country="us" />
        <RestockStreak data={streak} label="in the US" />
      </div>
      <section className="pane mt-6 p-5" aria-labelledby="sellout-h">
        <h2 id="sellout-h" className="text-xl font-semibold">How many seconds does an iPhone restock last?</h2>
        <div className="mt-3"><SellOutTimes data={sell} label="at US Apple Stores" showStore /></div>
      </section>

      <div className="mx-auto mt-12 max-w-3xl">
        <KeywordSections sections={sections} facts={facts} />
        <div className="mt-10"><RichFaq items={HOME_FAQ} facts={facts} title="Quick answers" /></div>
        <div className="mt-8"><SourceList sources={HOME_SOURCES} facts={facts} /></div>
      </div>

      <RelatedBlock title="Stock, place by place">
        <BrowsePopular />
        <BrowseModels />
      </RelatedBlock>
    </div>
  );
}

/** Live board for one model in one country: who has it right now, the latest real restocks, and where to dig deeper. */
async function Board({ model, c }: { model: ModelKey; c: Country }) {
  const H = t().pages.home;
  const lang = pageLocale().lang;
  const N = namesFor(lang, c.cc);
  const meta = modelByKey(model)!;
  const cc = c.cc;
  const p = prefixOf(cc);
  const [feed, counts, rows] = await Promise.all([restockFeed({ model, limit: 8, country: cc }), restockCounts({ model, country: cc }), stockByStore(model, {}, cc)]);
  const inStock = rows.filter((r) => r.availableParts.length > 0);
  const newest = rows.reduce<Date | null>((a, r) => (r.lastCheckedAt && (!a || r.lastCheckedAt > a) ? r.lastCheckedAt : a), null);
  return (
    <section className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:gap-x-5">
      <div className="min-w-0">
        <nav className="mb-3 grid grid-cols-3 gap-1 rounded-2xl bg-[var(--fill-1)] p-1" aria-label={H.alsoTracking}>
          {MODELS.map((m) => (
            <Link key={m.key} href={`${p || "/"}?model=${m.key}`} aria-current={model === m.key ? "page" : undefined}
              className={`flex min-h-10 items-center justify-center rounded-xl px-1 text-center text-sm font-semibold transition-colors ${model === m.key ? "bg-pane text-accent shadow-sm" : "text-ink-2 hover:bg-pane/60"}`}>
              <span className="hidden sm:inline">{m.name}</span><span className="sm:hidden">{m.short}</span>
            </Link>
          ))}
        </nav>
        <div className="grid grid-cols-3 gap-2 max-[380px]:[&>.fig]:!px-2.5">
          <Link href={`${p}/in-stock/${meta.slug}`} className={`fig fig-hover min-w-0 ${inStock.length ? "fig-ok" : ""}`}>
            <div className="flex items-center gap-1.5 display text-xl font-bold tabular-nums sm:text-2xl"><Dot state={inStock.length ? "ok" : "idle"} live={inStock.length > 0} />{inStock.length}</div>
            <div className="mt-1 text-xs leading-snug text-ink-2">{H.storesWith(bidi(meta.short, lang))}</div>
          </Link>
          <Link href={`${restocksPath(cc)}?model=${model}`} className="fig fig-hover min-w-0">
            <div className="display text-xl font-bold tabular-nums sm:text-2xl">{counts.day}</div>
            <div className="mt-1 text-xs leading-snug text-ink-2">{H.restocks24}<span className="hidden sm:inline">{H.week(counts.week)}</span></div>
          </Link>
          <div className="fig min-w-0">
            <div className="display break-words text-lg font-bold tabular-nums sm:text-2xl"><LiveChecked iso={newest} model={model} country={cc === "us" ? undefined : cc} /></div>
            <div className="mt-1 text-xs leading-snug text-ink-2">{H.lastCheck}</div>
          </div>
        </div>
        {inStock.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {inStock.slice(0, 3).map((r) => { const s = STORE_INDEX.get(r.storeNumber); return s ? <Link key={r.storeNumber} href={productPath(productFor(model), storePlace(s))} className="rounded-full bg-ok/15 px-2.5 py-1 text-xs text-ok hover:bg-ok/25">{N.store(s)} · {r.availableParts.length}</Link> : null; })}
            {inStock.length > 3 && <Link href={`${p}/in-stock/${meta.slug}`} className="rounded-full bg-ink/6 px-2.5 py-1 text-xs text-ink-2">{H.more(inStock.length - 3)}</Link>}
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2 max-sm:[&>.btn]:!px-3 max-sm:[&>.btn]:!text-[13px]">
          <Link href={`${p}/in-stock/${meta.slug}`} className="btn btn-ghost btn-sm"><StockIcon name="storefront" />{H.liveStock(bidi(meta.short, lang))}</Link>
          <Link href={`${mapPath(cc)}?model=${model}`} className="btn btn-ghost btn-sm"><StockIcon name="pin" />{H.modelMap(bidi(meta.short, lang))}</Link>
          <a href={appleFamilyUrl(model, cc)} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm"><StockIcon name="shop" />{H.buy}</a>
        </div>
      </div>
      <aside className="space-y-3 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <HomeAlertSetup />
      </aside>
      <div className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold"><StockIcon name="log" className="text-accent" />{H.latest(bidi(meta.short, lang))}</h2>
          <Link href={`${restocksPath(cc)}?model=${model}`} className="py-1 text-sm font-medium text-accent hover:underline">{H.allRestocks}</Link>
        </div>
        <RestockFeed rows={feed} preview={3} model={model} showModel={false} emptyText={H.none(bidi(meta.short, lang))} />
        {cc === "us" && (
          <div className="mt-2 flex flex-wrap gap-2">
            <Link href="/live-map" className="chip chip-sm"><StockIcon name="pin" />Live map</Link>
            <Link href="/apple-stores" className="chip chip-sm"><StockIcon name="storefront" />Stores by state</Link>
          </div>
        )}
      </div>
    </section>
  );
}

/** Another country's home, in English or one of its languages: the same board and alert setup over its stores, with copy built from its own numbers. */
async function IntlHome({ c, sp }: { c: Country; sp: SearchParams }) {
  const cc = c.cc;
  const loc = pageLocale();
  const lang = loc.lang;
  const P = t().place;
  const H = t().pages.home;
  const N = namesFor(lang, cc);
  const catalog = buildPhoneCatalog(cc, lang);
  const start = startFromPool((k) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined), catalog.stores ?? [], catalog.configs);
  const model: ModelKey = start.model && !isGearKey(start.model) ? start.model : "duo";
  const stores = storesOf(cc);
  const [facts0, sell, recent, rt, leaders, streak, duoRows, stockNowAll, duoStats, duoClock, duoSell, alerts] = await Promise.all([getFacts(cc), sellouts({ country: cc }), recentByConfig({ country: cc }), duoRestockTimes(cc), restockLeaderboard({ country: cc, model: "duo" }), restockStreak({ country: cc, model: "duo" }), stockByStore("duo", {}, cc), storesWithStockNow(undefined, cc), placeStats({ model: "duo", tz: c.timeZone, country: cc }), restockStats(stores.map((s) => s.storeNumber), c.timeZone, STATS_DAYS, "duo"), sellouts({ country: cc, parts: partNumbersFor("duo", [], [], cc) }), alertsSentAt(stores.map((s) => s.storeNumber))]);
  const facts = lang === "en" ? facts0 : { ...facts0, lang };
  const now = wireNowFrom({ stores, stock: stockFromRows(duoRows), others: { pro: stockNowAll["18-pro"], max: stockNowAll["18-pro-max"] }, clock: duoClock, stats: duoStats, sell: duoSell, alerts, configsTotal: catalogFor("duo", cc).length });
  const n = stores.length;
  const index = placeTarget(cc);
  const p = prefixOf(cc);
  const pageUrl = pathInLocale(p, loc);
  const m = facts.models;
  const sections: KeywordSection[] = P.homeSections({
    cc,
    storesNow: { duo: m.duo.storesNow, "18-pro": m["18-pro"].storesNow, "18-pro-max": m["18-pro-max"].storesNow },
    restocks: { duo: m.duo.restocks, "18-pro": m["18-pro"].restocks, "18-pro-max": m["18-pro-max"].restocks },
    restocksPath: restocksPath(cc),
    index: index ? { path: index.path, indexable: index.indexable } : null,
  });
  const rtPath = `${p}/when-does-iphone-duo-restock`;
  // Native versions add the restock-times question; five at most (the base spec), so "can you reserve it" goes.
  const faq: Faq[] = P.homeFaq(cc, { n: rt.n, stores: rt.stores, storesTotal: rt.storesTotal, peakHour: rt.peakHour, path: rtPath }).slice(0, loc.native ? 5 : undefined);
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebApplication", name: P.home.appName(cc), url: `https://restockwire.com${pageUrl}`, applicationCategory: "UtilitiesApplication", operatingSystem: "Web; iPhone and Android as a Home Screen app", areaServed: { "@type": "Country", name: c.name }, offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: P.home.offer }, publisher: { "@type": "Organization", name: "RestockWire" }, ...(loc.native ? { inLanguage: loc.tag } : {}) },
      { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "RestockWire", item: "https://restockwire.com/" }, { "@type": "ListItem", position: 2, name: lang === "en" ? c.name : N.country() }] },
    ],
  };
  return (
    <div className="mx-auto max-w-6xl px-4">
      <JsonLd data={ld} />
      <JsonLd data={itemListJsonLd(P.home.itemList(cc), stores)} />

      <header className="pt-5 sm:pt-8">
        <div className="eyebrow inline-flex items-center gap-2"><span className="dot dot-ok dot-live" /> {H.live} · {P.allStoresPhrase(cc)}</div>
        <h1 className="display mt-1 text-balance text-2xl sm:text-4xl">{P.homeH1(cc)}</h1>
      </header>
      <Board model={model} c={c} />
      <div className="mt-5">
        <WireNow d={now} label={P.home.last24Label(cc)} name={lang === "en" ? c.name : N.country()} stores={stores} country={cc}
          restockTimesHref={rtPath} alertHref={alertHref({ model: "duo", country: cc })}
          context={<Inline text={P.homeIntro(cc)} facts={facts} />} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href={mapPath(cc)} className="chip chip-sm"><StockIcon name="pin" />{H.liveMap}</Link>
        {index && <Link href={index.path} className="chip chip-sm"><StockIcon name="storefront" />{index.indexable ? (c.regionNoun && n > 3 ? P.home.storesByRegion(cc) : H.allStores) : N.apple(stores[0])}</Link>}
        {loc.native && <Link href={rtPath} className="chip chip-sm"><StockIcon name="log" />{P.home.restockTimesChip}</Link>}
      </div>

      <div className="mt-6"><Last24Hours data={recent} label={P.home.last24Label(cc)} stores={stores} country={cc} alert={alertHref({ model: "duo", country: cc })} compact /></div>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <RestockLeaderboard data={leaders} label={P.home.last24Label(cc)} limit={5} regions={c.regionNoun && new Set(stores.map((x) => x.state)).size > 1 ? c.regionNoun : null} country={cc} />
        <RestockStreak data={streak} label={P.home.last24Label(cc)} />
      </div>
      <section className="pane mt-6 p-5" aria-labelledby="sellout-h">
        <h2 id="sellout-h" className="text-xl font-semibold">{P.home.selloutH2(cc)}</h2>
        <div className="mt-3"><SellOutTimes data={sell} label={P.home.selloutLabel(cc)} showStore={n > 1} /></div>
      </section>

      <div className="mx-auto mt-12 max-w-3xl">
        <KeywordSections sections={sections} facts={facts} />
        <div className="mt-10"><RichFaq items={faq} facts={facts} title={H.questions} /></div>
        <div className="mt-8"><SourceList sources={[P.sources(cc as Exclude<typeof cc, "us">).pickupHelp, P.sources(cc as Exclude<typeof cc, "us">).storeList, P.sources(cc as Exclude<typeof cc, "us">).tax, { label: P.home.newsroom, url: "https://www.apple.com/newsroom/2026/10/iphone-duo-arrives-at-apple-store-locations-worldwide/" }]} facts={facts} where={P.allStoresPhrase(cc)} since={t().pages.common.since} /></div>
      </div>

      <RelatedBlock title={P.home.browse(cc)}>
        <BrowseCountryPopular country={c} />
        <BrowseCountryModels country={c} />
      </RelatedBlock>
    </div>
  );
}
