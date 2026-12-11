/**
 * The live map of a country (/live-map, /{cc}/live-map): ?store=R095 · ?stores=R095,R032 · ?state=NY ·
 * ?model=duo|18-pro|18-pro-max|all — all optional. "all" means the iPhones. Another product the site carries
 * (lib/apple/offered.ts, none now) is accepted in a country that sells it; any other value falls back to the default phone.
 */
import type { Metadata } from "next";
import { storesOf, storeInCountry, stateCodeOf, storePath, cityPath, statePath, modelByKey, modelKeyFor, catalogOf, catalogFor, DEFAULT_MODEL, mapPath, type ProductKey } from "@/lib/apple/catalog";
import { OFFERED_GEAR } from "@/lib/apple/offered";
import type { Country } from "@/lib/apple/countries";
import { mapSnapshot } from "@/lib/stock/queries";
import { StockMap, type MapStore, type MapFocus, type MapCountry } from "@/components/map/StockMap";
import { LinkRow, RelatedBlock } from "@/components/seo/Related";
import { BrowseCountryModels } from "@/components/seo/CountryBrowse";
import { englishLocale, pathInLocale, type Locale } from "@/lib/i18n/locales";
import { dict } from "@/lib/i18n/dict";
import { pageLocale, t } from "@/lib/i18n/server";
import { cityLabel, regionLabel, storeLabel } from "@/lib/i18n/places";

export function mapMetadata(c: Country, loc: Locale = englishLocale(c.cc)): Metadata {
  if (c.cc === "us") {
    return {
      title: "Live iPhone Duo stock map: all US Apple Stores",
      description: "269 US Apple Stores on one map, colored by live iPhone Duo, 18 Pro and Pro Max pickup stock. Filter by storage and color; each store is read every 15 seconds.",
      alternates: { canonical: "/live-map" },
    };
  }
  const V = dict(loc.lang).views.map;
  const n = storesOf(c.cc).length;
  return {
    title: V.metaTitle(c, n),
    description: V.metaDescription(c, n),
    alternates: { canonical: loc.native ? pathInLocale(mapPath(c.cc), loc) : mapPath(c.cc) },
  };
}

export async function MapPage({ country: c, searchParams: sp }: { country: Country; searchParams: Record<string, string | string[] | undefined> }) {
  const cc = c.cc;
  const lang = pageLocale().lang;
  const D = t().views;
  const V = D.map;
  const all = storesOf(cc);
  // Labels follow the page language (unchanged in English); paths stay English and links carry the reader's language.
  const stores: MapStore[] = all.map((s) => ({ n: s.storeNumber, name: storeLabel(s, lang), city: cityLabel(cc, s.city, lang), state: regionLabel(cc, s.state, lang), code: stateCodeOf(s), path: storePath(s), cityHref: cityPath(s.state, s.city, cc), stateHref: statePath(s.state, cc), lat: s.lat, lng: s.lng }));
  const modelParam = typeof sp.model === "string" ? sp.model : "";
  const codes = new Set(stores.map((s) => s.code));
  const st = typeof sp.state === "string" ? sp.state : undefined;
  const focus: MapFocus = {
    model: modelParam === "all" ? "all" : modelByKey(modelParam) || OFFERED_GEAR.some((g) => g.key === modelParam && catalogFor(g.key, cc).length > 0) ? (modelParam as ProductKey) : DEFAULT_MODEL,
    store: typeof sp.store === "string" && storeInCountry(sp.store, cc) ? sp.store : undefined,
    stores: typeof sp.stores === "string" ? sp.stores.split(",").filter((n) => storeInCountry(n, cc)) : undefined,
    // US state codes upper-case; another country's region code or name as its pages link it.
    stateCode: st && codes.has(cc === "us" ? st.toUpperCase() : st) ? (cc === "us" ? st.toUpperCase() : st) : undefined,
  };
  const initial = await mapSnapshot(cc);
  const country: MapCountry | undefined = cc === "us" ? undefined : {
    cc, ...V.country(c),
    parts: Object.fromEntries([...catalogOf(cc), ...OFFERED_GEAR.flatMap((g) => catalogFor(g.key, cc))].map((i) => [i.partNumber, { model: modelKeyFor(i.model), storage: i.storage, color: i.color }])),
  };
  if (!country) return <StockMap stores={stores} initial={initial} focus={focus} />;
  // Another country's map also lists its store pages in plain links (the map itself is drawn in the browser).
  return (
    <>
      <StockMap stores={stores} initial={initial} focus={focus} country={country} />
      <div className="mx-auto max-w-[1400px] px-4">
        <RelatedBlock title={D.common.appleStoresIn(c)}>
          <LinkRow title={V.everyStore} links={[...all].sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name)).map((s) => ({ href: storePath(s), label: V.storeCity(storeLabel(s, lang), cityLabel(cc, s.city, lang)) }))} />
          <BrowseCountryModels country={c} />
        </RelatedBlock>
      </div>
    </>
  );
}
