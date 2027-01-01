/**
 * Local restocks off the public record: a store's pickup or shelf status seen to go from not available to available.
 * One list feeds the state restock pages and the dated sentences on state, city and store pages, so they agree.
 * The counting rules are the member modules' own: a first reading is never a restock, and nothing is said from too few.
 */
import { PATTERN } from "@/lib/memberRestocks";
import { byKey, consoles, label, models, type Model, type Offer } from "./catalog";
import type { Location } from "./directory";
import { locationName, placeByKey, type Place } from "./places";

/**
 * [offer key, store id, first seen (ms)]. No end and no length: two rows of a change history only say how far apart
 * two readings were, and no page states that.
 */
export type LocalRestock = [key: string, store: string, at: number];
export type Hit = { offer: Offer; place: Place; at: number };

/** The restocks of a selection of offers and stores, newest first. */
export function hitsOf(rows: readonly LocalRestock[] | undefined, keep: (o: Offer, p: Place) => boolean): Hit[] {
  const found: Hit[] = [];
  for (const [key, store, at] of rows ?? []) {
    const offer = byKey.get(key);
    const place = offer && placeByKey.get(offer.shop + "-" + store);
    if (!offer || !place || !Number.isFinite(at) || !keep(offer, place)) continue;
    found.push({ offer, place, at });
  }
  return found.sort((a, b) => b.at - a.at);
}
/** When the record these restocks come from begins: the earliest one in the whole list. */
export const sinceOf = (rows: readonly LocalRestock[] | undefined) =>
  rows?.length ? rows.reduce((t, r) => Math.min(t, r[2]), Infinity) : undefined;

const clocks = new Map<string, Intl.DateTimeFormat>();
/** The hour (0–23) on the clock of the store itself: a shopper in California reads Pacific time. */
function storeHour(place: Place, at: number) {
  let clock = clocks.get(place.zone);
  if (!clock) {
    clock = new Intl.DateTimeFormat("en-US", { timeZone: place.zone, hour: "2-digit", hourCycle: "h23" });
    clocks.set(place.zone, clock);
  }
  return Number(clock.formatToParts(at).find((p) => p.type === "hour")!.value) % 24;
}
/** The day in four-hour parts, store time. A status is read too far apart for single hours to mean anything. */
export const BLOCKS = ["12–4 AM", "4–8 AM", "8 AM–12 PM", "12–4 PM", "4–8 PM", "8 PM–12 AM"] as const;
const between = [
  "midnight and 4 AM",
  "4 AM and 8 AM",
  "8 AM and noon",
  "noon and 4 PM",
  "4 PM and 8 PM",
  "8 PM and midnight",
];
export type StoreTally = { place: Place; n: number; last: number; models: Model[] };
export function shapeOf(hits: Hit[]) {
  const byBlock = Array<number>(BLOCKS.length).fill(0);
  const stores = new Map<string, StoreTally>();
  const byModel = new Map<Model, { n: number; stores: Set<string>; last: number }>();
  for (const h of hits) {
    byBlock[Math.floor(storeHour(h.place, h.at) / 4)]++;
    const t = stores.get(h.place.key) ?? { place: h.place, n: 0, last: 0, models: [] };
    t.n++;
    t.last = Math.max(t.last, h.at);
    if (!t.models.includes(h.offer.model)) t.models.push(h.offer.model);
    stores.set(h.place.key, t);
    const c = byModel.get(h.offer.model) ?? { n: 0, stores: new Set<string>(), last: 0 };
    c.n++;
    c.stores.add(h.place.key);
    c.last = Math.max(c.last, h.at);
    byModel.set(h.offer.model, c);
  }
  return {
    n: hits.length,
    last: hits[0] as Hit | undefined,
    byBlock,
    /** The part of the day with the most restocks, once there are enough to say. */
    peak: hits.length >= PATTERN ? byBlock.indexOf(Math.max(...byBlock)) : null,
    stores: [...stores.values()].sort(
      (a, b) => b.n - a.n || b.last - a.last || a.place.name.localeCompare(b.place.name),
    ),
    byModel: models.flatMap((m) => {
      const c = byModel.get(m);
      return c ? [{ m, n: c.n, stores: c.stores.size, last: c.last }] : [];
    }),
  };
}
export type Shape = ReturnType<typeof shapeOf>;

const list = (a: string[]) => new Intl.ListFormat("en-US", { style: "long", type: "conjunction" }).format(a);
const n = (v: number) => v.toLocaleString("en-US");
const count = (v: number, one: string, many = one + "s") => n(v) + " " + (v === 1 ? one : many);
const dayFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
});
const minuteFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
export const restockDay = (ms: number) => dayFormat.format(ms);
export const restockMinute = (ms: number) => minuteFormat.format(ms) + " ET";

/** What a page covers: a state, a city, one retailer's stores in a city, or one store; all consoles or one. */
export type Area = { where: string; store?: Place; model?: Model; targets: number; warehouses: number };
export function areaOf(g: Location, sites: readonly Place[], model?: Model): Area {
  return {
    where: g.store ? "at " + locationName(g.store) : "in " + g.name,
    store: g.store,
    model,
    targets: sites.filter((x) => x.shop === "target" && x.pickup).length,
    warehouses: sites.filter((x) => x.shop === "costco").length,
  };
}
export const restockSubject = (a: Area) => (a.model ? label(a.model) : "PS5") + " restocks " + a.where;

/**
 * Dated sentences for one area, each quotable alone. `since` is where the record begins; without it nothing is said.
 * With no restock in the area there is one sentence, `count`, and `none` is set.
 */
export function restockLines(hits: Hit[], since: number | undefined, a: Area) {
  if (!since || !Number.isFinite(since)) return;
  const shape = shapeOf(hits);
  const what = a.model ? label(a.model) : "PS5";
  const from = "Since " + restockDay(since) + ", ";
  if (!shape.n) {
    const sites = [
      a.targets && count(a.targets, "Target store"),
      a.warehouses && count(a.warehouses, "Costco warehouse"),
    ].filter((x): x is string => !!x);
    return {
      shape,
      none: true,
      count:
        from +
        "no " +
        what +
        " restock has been recorded " +
        (a.store || !sites.length ? a.where : "at the " + list(sites) + " " + a.where) +
        ".",
    };
  }
  const part = (shop: "target" | "costco", total: number, noun: string, one: string, many: string) => {
    const own = hits.filter((h) => h.place.shop === shop);
    if (!own.length) return "";
    const stores = new Set(own.map((h) => h.place.key)).size;
    return (
      count(own.length, noun) +
      (a.store
        ? ""
        : " at " + n(stores) + (total > stores ? " of " + n(total) + " " + many : " " + (stores === 1 ? one : many)))
    );
  };
  const pickup = part("target", a.targets, what + " pickup restock", "Target store", "Target stores");
  const shelf = part(
    "costco",
    a.warehouses,
    (pickup ? "" : what + " ") + "bundle restock",
    "Costco warehouse",
    "Costco warehouses",
  );
  const last = shape.last!;
  const top = shape.stores[0];
  return {
    shape,
    none: false,
    count: from + "RestockWire has recorded " + list([pickup, shelf].filter(Boolean)) + " " + a.where + ".",
    latest:
      (shape.n === 1 ? "It was " : "The latest was ") +
      [a.model ? "" : "the " + consoles[last.offer.model].name, a.store ? "" : "at " + locationName(last.place)]
        .filter(Boolean)
        .join(" ") +
      (a.model && a.store ? "on " : " on ") +
      restockMinute(last.at) +
      ".",
    timing:
      shape.peak === null
        ? undefined
        : n(shape.byBlock[shape.peak]) +
          " of " +
          n(shape.n) +
          " were first seen between " +
          between[shape.peak] +
          " local store time, the busiest part of the day on record.",
    consoles:
      a.model || shape.byModel.length < 2
        ? undefined
        : "By console: " + list(shape.byModel.map((x) => consoles[x.m].name + " " + n(x.n))) + ".",
    top:
      a.store || shape.stores.length < 2 || top.n < 2
        ? undefined
        : locationName(top.place) + " has the most on record, " + n(top.n) + ".",
  };
}
export type RestockLines = NonNullable<ReturnType<typeof restockLines>>;
/** The sentences in the order a page lists them. A lone "nothing recorded" line is no list. */
export const restockFacts = (l: RestockLines | undefined) =>
  !l || l.none ? [] : [l.count, l.latest, l.timing, l.consoles, l.top].filter((x): x is string => !!x);
