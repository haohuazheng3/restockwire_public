/**
 * The answer pages of Apple HomeView and Apple TV 4K. Each product gets the questions the iPhone Duo already has a
 * page for here, one page per question, rendered by a single template (components/pages/GearQuestionPage.tsx) off
 * the product's own live rows. English only.
 *
 * Seven questions live on US pages, like the Duo's. The restock-hours question also has a page in each country
 * where the product is on sale (/{cc}/when-does-{slug}-restock, English tree). The "most restocked versions"
 * question needs several versions to rank, so the Apple TV 4K (one version) has no such page.
 */
import type { GearKey } from "@/lib/apple/catalog-core";
import { OFFERED_GEAR } from "@/lib/apple/offered";

export type GearQuestionKind = "restock-times" | "back-in-stock" | "stock-checker" | "stock-alerts" | "near-me" | "where-to-buy" | "sell-out-times" | "restocks-most";

export interface GearQuestion {
  key: GearKey;
  kind: GearQuestionKind;
  /** Path segment, e.g. "when-does-apple-homeview-restock". */
  slug: string;
  /** <title> before the site name is added; 60 characters at most. */
  title: string;
  /** The H1: the question as people type it. */
  h1: string;
  /** Anchor text for links to the page. */
  label: string;
}

const KINDS: { kind: GearQuestionKind; slug: (base: string) => string; title: (n: string) => string; h1: (n: string) => string; label: (n: string) => string; only?: GearKey }[] = [
  { kind: "restock-times", slug: (b) => `when-does-${b}-restock`, title: (n) => `${n} Restock Hours at Apple Stores, Logged`, h1: (n) => `What time do Apple Stores restock the ${n}?`, label: (n) => `${n} restock hours` },
  { kind: "back-in-stock", slug: (b) => `is-${b}-back-in-stock`, title: (n) => `${n} Back in Stock? The Live Answer`, h1: (n) => `Is the ${n} back on Apple Store shelves today?`, label: (n) => `Is the ${n} back?` },
  { kind: "stock-checker", slug: (b) => `${b}-availability-checker`, title: (n) => `${n} Availability Checker: All Stores Now`, h1: (n) => `Which Apple Stores list the ${n} for pickup at this moment?`, label: (n) => `${n} availability checker` },
  { kind: "stock-alerts", slug: (b) => `${b}-restock-alerts`, title: (n) => `${n} Restock Alerts: Know in Seconds`, h1: (n) => `How can I be told the moment the ${n} is restocked?`, label: (n) => `${n} restock alerts` },
  { kind: "near-me", slug: (b) => `${b}-in-stock-near-me`, title: (n) => `${n} Near Me: Closest Apple Stores With Stock`, h1: (n) => `Where is the closest Apple Store with the ${n} in stock?`, label: (n) => `${n} in stock near me` },
  { kind: "where-to-buy", slug: (b) => `where-to-buy-${b}-today`, title: (n) => `Where to Buy the ${n} Today, Store by Store`, h1: (n) => `Which stores can sell me the ${n} today?`, label: (n) => `Where the ${n} is on sale today` },
  { kind: "sell-out-times", slug: (b) => `how-fast-does-${b}-sell-out`, title: (n) => `${n} Sell-Out Speed: Minutes on the Shelf`, h1: (n) => `How long does the ${n} stay in stock at an Apple Store?`, label: (n) => `${n} sell-out speed` },
  { kind: "restocks-most", slug: (b) => `${b}-most-restocked-versions`, title: (n) => `Most Restocked ${n} Versions, Ranked`, h1: (n) => `Which ${n} style and finish gets restocked most often?`, label: (n) => `Most restocked ${n} versions`, only: "homeview" },
];

/** One entry per answer page of a product the site carries (lib/apple/offered.ts): none since 2026-12-11. */
export const GEAR_QUESTIONS: GearQuestion[] = OFFERED_GEAR.flatMap((g) =>
  KINDS.filter((k) => !k.only || k.only === g.key).map((k) => ({ key: g.key, kind: k.kind, slug: k.slug(g.slug), title: k.title(g.name), h1: k.h1(g.name), label: k.label(g.name) })),
);

/** Every top-level slug, for the route allow-list (seo/routes.ts), the sitemap and llms.txt. */
export const GEAR_QUESTION_SLUGS: string[] = GEAR_QUESTIONS.map((q) => q.slug);

/** Slugs that also answer under a country prefix (/uk/when-does-apple-tv-4k-restock). */
export const GEAR_COUNTRY_QUESTION_SLUGS: string[] = GEAR_QUESTIONS.filter((q) => q.kind === "restock-times").map((q) => q.slug);

export function gearQuestion(slug: string): GearQuestion | undefined {
  return GEAR_QUESTIONS.find((q) => q.slug === slug);
}

export function gearQuestionOf(key: GearKey, kind: GearQuestionKind): GearQuestion | undefined {
  return GEAR_QUESTIONS.find((q) => q.key === key && q.kind === kind);
}

/** One product's pages, in link order. */
export function gearQuestionsOf(key: GearKey): GearQuestion[] {
  return GEAR_QUESTIONS.filter((q) => q.key === key);
}

/**
 * Day one of each product's log on this site, in UTC: US stores from 2026-12-06, the other countries from
 * 2026-12-07. Sentences that cite history start from these dates.
 */
export const GEAR_SINCE_US = "2026-12-06";
export const GEAR_SINCE_INTL = "2026-12-07";
export function gearSince(cc: string): string {
  return cc === "us" ? GEAR_SINCE_US : GEAR_SINCE_INTL;
}
