/** US mapping for historical rows and the server catalogue. The dashboard
 * uses pickupStores and passes only the current phone options to browsers. */
import usCatalog from "../../../data/apple/catalog.json";
import usGear from "../../../data/apple/gear.json";
import { STORES } from "./pickupStores";
import { createCatalog, type CatalogItem, type RawCatalogItem } from "./catalog-core";

export * from "./catalog-core";

/** The US catalogue (40 configurations, USD). */
export const CATALOG: CatalogItem[] = (usCatalog as RawCatalogItem[]).map((c) => ({ ...c }));

/** The US stores (269), exactly as stores.json lists them, plus their country fields. */
export { STORES };

/** The US part numbers (the sweep's default part list). */
export const ALL_PART_NUMBERS: string[] = CATALOG.map((c) => c.partNumber);

/** US GEAR items in USD: six Apple HomeView configurations, the one Apple TV 4K and the Mac Studio's two (GEAR is defined in catalog-core.ts). */
export const GEAR_CATALOG: CatalogItem[] = (usGear as RawCatalogItem[]).map((c) => ({ ...c }));

/** The nine part numbers of those items. */
export const GEAR_PART_NUMBERS: string[] = GEAR_CATALOG.map((c) => c.partNumber);

const US_ONLY = createCatalog({ us: STORES }, { us: CATALOG }, { us: GEAR_CATALOG });

export const {
  catalogOf, gearOf, catalogFor, storagesFor, colorsFor, partNumbersFor, PART_INDEX, partNumbersOf, gearPartsOf, priceFor, itemFor, hasOwnPartNumbers, hasOwnGearParts,
  storesOf, ALL_STORES, STORE_INDEX, countryOfStore, storeInCountry, partNumbersForStore, storeByNumber,
  statesWithStores, storesNear, citiesWithStores, cityBySlug,
  statePath, hasStatePage, isOneStoreState, cityPath, isOneStoreCity, placeTarget,
} = US_ONLY;
