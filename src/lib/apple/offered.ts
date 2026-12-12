/**
 * What this site carries besides the three iPhones: nothing.
 *
 * Apple HomeView and Apple TV 4K had stock pages, alerts and fifteen answer pages here from 2026-12-07 to
 * 2026-12-11. In those five days nobody set an alert on either one and no subscription came through their pages,
 * so the owner took both off the site.
 *
 * Their rows still reach this database: the relay mirrors every row the polling cluster records, and the cluster
 * goes on reading both products. For that reason catalog-core.ts keeps their definitions (GEAR),
 * data/apple/gear*.json keeps their part numbers, and the reads that must stay about phones go on excluding those
 * parts (stock/phoneOnly.ts, countryScope in stock/queries.ts). Those files are also on the pollers' dependency
 * list, and none of them changed when the products left.
 *
 * Everything that offers a product to a visitor reads the two lists below: product pages (seo/products.ts,
 * seo/tree.ts), the answer-page registry (content/gear-questions.ts), the sitemap, the footer, llms.txt, site
 * search, the alert editor and its API, the restock log and the map. Putting a GEAR entry back in OFFERED_GEAR
 * brings its stock pages, alert option and chips back; the answer pages would need their route files again.
 *
 * The Mac Studio (GEAR's third entry, 2026-12-12) was never here at all. The cluster began reading it that day,
 * so its rows arrive too, and it is in GEAR and in data/apple/gear*.json for the same reason the other two stayed:
 * a part the catalogue knows is a part the phone reads leave out. It has no copy (content/gear-pages.ts speaks for
 * two products), so listing it in OFFERED_GEAR would need its own words first.
 */
import { GEAR, MODELS, type ProductKey } from "./catalog-core";

/** GEAR products with pages and alerts on this site. */
export const OFFERED_GEAR: typeof GEAR = [];

/** The products a visitor can look up or set an alert for: the three phones, then OFFERED_GEAR. */
export const OFFERED_MODELS: { key: ProductKey; name: string; short: string; slug: string; blurb: string }[] = [...MODELS, ...OFFERED_GEAR];

/** True for a GEAR key this site carries. catalog-core's isGearKey answers for both known products, carried or not. */
export function isOfferedGear(key: string): boolean {
  return OFFERED_GEAR.some((g) => g.key === key);
}
