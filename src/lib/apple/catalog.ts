/**
 * Product catalog and store dataset of every country (static JSON captured from apple.com, see docs/research.md
 * and docs/i18n.md). These are bundled at build time; the database mirrors them (scripts/seed.ts) for joins.
 * The code lives in catalog-core.ts; this module feeds it all 19 countries. Client components import
 * catalog-us.ts instead (the same names over the US alone), so the browser never downloads the other countries.
 *
 * Old names keep meaning "the US" — STORES, CATALOG, COVERAGE, ALL_PART_NUMBERS, statesWithStores(),
 * citiesWithStores(), statePath()… — so every US page reads exactly what it read before other countries
 * existed. Other countries are reached through new names or a trailing country argument that defaults to
 * "us" (storesOf, catalogOf, partNumbersFor(…, cc), statePath(name, cc)…). Two lookups are global because
 * the poller, alerts and payloads look things up by id whatever the country: STORE_INDEX (R### is unique
 * worldwide) and PART_INDEX (a part number decodes to the same model/storage/colour everywhere; its price is
 * only trustworthy through priceFor / itemFor, since one part number can be sold in several countries).
 */
import coverageJson from "../../../data/apple/coverage-plan.json";
import { INTL_CODES, type CountryCode } from "./countries";
import { createCatalog, intlStoreFrom, type CatalogItem, type CoverageAnchor, type Store } from "./catalog-core";
import { CATALOG, GEAR_CATALOG, STORES } from "./catalog-us";
import { RAW_INTL_CATALOG, RAW_INTL_GEAR, RAW_INTL_STORES } from "./data";

export * from "./catalog-core";
export { CATALOG, STORES, ALL_PART_NUMBERS, GEAR_CATALOG, GEAR_PART_NUMBERS } from "./catalog-us";

type Intl18<T> = Record<Exclude<CountryCode, "us">, T>;

const CATALOGS: Partial<Record<CountryCode, CatalogItem[]>> = {
  us: CATALOG,
  ...(Object.fromEntries(INTL_CODES.map((cc) => [cc, RAW_INTL_CATALOG[cc].map((c) => ({ ...c }))])) as Intl18<CatalogItem[]>),
};

const STORES_BY_COUNTRY: Partial<Record<CountryCode, Store[]>> = {
  us: STORES,
  ...(Object.fromEntries(INTL_CODES.map((cc) => [cc, RAW_INTL_STORES[cc].map((r) => intlStoreFrom(r, cc))])) as Intl18<Store[]>),
};

/** GEAR items by country: the Apple TV 4K and the Mac Studio in all of them, the Apple HomeView in the US, CA, UK, AU and SG. */
const GEAR_BY_COUNTRY: Partial<Record<CountryCode, CatalogItem[]>> = {
  us: GEAR_CATALOG,
  ...(Object.fromEntries(INTL_CODES.map((cc) => [cc, RAW_INTL_GEAR[cc].map((c) => ({ ...c }))])) as Intl18<CatalogItem[]>),
};

const WORLD = createCatalog(STORES_BY_COUNTRY, CATALOGS, GEAR_BY_COUNTRY);

export const {
  catalogOf, gearOf, catalogFor, storagesFor, colorsFor, partNumbersFor, PART_INDEX, partNumbersOf, gearPartsOf, priceFor, itemFor, hasOwnPartNumbers, hasOwnGearParts,
  storesOf, ALL_STORES, STORE_INDEX, countryOfStore, storeInCountry, partNumbersForStore, storeByNumber,
  statesWithStores, storesNear, citiesWithStores, cityBySlug,
  statePath, hasStatePage, isOneStoreState, cityPath, isOneStoreCity, placeTarget,
} = WORLD;

/**
 * All GEAR part numbers across the countries, de-duplicated (one part can serve several countries:
 * six of them sell the Apple TV 4K as MLFF4FD/A). stock/phoneOnly.ts builds its exclusion from this list.
 */
export const ALL_GEAR_PART_NUMBERS: string[] = [...new Set((["us", ...INTL_CODES] as CountryCode[]).flatMap((cc) => WORLD.gearPartsOf(cc)))];

/** The US sweep's coverage anchors (42 ZIPs; other countries are polled store by store). */
export const COVERAGE: CoverageAnchor[] = coverageJson as CoverageAnchor[];
