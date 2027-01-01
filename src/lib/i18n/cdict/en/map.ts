/**
 * English client strings: map (the live pickup-stock map). {model} is a model's short name ("Duo") or "iPhone", never
 * translated; {in} is "in Japan" (English pages pass ready-made phrases like "in the US" / "in the UK"; other languages build it from `inCountry`).
 */
export const map = {
  title: "Live stock map",
  leadUs: "All {n} US Apple Stores",
  leadOne: "The Apple Store {in}",
  leadAll: "All {n} Apple Stores {in}",
  leadTail: " · Larger dots show more {model} options.",
  inCountry: "in {country}",
  /** "Updated 7s ago": {ago} is the live counter. */
  updated: "Checked {ago}",
  waiting: "Checking stock…",
  allModels: "All iPhones",
  storage: "Storage",
  anyStorage: "Any storage",
  color: "Color",
  anyColor: "Any color",
  mapLabelUs: "Map of US Apple Stores",
  mapLabel: "Map of Apple Stores {in}",
  loading: "Map loading…",
  errors: {
    library: "Map unavailable",
    webgl: "WebGL2 is unavailable",
    tiles: "Map tiles failed to load ({reason})",
    network: "network",
    /** Follows the error. */
    tail: "{error}. See stores below.",
  },
  locating: "Locating…",
  nearMe: "Near me",
  /** The US region buttons. */
  regions: { "Lower 48": "Lower 48", Alaska: "Alaska", Hawaii: "Hawaii", "Puerto Rico": "Puerto Rico" } as Record<string, string>,
  allOf: "All of {country}",
  legend: { inStock: "listed", none: "none", unchecked: "not checked yet" },
  rightNow: "In stock now",
  ofStores: "of {n} stores",
  configs: { one: "{n} {model} configuration listed", other: "{n} {model} configurations listed" },
  noneListed: "No stores have this configuration.",
  firstSweep: "Checking stores…",
  selected: "Selected store",
  close: "Close",
  /** {ago} is the live counter. */
  checked: "{city}, {region} · checked {ago}",
  openStore: "Store details",
  alertHere: "Set up alerts",
  withStock: "In stock",
  tapDot: "Tap a dot for store details.",
  nothingMatching: "No matching stock here.",
  /** The tooltip over a dot. */
  popupCount: "{n} listed",
  popupNone: "none",
  byRegion: "By {noun}",
  regionsHave: "{model} stock in {n} of {total} {nouns}.",
  /** The US table. */
  usNoun: "state",
  usNouns: "states and territories",
  usHeader: "State",
  table: { stores: "Stores", withStock: "In stock now", configs: "Configs live", share: "% live", page: "open" },
  /**
   * What each country's stores are grouped by (countries.ts regionNoun), singular and plural. English pages keep the
   * country data's own words; another language reads these. `area` also stands for a country without such a level.
   */
  nouns: {
    state: { one: "state", other: "states" },
    province: { one: "province", other: "provinces" },
    area: { one: "area", other: "areas" },
    department: { one: "department", other: "departments" },
    prefecture: { one: "prefecture", other: "prefectures" },
    emirate: { one: "emirate", other: "emirates" },
    canton: { one: "canton", other: "cantons" },
    county: { one: "county", other: "counties" },
    region: { one: "region", other: "regions" },
    city: { one: "city", other: "cities" },
  } as Record<string, { one: string; other: string }>,
};
