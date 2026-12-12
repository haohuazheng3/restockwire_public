/**
 * English words for the /in-stock pages of the two products that are not phones: Apple HomeView and Apple TV 4K.
 * Used by the US tree and by each country's English tree; a native-language page reads the dictionaries and skips
 * this file (ProductPage). What Apple sells where comes from its buy pages, opened on 2026-12-06
 * (apple.com/{cc}/shop/buy-home/apple-homeview, …/buy-tv/apple-tv-4k): the Apple TV 4K in all 19 countries on the
 * wire, the Apple HomeView in five (US, Canada, UK, Australia, Singapore). Both ride the phones' rounds: the
 * 15-second wire for every store, the 5-second wire for a store with a paid alert.
 */
import type { GearKey } from "@/lib/apple/catalog-core";
import { SPEED } from "@/lib/plans";

/** The cadence line that sits under "Checked … ago" on these pages. */
export const GEAR_CHECKS = `On the ${SPEED.checkSec}-second wire at every store; on the ${SPEED.fastSec}-second wire where a paid alert is set.`;

/** Where Apple Stores carry the Apple HomeView (apple.com, 2026-12-06). No other country has a HomeView page here. */
export const HOMEVIEW_COUNTRIES = "the US, Canada, the UK, Australia and Singapore";

export interface GearCopy {
  /** One sentence: the versions Apple sells and the price. */
  lineup: string;
  /** Heading of the grid of versions. */
  gridTitle: string;
  faq: { q: string; a: string }[];
}

/** The country in words ("in the UK") and what the product costs there ("£299"). */
export interface GearWhere { inName: string; price: string }

const US_WHERE: GearWhere = { inName: "in the US", price: "$299" };

export function gearCopy(key: GearKey, w: GearWhere = US_WHERE): GearCopy {
  const wire = `RestockWire reads each Apple Store ${w.inName} once per ${SPEED.checkSec} seconds, on the round that carries the iPhones. Set a paid alert on a store and that store moves to ${SPEED.fastSec} seconds.`;
  if (key === "homeview") return {
    lineup: `Six versions, ${w.price} apiece: a tabletop display (Silver, Space Gray, Starlight, Rose Pink) and a wall-mounted display (Silver, Space Gray).`,
    gridTitle: "Each style, each finish",
    faq: [
      { q: "Does RestockWire cover every Apple HomeView version?", a: `Yes, the six Apple lists ${w.inName}. Four tabletop finishes (Silver, Space Gray, Starlight, Rose Pink) and two wall-mounted ones (Silver, Space Gray), all at ${w.price}.` },
      { q: "How fresh is the Apple HomeView stock shown here?", a: wire },
      { q: "Will RestockWire tell me when a store gets the Apple HomeView back?", a: "It will, on a paid plan. Choose a version and your stores in the alert panel above; the push leaves within seconds of a confirmed return. One HomeView alert uses one slot of your plan, the same as an iPhone alert." },
      { q: "Where does Apple offer the Apple HomeView for store pickup?", a: `In five countries as of 2026-12-06, per apple.com: ${HOMEVIEW_COUNTRIES}. All of their Apple Stores are on the wire.` },
    ],
  };
  return {
    lineup: `One version is on sale: the 4th-generation Apple TV 4K with 128GB, at ${w.price}.`,
    gridTitle: "The one configuration",
    faq: [
      { q: "Which Apple TV 4K does RestockWire follow?", a: `The model Apple sells today: 4th generation, 128GB, ${w.price} ${w.inName}. Older generations are off the wire.` },
      { q: "How fresh is the Apple TV 4K stock shown here?", a: wire },
      { q: "Will RestockWire tell me when a store gets the Apple TV 4K back?", a: "It will, on a paid plan. Choose your stores in the alert panel above; the push leaves within seconds of a confirmed return. One Apple TV 4K alert uses one slot of your plan, the same as an iPhone alert." },
    ],
  };
}

/**
 * The US wording, for callers that have no country. Two entries: the Mac Studio (a GEAR key since 2026-12-12) has
 * never had a page here, and nothing in this file speaks for it.
 */
export const GEAR_COPY: Record<Exclude<GearKey, "mac-studio">, GearCopy> = { homeview: gearCopy("homeview"), "apple-tv-4k": gearCopy("apple-tv-4k") };

/** The line under a national page's H1: the live count first, then the versions, then the cadence. */
export function gearIntro(key: GearKey, name: string, inStock: number, stores: number, w: GearWhere = US_WHERE): string {
  const live = inStock === 0
    ? `Right now the ${name} is listed for pickup at none of the ${stores} Apple Stores ${w.inName}.`
    : `Right now the ${name} is listed for pickup at ${inStock} of the ${stores} Apple Stores ${w.inName}.`;
  return `${live} ${gearCopy(key, w).lineup} ${GEAR_CHECKS}`;
}

/** Chip-row labels: these products come in styles and finishes where a phone has storage and colour. */
export const GEAR_FACETS = { storage: "Style", color: "Finish" };
/** The French-Canadian pair (the only native-language tree in a country with the HomeView). */
export const GEAR_FACETS_FR = { storage: "Modèle", color: "Finition" };

/** Printed under the sell-out module: what the time measures. */
export const GEAR_LISTING_TIME = `The clock runs from the check that first saw the version on Apple's pickup page to the check that saw it gone (checks are ${SPEED.checkSec} seconds apart, ${SPEED.fastSec} on a store with a paid alert). It says nothing about units sold.`;
