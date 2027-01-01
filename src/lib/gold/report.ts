import { spanText } from "@/lib/memberRestocks";
import { groupInfo, groups, mintNames, mints, money, perOunce, prices, shop } from "./catalog";
import { type Listing, byKey, listings, weights } from "./listings";
import { type Base, baseKey } from "./match";
import { type PageSpec, covered, mintListings, scopeName, weightPages } from "./pages";
import { type Reading, type State } from "./signals";
import type { Snapshot } from "./snapshot";
import { type Stretch, carried } from "./store";
import { guides, groupList, recordDay } from "./buyer";

// What a gold page says: the listings it covers with their public readings, and the record of those listings.
const times = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
export const time = (at: number) => times.format(at) + " ET";
export const shownPrice = (cents?: number | null) => (cents ? money(cents) : "—");
export const plural = (n: number, one: string, many = one + "s") =>
  n.toLocaleString("en-US") + " " + (n === 1 ? one : many);
const states: Record<State, string> = {
  available: "In stock",
  "sold-out": "Out of stock",
  unavailable: "Not listed",
  unknown: "Tracking",
};
export const status = (d?: Reading) => (d ? states[d.state] : "Tracking");

export type Row = { l: Listing; d?: Reading; oz?: number };
/** A change of Costco's price for one listing, between two readings on record. */
export type PriceMove = { l: Listing; at: number; from: number; to: number };
export type Report = {
  p: PageSpec;
  at: number;
  rows: Row[];
  /** In stock in a current reading. */
  open: Row[];
  /** Every listing of the catalog with its reading: the index pages count across all of them. */
  all: Row[];
  base: Base;
  past: Reading[];
  restocks: Stretch[];
  /** Only the rows in which a listing came back. */
  backs: Stretch[];
  moves: PriceMove[];
  latest: number;
};
const rowOf = (s: Snapshot) => (l: Listing): Row => {
  const d = s.current.get(l.key);
  return { l, d, oz: d?.price ? perOunce(d.price, l.grams) : undefined };
};
/** Price changes on record, newest first: a reading whose price differs from the one before it for that listing. */
export function movesOf(past: Reading[]): PriceMove[] {
  const last = new Map<string, number>(),
    out: PriceMove[] = [];
  for (const d of [...past].sort((a, b) => a.observed - b.observed)) {
    const l = byKey.get(d.key);
    if (!l || d.price === null) continue;
    const before = last.get(d.key);
    if (before !== undefined && before !== d.price) out.push({ l, at: d.observed, from: before, to: d.price });
    last.set(d.key, d.price);
  }
  return out.reverse();
}
export function report(p: PageSpec, s: Snapshot): Report {
  const scope = new Set(covered(p).map((l) => l.key));
  const all = listings.map(rowOf(s));
  const rows = all.filter((r) => scope.has(r.l.key));
  const past = s.past.filter((d) => scope.has(d.key));
  const restocks = s.restocks.filter((d) => scope.has(d.key));
  return {
    p,
    at: s.at,
    rows,
    all,
    open: rows.filter((r) => r.d?.state === "available"),
    base: s.base,
    past,
    restocks,
    backs: restocks.filter((d) => d.back),
    moves: movesOf(past),
    latest: rows.reduce((t, r) => Math.max(t, r.d?.observed ?? 0), 0),
  };
}
/** Rows with a current price, lowest price per ounce first. */
export const byOunce = (rows: Row[]) =>
  rows.filter((r) => r.oz !== undefined && !carried(r.d!)).sort((a, b) => a.oz! - b.oz! || a.l.grams - b.l.grams);
const movedFor = 14 * 86400_000;
/**
 * The rows Costco is pricing now, lowest per ounce first: in stock, or repriced within two weeks. Before any price has
 * been seen to move, the listings Costco was repricing when the catalog was built, and after that every priced row.
 */
export function pricedNow(rows: Row[], at: number) {
  const all = byOunce(rows);
  const now = all.filter(({ d }) => d!.state === "available" || (d!.moved > 0 && at - d!.moved < movedFor));
  const seeded = all.filter(({ l }) => l.seed);
  return now.length ? now : seeded.length ? seeded : all;
}
export const cheapest = (r: Report, rows = r.rows) => pricedNow(rows, r.at)[0];
/** Finished in-stock stretches that began with a restock, with their length in seconds. */
export const spans = (r: Report) =>
  r.backs.flatMap((d) => (d.until && d.until > d.observed ? [{ d, sec: Math.round((d.until - d.observed) / 1000) }] : []));
export function median(values: number[]) {
  if (!values.length) return undefined;
  const v = [...values].sort((a, b) => a - b),
    mid = v.length >> 1;
  return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2);
}
export const span = (sec: number) => spanText(sec);
/**
 * A price against the lowest one Costco has for the same weight in its group, in words. Only for a listing in stock:
 * a listing Costco is not selling keeps an older price, and that one is only named as listed.
 */
export function versus(r: Row, base: Base) {
  const low = base[baseKey(r.l)],
    price = r.d?.price;
  if (!price || carried(r.d!)) return "";
  if (r.d!.state !== "available") return "Listed, out of stock";
  if (!low) return "";
  if (price <= low) return "Lowest " + r.l.weight + " price";
  const share = Math.round(((price - low) * 1000) / low) / 10;
  return (share ? share + "% " : money(price - low) + " ") + "over the lowest " + r.l.weight;
}
const noRecord = " No restock is on record yet: RestockWire began reading " + shop + " gold on " + recordDay + ".";
function lastBack(r: Report) {
  const d = r.backs[0];
  if (!d) return noRecord;
  return " The last restock on record: " + byKey.get(d.key)!.name + ", " + time(d.observed) + (d.price ? " at " + money(d.price) : "") + ".";
}
function stockAnswer(r: Report) {
  const { p } = r,
    n = r.rows.length;
  const them = n + (p.group || p.weight || p.mint ? " listings of " + scopeName(p) : " gold listings");
  if (r.open.length) {
    const low = Math.min(...r.open.flatMap((x) => (x.d!.price ? [x.d!.price] : [])));
    return (
      shop +
      " has " +
      r.open.length +
      " of its " +
      them +
      " in stock online" +
      (Number.isFinite(low) ? ", from " + money(low) : "") +
      "."
    );
  }
  if (!r.rows.some((x) => x.d)) return "RestockWire tracks " + shop + "’s " + them + "." + noRecord;
  return "None of " + shop + "’s " + them + " is in stock online right now." + lastBack(r);
}
/** The sentence under the heading: the answer to the question the page asks. */
export function answer(r: Report): string {
  const { p } = r,
    what = scopeName(p);
  switch (p.kind) {
    case "guide":
      return guides[p.topic!].answer;
    case "guides":
      return "Twelve short guides: how the alerts and price limits work, and what to know at " + shop + " before a gold restock.";
    case "pricing":
      return (
        "One plan, $" +
        prices[0] +
        " a month: every " +
        shop +
        " gold group (" +
        groupList +
        "), a price limit per group, email and Phone Push."
      );
    case "item": {
      const { l, d, oz } = r.rows[0];
      if (!d) return "RestockWire tracks the " + l.name + ", " + shop + " item " + l.sku + "." + noRecord;
      if (d.state === "available")
        return (
          "Yes. " +
          shop +
          " has the " +
          l.name +
          " in stock online" +
          (d.price ? " at " + money(d.price) + (oz && l.grams !== 31.1035 ? ", " + money(oz) + " per troy ounce" : "") : "") +
          "."
        );
      if (d.state === "unavailable") return shop + " doesn’t list the " + l.name + " online right now." + lastBack(r);
      return "No. The " + l.name + " is out of stock at " + shop + " online" + (d.price ? ", listed at " + money(d.price) : "") + "." + lastBack(r);
    }
    case "prices": {
      const low = cheapest(r);
      if (!low)
        return shop + " prices each gold listing on its own. This page puts " + what + " on one scale: dollars per troy ounce.";
      return (
        "The lowest " +
        shop +
        " price for " +
        what +
        " is " +
        money(low.oz!) +
        " per troy ounce: the " +
        low.l.name +
        " at " +
        money(low.d!.price!) +
        "."
      );
    }
    case "price-history": {
      const m = r.moves[0];
      if (!m)
        return "No price change is on record for " + what + " yet. RestockWire began reading " + shop + " gold on " + recordDay + ".";
      return (
        shop +
        " changed a price in " +
        what +
        " " +
        plural(r.moves.length, "time") +
        " on record. The latest: " +
        m.l.name +
        ", " +
        money(m.from) +
        " to " +
        money(m.to) +
        ", " +
        time(m.at) +
        "."
      );
    }
    case "restocks": {
      const d = r.backs[0];
      if (!d) return "No restock of " + what + " is on record yet. RestockWire began reading " + shop + " gold on " + recordDay + ".";
      return plural(r.backs.length, "restock") + " of " + what + " on record since " + recordDay + "." + lastBack(r);
    }
    case "sell-outs": {
      const done = spans(r);
      const mid = median(done.map((x) => x.sec));
      if (mid === undefined)
        return "No sell-out of " + what + " is on record yet. RestockWire began reading " + shop + " gold on " + recordDay + ".";
      return (
        "On record, " +
        what +
        " stayed in stock for " +
        span(mid) +
        " at the median, across " +
        plural(done.length, "restock") +
        " that sold out."
      );
    }
    case "types":
      return (
        shop +
        " gold falls into four groups: " +
        groupList +
        ". " +
        groups
          .map((g) => groupInfo[g].short + " " + r.all.filter((x) => x.l.group === g && x.d?.state === "available").length + " in stock")
          .join(", ") +
        "."
      );
    case "weights":
      return (
        shop +
        " lists gold in " +
        weights.length +
        " weights, from " +
        weights[0].name +
        " to " +
        weights[weights.length - 1].name +
        ". " +
        weightPages.length +
        " of them have more than one listing."
      );
    case "mints":
      return (
        shop +
        " gold comes from " +
        mints.filter((m) => mintListings(m).length).length +
        " mints and refiners. " +
        mintNames.pamp +
        " has the most listings, " +
        mintListings("pamp").length +
        "."
      );
    case "catalog":
      return shop + " lists " + r.rows.length + " gold bars and coins online. " + plural(r.open.length, "listing") + " in stock right now.";
    default:
      return stockAnswer(r);
  }
}
