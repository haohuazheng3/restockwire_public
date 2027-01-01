import data from "./reports.json";
import { retailers, shops, type Listing, type Retailer } from "./catalog";
import { productMsrp } from "./prices";
import { usd } from "./retailHistory";
import { against, type Answer } from "./recordFacts";

// Dated reports from before RestockWire's own record: stock alerts, retailer
// offers, preorders, drawings, queues, shelf sightings and third-party
// quotes, Sep 27 to Dec 21, 2026. Nobody confirmed these at checkout, so
// every sentence says "reported" and none of them counts as a restock on
// record. A price appears only where a report carried one. Reported times
// were rounded to five minutes. A report without a time counts by day only.
type Kind = "alert" | "direct" | "preorder";
type Stage =
  "drawing-open" | "drawing-close" | "winners" | "queue-open" | "queue-close" | "invitation" | "postponed" | "canceled";
export type OnlineReport = { listing: string; at: number; kind: Kind; cents: number | null; timed: boolean };
export type AccessReport = { listing: string; at: number; stage: Stage; cents: number | null; timed: boolean };
export type LocalReport = { listing: string; day: string; state: string | null };
export type QuoteReport = { listing: string; day: string; low: number; high: number };
export type ReportData = {
  from: string;
  to: string;
  online: OnlineReport[];
  access: AccessReport[];
  local: LocalReport[];
  quotes: QuoteReport[];
};
type Raw = (string | number | null)[];
const timedRow = (r: Raw) => ({
  listing: String(r[0]),
  at: Number(r[1]) * 1000,
  cents: r[3] as number | null,
  timed: r[4] === 1,
});
export const reports: ReportData = {
  from: data.from,
  to: data.to,
  online: (data.online as Raw[]).map((r) => ({ ...timedRow(r), kind: r[2] as Kind })),
  access: (data.access as Raw[]).map((r) => ({ ...timedRow(r), stage: r[2] as Stage })),
  local: (data.local as Raw[]).map((r) => ({ listing: String(r[0]), day: String(r[1]), state: r[2] as string | null })),
  quotes: (data.quotes as Raw[]).map((r) => ({
    listing: String(r[0]),
    day: String(r[1]),
    low: Number(r[2]),
    high: Number(r[3]),
  })),
};

const zone = "America/New_York";
const list = new Intl.ListFormat("en-US");
const present = <T>(v: T | undefined | null | false | 0 | ""): v is T => !!v;
const plural = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");
const span = (lo: number, hi: number) => (lo === hi ? usd(lo) : usd(lo) + "–" + usd(hi));
const dayFormat = new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "short", day: "numeric", year: "numeric" });
const shortFormat = new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "short", day: "numeric" });
const yearFormat = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric" });
const clockFormat = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" });
const keyFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: zone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const weekdayFormat = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long" });
const hourFormat = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric" });
const day = (ms: number) => dayFormat.format(ms);
const clock = (ms: number) => clockFormat.format(ms) + " ET";
const moment = (r: { at: number; timed: boolean }) => (r.timed ? day(r.at) + ", " + clock(r.at) : day(r.at));
// Eastern calendar day of a report, and noon UTC for a day the workbook gave as a date.
const dayKey = (ms: number) => keyFormat.format(ms);
const noon = (isoDay: string) => Date.parse(isoDay + "T12:00:00Z");
// "Oct 7, Nov 25, and Dec 16, 2026": the year once when every day shares it.
function dayList(times: number[]) {
  const years = new Set(times.map((t) => yearFormat.format(t)));
  if (years.size > 1) return list.format(times.map(day));
  const days = times.map((t) => shortFormat.format(t));
  return (days.length > 1 ? list.format(days) : days[0]) + ", " + [...years][0];
}
const between = (first: number, last: number) =>
  dayKey(first) === dayKey(last) ? "on " + day(first) : "between " + day(first) + " and " + day(last);
// "on Dec 16, 2026", or "on 6 days between Nov 13, 2026 and Dec 14, 2026".
const onDays = (days: number[]) =>
  days.length === 1 ? "on " + day(days[0]) : "on " + days.length + " days " + between(days[0], days.at(-1)!);
const uniqueDays = (times: number[]) => [...new Map(times.map((t) => [dayKey(t), t])).values()].sort((a, b) => a - b);

export const reportPeriod = shortFormat.format(noon(reports.from)) + " to " + day(noon(reports.to));
const place = (l: Listing) => retailers[l.store] + (l.variant ? " " + l.variant : "");
const named = (l: Listing) => l.product.title + " at " + place(l);

type Scope = {
  rows: Listing[];
  online: OnlineReport[];
  access: AccessReport[];
  local: LocalReport[];
  quotes: QuoteReport[];
};
function select(rows: Listing[], source: ReportData): Scope {
  const keys = new Set(rows.map((l) => l.key));
  const mine = <T extends { listing: string }>(items: T[]) => items.filter((r) => keys.has(r.listing));
  return {
    rows,
    online: mine(source.online),
    access: mine(source.access),
    local: mine(source.local),
    quotes: mine(source.quotes),
  };
}
const stock = (r: OnlineReport) => r.kind !== "preorder";
const storesOf = (rows: Listing[]) => shops.filter((s) => rows.some((l) => l.store === s));
const at = (rows: Listing[], store: Retailer) => new Set(rows.filter((l) => l.store === store).map((l) => l.key));

// One drawing: the first reported opening, then its deadline and notices.
export type Drawing = { listing: string; open: AccessReport; close?: AccessReport; winners: AccessReport[] };
function drawings(access: AccessReport[]) {
  const found: Drawing[] = [];
  const byListing = new Map<string, AccessReport[]>();
  for (const r of access) byListing.set(r.listing, [...(byListing.get(r.listing) ?? []), r]);
  for (const [listing, rows] of byListing) {
    let current: Drawing | undefined;
    for (const r of [...rows].sort((a, b) => a.at - b.at)) {
      if (r.stage === "drawing-open") {
        if (!current || current.close) found.push((current = { listing, open: r, winners: [] }));
      } else if (r.stage === "drawing-close") {
        if (current && !current.close) current.close = r;
      } else if (r.stage === "winners" && current && r.at - current.open.at < 10 * 864e5) current.winners.push(r);
    }
  }
  return found.sort((a, b) => a.open.at - b.open.at);
}

// Weekday and hour are stated only from 30 distinct reported hours.
const patternFloor = 30;
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
// "12 AM" is hour 0 and "12 PM" is hour 12.
const clockHour = (name: string) => (Number.parseInt(name, 10) % 12) + (name.endsWith("PM") ? 12 : 0);
function pattern(online: OnlineReport[], subject: string) {
  const hours = [
    ...new Map(online.filter((r) => stock(r) && r.timed).map((r) => [Math.floor(r.at / 36e5), r.at])).values(),
  ];
  if (hours.length < patternFloor) return;
  // Two values can share the lead. With three or more there is no lead to state.
  const top = (
    label: (t: number) => string,
    rank: (name: string) => number,
    one: string,
    more: string,
    unit: string,
  ) => {
    const counts = new Map<string, number>();
    for (const t of hours) counts.set(label(t), (counts.get(label(t)) ?? 0) + 1);
    const best = Math.max(...counts.values());
    const names = [...counts]
      .filter(([, n]) => n === best)
      .map(([name]) => name)
      .sort((a, b) => rank(a) - rank(b));
    if (names.length > 2) return;
    return (
      (names.length > 1 ? more + " were " : one + " was ") +
      names.join(" and ") +
      unit +
      " (" +
      best +
      (names.length > 1 ? " each)" : ")")
    );
  };
  const parts = [
    top(
      (t) => weekdayFormat.format(t),
      (name) => weekdays.indexOf(name),
      "the most common weekday",
      "the most common weekdays",
      "",
    ),
    top((t) => hourFormat.format(t), clockHour, "the most common hour", "the most common hours", " ET"),
  ].filter(present);
  if (!parts.length) return;
  return (
    "Across " + hours.length + " hours with a reported stock alert for " + subject + ", " + parts.join(" and ") + "."
  );
}

function alertFacts(s: Scope, subject: string, single: boolean) {
  const alerts = s.online.filter(stock);
  if (!alerts.length) return { count: undefined, latest: undefined };
  const days = uniqueDays(alerts.map((r) => r.at));
  const split = single
    ? []
    : storesOf(s.rows).flatMap((store) => {
        const keys = at(s.rows, store);
        const n = uniqueDays(alerts.filter((r) => keys.has(r.listing)).map((r) => r.at)).length;
        return n ? [retailers[store] + " on " + plural(n, "day")] : [];
      });
  const last = alerts.reduce((a, b) => (b.at > a.at ? b : a));
  const where = s.rows.find((l) => l.key === last.listing)!;
  return {
    count:
      days.length === 1
        ? "A stock alert for " + subject + " was reported on " + day(days[0]) + "."
        : "Stock alerts for " +
          subject +
          " were reported on " +
          days.length +
          " days " +
          between(days[0], days.at(-1)!) +
          (split.length > 1 ? ": " + list.format(split) : "") +
          ".",
    latest:
      days.length > 1
        ? "The latest reported stock alert for " +
          subject +
          " was " +
          moment(last) +
          (single ? "" : " at " + place(where)) +
          (last.cents ? ", priced at " + usd(last.cents) : "") +
          "."
        : undefined,
  };
}

function priceFacts(s: Scope, title: string, msrp: number | undefined) {
  return storesOf(s.rows).flatMap((store) => {
    const keys = at(s.rows, store);
    const priced = s.online.filter((r) => stock(r) && keys.has(r.listing) && r.cents).map((r) => r.cents!);
    if (!priced.length) return [];
    const low = Math.min(...priced),
      high = Math.max(...priced);
    const who = title + " at " + retailers[store];
    if (low === high)
      return [
        (priced.length === 1 ? "The one priced stock alert reported for " : "Every priced stock alert reported for ") +
          who +
          " showed " +
          usd(low) +
          (msrp ? ", " + against(low, msrp) : "") +
          ".",
      ];
    const fair = msrp ? priced.filter((c) => c <= msrp).length : 0;
    return [
      "Priced stock alerts reported for " +
        who +
        " ran " +
        span(low, high) +
        (msrp
          ? ", with " +
            (fair === 0 ? "none" : fair === priced.length ? "all" : fair) +
            " of the " +
            priced.length +
            " at or below the " +
            usd(msrp) +
            " US MSRP"
          : "") +
        ".",
    ];
  });
}

// Reports that named the retailer as the seller. Still not a checkout.
function directFacts(s: Scope, title: string) {
  return storesOf(s.rows).flatMap((store) => {
    const keys = at(s.rows, store);
    const direct = s.online.filter((r) => r.kind === "direct" && keys.has(r.listing));
    if (!direct.length) return [];
    const days = uniqueDays(direct.map((r) => r.at));
    const last = direct.reduce((a, b) => (b.at > a.at ? b : a));
    const price = last.cents ? ", priced at " + usd(last.cents) : "";
    const seller = retailers[store] + " itself as the seller of " + title;
    return [
      days.length === 1
        ? "A report named " + seller + " on " + moment(last) + price + "."
        : "Reports named " + seller + " on " + days.length + " days. The latest was " + moment(last) + price + ".",
    ];
  });
}

function preorderFact(s: Scope, subject: string, single: boolean) {
  const rows = s.online.filter((r) => r.kind === "preorder");
  if (!rows.length) return;
  const days = uniqueDays(rows.map((r) => r.at));
  const stores = storesOf(s.rows.filter((l) => rows.some((r) => r.listing === l.key)));
  return (
    "Preorder listings for " +
    subject +
    " were reported " +
    onDays(days) +
    (single ? "" : " at " + list.format(stores.map((x) => retailers[x]))) +
    "."
  );
}

function accessFacts(s: Scope, title: string) {
  const all = drawings(s.access);
  return storesOf(s.rows).flatMap((store) => {
    const keys = at(s.rows, store);
    const mine = all.filter((d) => keys.has(d.listing));
    const name = retailers[store];
    const opened = uniqueDays(mine.map((d) => d.open.at));
    const prices = mine.flatMap((d) => (d.open.cents ? [d.open.cents] : []));
    const notices = uniqueDays(mine.flatMap((d) => d.winners.map((w) => w.at)));
    const queues = uniqueDays(s.access.filter((r) => r.stage === "queue-open" && keys.has(r.listing)).map((r) => r.at));
    const invites = s.access.filter((r) => r.stage === "invitation" && keys.has(r.listing));
    const inviteDays = uniqueDays(invites.map((r) => r.at));
    const invitePrices = invites.flatMap((r) => (r.cents ? [r.cents] : []));
    return [
      opened.length > 0 &&
        "Reported " +
          name +
          " drawings for " +
          title +
          " opened for entries on " +
          (opened.length > 4 ? opened.length + " days " + between(opened[0], opened.at(-1)!) : dayList(opened)) +
          (prices.length ? ", priced at " + span(Math.min(...prices), Math.max(...prices)) : "") +
          ".",
      notices.length > 0 &&
        "Winner notices for " +
          name +
          " drawings for " +
          title +
          " were reported on " +
          (notices.length > 4 ? notices.length + " days " + between(notices[0], notices.at(-1)!) : dayList(notices)) +
          ".",
      queues.length > 0 &&
        "An online queue for " +
          title +
          " at " +
          name +
          " was reported on " +
          (queues.length > 4 ? queues.length + " days " + between(queues[0], queues.at(-1)!) : dayList(queues)) +
          ".",
      inviteDays.length > 0 &&
        name +
          " showed " +
          title +
          " as invitation-only in reports " +
          onDays(inviteDays) +
          (invitePrices.length ? ", priced at " + span(Math.min(...invitePrices), Math.max(...invitePrices)) : "") +
          ". A report doesn’t confirm that invitations went out.",
    ].filter(present);
  });
}

function localFacts(s: Scope, title: string) {
  return storesOf(s.rows).flatMap((store) => {
    const keys = at(s.rows, store);
    const mine = s.local.filter((r) => keys.has(r.listing));
    if (!mine.length) return [];
    const days = [...new Set(mine.map((r) => r.day))].sort().map(noon);
    const states = [...new Set(mine.flatMap((r) => (r.state ? [r.state] : [])))].sort();
    return [
      "Shoppers reported " +
        title +
        " on shelves at " +
        retailers[store] +
        " stores " +
        onDays(days) +
        (states.length ? ", including stores in " + list.format(states) : "") +
        ".",
    ];
  });
}

function quoteFacts(s: Scope, title: string, msrp: number | undefined) {
  return storesOf(s.rows).flatMap((store) => {
    const keys = at(s.rows, store);
    const mine = s.quotes.filter((r) => keys.has(r.listing));
    if (!mine.length) return [];
    const low = Math.min(...mine.map((r) => r.low)),
      high = Math.max(...mine.map((r) => r.high));
    const days = mine.map((r) => noon(r.day)).sort((a, b) => a - b);
    return [
      "Third-party sellers on " +
        retailers[store] +
        " asked " +
        span(low, high) +
        " for " +
        title +
        " in quotes reported " +
        between(days[0], days.at(-1)!) +
        "." +
        (msrp && low !== msrp ? " The lowest was " + against(low, msrp) + "." : ""),
    ];
  });
}

export type ReportRow = {
  key: string;
  at: number;
  day: string;
  times: string;
  listing: Listing;
  label: string;
  price: string;
};
const labels: Record<Kind | Stage, [string, string]> = {
  alert: ["Stock alert", "Stock alerts"],
  direct: ["Retailer-sold offer", "Retailer-sold offers"],
  preorder: ["Preorder listing", "Preorder listings"],
  "drawing-open": ["Drawing entries opened", "Drawing entries opened"],
  "drawing-close": ["Drawing entries closed", "Drawing entries closed"],
  winners: ["Winner notices", "Winner notices"],
  "queue-open": ["Queue opened", "Queue opened"],
  "queue-close": ["Queue ended", "Queue ended"],
  invitation: ["Invitation-only listing", "Invitation-only listing"],
  postponed: ["Sale postponed", "Sale postponed"],
  canceled: ["Sale canceled", "Sale canceled"],
};
// Newest first. Reports of one kind for one listing on one day share a row.
function latestRows(s: Scope, limit: number): ReportRow[] {
  const byKey = new Map(s.rows.map((l) => [l.key, l]));
  const groups = new Map<
    string,
    { type: Kind | Stage; items: { at: number; timed: boolean; cents: number | null }[] }
  >();
  const add = (listing: string, type: Kind | Stage, r: { at: number; timed: boolean; cents: number | null }) => {
    const id = listing + "|" + type + "|" + dayKey(r.at);
    const g = groups.get(id) ?? { type, items: [] };
    g.items.push(r);
    groups.set(id, g);
  };
  for (const r of s.online) add(r.listing, r.kind, r);
  for (const r of s.access) add(r.listing, r.stage, r);
  return [...groups]
    .map(([key, g]) => {
      const times = g.items.filter((r) => r.timed).map((r) => r.at);
      const first = Math.min(...g.items.map((r) => r.at)),
        last = Math.max(...g.items.map((r) => r.at));
      const prices = g.items.flatMap((r) => (r.cents ? [r.cents] : []));
      const lo = Math.min(...times),
        hi = Math.max(...times);
      const joined = times.length === 2 ? " and " : " to ";
      return {
        key,
        at: last,
        day: day(first),
        times: !times.length ? "" : lo === hi ? clock(lo) : clockFormat.format(lo) + joined + clock(hi),
        listing: byKey.get(key.split("|")[0])!,
        label: labels[g.type][g.items.length > 1 ? 1 : 0] + (g.items.length > 1 ? " (" + g.items.length + ")" : ""),
        price: prices.length ? span(Math.min(...prices), Math.max(...prices)) : "",
      };
    })
    .sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : 1))
    .slice(0, limit);
}

export type DrawingRow = {
  key: string;
  listing: Listing;
  opened: string;
  closed: string;
  winners: string;
  price: string;
};
function drawingRows(s: Scope, limit: number): DrawingRow[] {
  const byKey = new Map(s.rows.map((l) => [l.key, l]));
  return drawings(s.access)
    .reverse()
    .slice(0, limit)
    .map((d) => ({
      key: d.listing + "|" + d.open.at,
      listing: byKey.get(d.listing)!,
      opened: moment(d.open),
      closed: d.close ? moment(d.close) : "",
      winners: d.winners.length ? dayList(uniqueDays(d.winners.map((w) => w.at))) : "",
      price: d.open.cents ? usd(d.open.cents) : "",
    }));
}

export type RankRow = { listing: Listing; days: number; latest: string; price: string };
function ranking(s: Scope, limit: number, pick = stock): RankRow[] {
  return s.rows
    .flatMap((listing) => {
      const mine = s.online.filter((r) => pick(r) && r.listing === listing.key);
      if (!mine.length) return [];
      const prices = mine.flatMap((r) => (r.cents ? [r.cents] : []));
      return [
        {
          listing,
          days: uniqueDays(mine.map((r) => r.at)).length,
          last: Math.max(...mine.map((r) => r.at)),
          price: prices.length ? span(Math.min(...prices), Math.max(...prices)) : "",
        },
      ];
    })
    .sort((a, b) => b.days - a.days || b.last - a.last || (a.listing.key < b.listing.key ? -1 : 1))
    .slice(0, limit)
    .map((r) => ({ listing: r.listing, days: r.days, latest: day(r.last), price: r.price }));
}

export type ReportView = {
  subject: string;
  facts: string[];
  answers: Answer[];
  rows: ReportRow[];
  drawings: DrawingRow[];
  ranking: RankRow[];
};
const span2026 = "from September to December 2026";

// A product page, or the product at one retailer. A retailer page without
// a monitored listing has no reports of its own and repeats nothing.
export function productReports(
  input: { product: Listing["product"]; store?: Retailer; rows: Listing[] },
  source: ReportData = reports,
): ReportView {
  const { product, store } = input;
  const monitored = !!store && input.rows.some((l) => l.store === store);
  const title = product.title;
  if (store && !monitored) return { subject: title, facts: [], answers: [], rows: [], drawings: [], ranking: [] };
  const rows = monitored ? input.rows.filter((l) => l.store === store) : input.rows;
  const s = select(rows, source);
  const subject = title + (monitored ? " at " + retailers[store!] : "");
  const msrp = productMsrp(product.id);
  const { count, latest } = alertFacts(s, subject, monitored);
  const prices = priceFacts(s, title, msrp);
  const access = accessFacts(s, title);
  const timing = pattern(s.online, subject);
  const facts = [
    count,
    latest,
    ...directFacts(s, title),
    ...prices,
    timing,
    ...access,
    preorderFact(s, subject, monitored),
    ...localFacts(s, title),
    ...quoteFacts(s, title, msrp),
  ].filter(present);
  const drawn = access.filter((f) => f.startsWith("Reported ") || f.startsWith("Winner notices"));
  const answers = [
    count && {
      q: "How often was " + subject + " reported in stock " + span2026 + "?",
      a: [count, latest].filter(present).join(" "),
    },
    prices.length > 0 && {
      q: "What did " + subject + " cost in reported stock alerts?",
      a: prices.slice(0, 2).join(" "),
    },
    drawn.length > 0 && {
      q: "When were drawings for " + subject + " reported?",
      a: drawn.slice(0, 2).join(" "),
    },
    timing && {
      q: "What day and time was " + subject + " most often reported in stock?",
      a: timing,
    },
  ].filter(present);
  return {
    subject,
    facts,
    answers: facts.length < 2 ? [] : answers,
    rows: latestRows(s, 8),
    drawings: [],
    ranking: [],
  };
}

function drawnFacts(s: Scope, subject: string) {
  const all = drawings(s.access);
  const stores = storesOf(s.rows);
  return stores.flatMap((store) => {
    const keys = at(s.rows, store);
    const mine = all.filter((d) => keys.has(d.listing));
    if (!mine.length) return [];
    const opened = uniqueDays(mine.map((d) => d.open.at));
    const last = mine.at(-1)!;
    return [
      "Reported " +
        (stores.length > 1 ? retailers[store] + " " : "") +
        "drawings for " +
        subject +
        " covered " +
        plural(new Set(mine.map((d) => d.listing)).size, "listing") +
        ", with entries opening " +
        onDays(opened) +
        ", most recently " +
        moment(last.open) +
        " for " +
        s.rows.find((l) => l.key === last.listing)!.product.title +
        ".",
    ];
  });
}
function queueFact(s: Scope, subject: string) {
  const days = uniqueDays(s.access.filter((r) => r.stage === "queue-open").map((r) => r.at));
  return days.length ? "Online queues for " + subject + " were reported " + onDays(days) + "." : undefined;
}
const hours = (ms: number) => {
  const n = Math.round(ms / 36e5);
  return n < 48 ? plural(Math.max(1, n), "hour") : plural(Math.round(n / 24), "day");
};
// From the reported opening to the deadline. A report can trail the real opening.
function windowFacts(s: Scope) {
  const all = drawings(s.access);
  return storesOf(s.rows).flatMap((store) => {
    const keys = at(s.rows, store);
    const gaps = all
      .filter((d) => keys.has(d.listing) && d.close && d.open.timed && d.close.timed)
      .map((d) => d.close!.at - d.open.at)
      .filter((ms) => ms > 0);
    if (gaps.length < 3) return [];
    const low = hours(Math.min(...gaps)),
      high = hours(Math.max(...gaps));
    return [
      "Across " +
        gaps.length +
        " reported " +
        retailers[store] +
        " drawings with both times, the deadline came " +
        (low === high ? low : low + " to " + high) +
        " after the reported opening.",
    ];
  });
}
function winnerFacts(s: Scope) {
  const all = drawings(s.access);
  return storesOf(s.rows).flatMap((store) => {
    const keys = at(s.rows, store);
    const days = uniqueDays(all.filter((d) => keys.has(d.listing)).flatMap((d) => d.winners.map((w) => w.at)));
    return days.length
      ? ["Winner notices for " + retailers[store] + " drawings were reported " + onDays(days) + "."]
      : [];
  });
}

// The drawing guide: reported openings, deadlines and winner notices only.
export function drawingReports(input: { subject: string; rows: Listing[] }, source: ReportData = reports): ReportView {
  const s = select(input.rows, source);
  const drawn = drawnFacts(s, input.subject);
  const windows = windowFacts(s);
  const winners = winnerFacts(s);
  const facts = [...drawn, ...windows, ...winners, queueFact(s, input.subject)].filter(present);
  const answers = [
    drawn.length > 0 && {
      q: "When were drawings for " + input.subject + " reported " + span2026 + "?",
      a: drawn.slice(0, 2).join(" "),
    },
    windows.length > 0 && {
      q: "How long did reported drawings for " + input.subject + " stay open?",
      a: windows.slice(0, 2).join(" "),
    },
  ].filter(present);
  return {
    subject: input.subject,
    facts,
    answers: facts.length < 2 ? [] : answers,
    rows: [],
    drawings: drawingRows(s, 12),
    ranking: [],
  };
}

// The preorder guide: where preorder listings were reported, by retailer.
export function preorderReports(input: { subject: string; rows: Listing[] }, source: ReportData = reports): ReportView {
  const s = select(input.rows, source);
  const preorder = (r: OnlineReport) => r.kind === "preorder";
  const facts = storesOf(input.rows).flatMap((store) => {
    const keys = at(input.rows, store);
    const mine = s.online.filter((r) => preorder(r) && keys.has(r.listing));
    if (!mine.length) return [];
    const prices = mine.flatMap((r) => (r.cents ? [r.cents] : []));
    return [
      "Preorder listings at " +
        retailers[store] +
        " were reported for " +
        plural(new Set(mine.map((r) => r.listing)).size, "monitored listing") +
        " " +
        onDays(uniqueDays(mine.map((r) => r.at))) +
        (prices.length ? ", priced at " + span(Math.min(...prices), Math.max(...prices)) : "") +
        ".",
    ];
  });
  return {
    subject: input.subject,
    facts,
    answers:
      facts.length < 2
        ? []
        : [
            {
              q: "Which retailers had reported Pokémon card preorders " + span2026 + "?",
              a: facts.slice(0, 2).join(" "),
            },
          ],
    rows: [],
    drawings: [],
    ranking: ranking(s, 10, preorder),
  };
}

// A retailer, series, format or comparison page: totals, the listings
// reported most often and the reported drawings.
export function groupReports(input: { subject: string; rows: Listing[] }, source: ReportData = reports): ReportView {
  const { subject, rows } = input;
  const s = select(rows, source);
  const alerts = s.online.filter(stock);
  const ranked = ranking(s, 10);
  const days = uniqueDays(alerts.map((r) => r.at));
  const total =
    days.length > 0
      ? "Stock alerts were reported for " +
        new Set(alerts.map((r) => r.listing)).size +
        " of " +
        plural(rows.length, "monitored listing") +
        " for " +
        subject +
        " " +
        onDays(days) +
        "."
      : undefined;
  const most =
    ranked.length > 1
      ? "Most often reported in stock among " +
        subject +
        ": " +
        list.format(ranked.slice(0, 3).map((r) => named(r.listing) + " (" + plural(r.days, "day") + ")")) +
        "."
      : undefined;
  const timing = pattern(s.online, subject);
  const drawn = drawnFacts(s, subject);
  const queue = queueFact(s, subject);
  const preorders = s.online.filter((r) => r.kind === "preorder");
  const preorderDays = uniqueDays(preorders.map((r) => r.at));
  const preorder =
    preorderDays.length > 0
      ? "Preorder listings for " +
        subject +
        " were reported for " +
        plural(new Set(preorders.map((r) => r.listing)).size, "listing") +
        " " +
        onDays(preorderDays) +
        "."
      : undefined;
  const facts = [total, most, timing, ...drawn, queue, preorder].filter(present);
  const answers = [
    most && {
      q: "Which " + subject + " were reported in stock most often " + span2026 + "?",
      a: most,
    },
    timing && {
      q: "What day and time were " + subject + " most often reported in stock?",
      a: timing,
    },
    drawn.length > 0 && {
      q: "When were drawings for " + subject + " reported?",
      a: drawn.slice(0, 2).join(" "),
    },
  ].filter(present);
  return {
    subject,
    facts,
    answers: facts.length < 2 ? [] : answers,
    rows: [],
    drawings: drawingRows(s, 10),
    ranking: ranked,
  };
}
