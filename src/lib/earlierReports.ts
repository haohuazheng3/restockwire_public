/**
 * Earlier dated reports of stock, as scripts/ops/restock-reports-import.ts wrote them. They come from outside
 * RestockWire's own checks, so a page shows them as reports and never counts one as a restock on its record.
 * Pure: the caller hands in the JSON, so a test can hand in its own.
 */
export type Packed = {
  from: string;
  to: string;
  keys: string[];
  /** [listing, unix seconds, kind, cents or null, flags: 1 = the time was recorded, 2 = counts in time-of-day figures] */
  online: (number | null)[][];
  /** store id → [name, city, state] */
  stores: Record<string, string[]>;
  /** [listing, local day, store id, 0 pickup / 1 on the shelf, units or 0] */
  local: (number | string)[][];
};
export const reportKinds = ["alert", "direct", "preorder", "queue"] as const;
export type ReportKind = (typeof reportKinds)[number];
export type OnlineReport = {
  key: string;
  shop: string;
  /** Milliseconds. Noon Central of the day when the time was not recorded. */
  at: number;
  /** The Eastern day, YYYY-MM-DD. */
  day: string;
  kind: ReportKind;
  cents: number | null;
  timed: boolean;
  /** Part of the Eastern day, 0 to 5, when the report counts in time-of-day figures. */
  block: number | null;
};
export type StoreReport = {
  key: string;
  shop: string;
  day: string;
  store: string;
  name: string;
  city: string;
  state: string;
  pickup: boolean;
  units: number;
};
export const REPORT_BLOCKS = ["12–4 AM", "4–8 AM", "8 AM–12 PM", "12–4 PM", "4–8 PM", "8 PM–12 AM"] as const;
const eastern = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
});
export function unpack(d: Packed) {
  const online: OnlineReport[] = d.online.map(([k, at, kind, cents, flags]) => {
    const ms = at! * 1000;
    const p = Object.fromEntries(eastern.formatToParts(ms).map((x) => [x.type, x.value]));
    const key = d.keys[k!];
    return {
      key,
      shop: key.slice(0, key.indexOf(":")),
      at: ms,
      day: p.year + "-" + p.month + "-" + p.day,
      kind: reportKinds[kind!],
      cents,
      timed: !!(flags! & 1),
      block: flags! & 2 ? Math.floor(Number(p.hour) / 4) : null,
    };
  });
  const local: StoreReport[] = d.local.map(([k, day, store, kind, units]) => {
    const [name, city, state] = d.stores[store as string];
    const key = d.keys[k as number];
    return {
      key,
      shop: key.slice(0, key.indexOf(":")),
      day: day as string,
      store: store as string,
      name,
      city,
      state,
      pickup: kind === 0,
      units: units as number,
    };
  });
  return { from: d.from, to: d.to, online, local };
}
export type Archive = ReturnType<typeof unpack>;

const dayText = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const dayYear = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
const minute = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
/** "Dec 24" for a YYYY-MM-DD day. */
export const reportDay = (day: string, year = false) =>
  (year ? dayYear : dayText).format(Date.parse(day + "T12:00:00Z"));
/** "Dec 24, 3:15 PM ET", or the day alone when the time was not recorded. */
export const reportTime = (o: OnlineReport) => (o.timed ? minute.format(o.at) + " ET" : reportDay(o.day));
/** "Oct 31 – Dec 24, 2026" */
export const reportSpan = (from: string, to: string) =>
  from === to
    ? reportDay(to, true)
    : reportDay(from, from.slice(0, 4) !== to.slice(0, 4)) + " – " + reportDay(to, true);

export type Summary = ReturnType<typeof summarize>;
/** What a page says about the reports in its scope. Stock reports are the alerts and the direct readings. */
export function summarize(online: OnlineReport[], local: StoreReport[]) {
  const stock = online.filter((o) => o.kind === "alert" || o.kind === "direct");
  const days = new Set([...online.map((o) => o.day), ...local.map((l) => l.day)]);
  const sorted = [...days].sort();
  const byBlock = REPORT_BLOCKS.map(() => 0);
  for (const o of stock) if (o.block !== null) byBlock[o.block]++;
  const most = Math.max(...byBlock);
  const priced = stock.flatMap((o) => (o.cents ? [o.cents] : []));
  return {
    n: online.length + local.length,
    online: online.length,
    stock: stock.length,
    preorders: online.filter((o) => o.kind === "preorder").length,
    queues: online.filter((o) => o.kind === "queue").length,
    local: local.length,
    days: days.size,
    first: sorted[0] as string | undefined,
    last: sorted[sorted.length - 1] as string | undefined,
    byBlock,
    /** The part of the day with the most timed stock reports. None when fewer than five were timed. */
    peak: byBlock.reduce((a, b) => a + b, 0) >= 5 ? byBlock.indexOf(most) : null,
    low: priced.length ? Math.min(...priced) : 0,
    high: priced.length ? Math.max(...priced) : 0,
    stores: new Set(local.map((l) => l.store)).size,
    states: new Set(local.map((l) => l.state)).size,
  };
}
export type Group = { id: string; n: number; days: number; last: string };
/** Reports counted by a label of the caller's, most reports first. A row without a label is left out. */
export function groupBy<T extends { day: string }>(rows: readonly T[], idOf: (row: T) => string | undefined): Group[] {
  const groups = new Map<string, { n: number; days: Set<string>; last: string }>();
  for (const row of rows) {
    const id = idOf(row);
    if (!id) continue;
    const g = groups.get(id) ?? { n: 0, days: new Set<string>(), last: "" };
    g.n++;
    g.days.add(row.day);
    if (row.day > g.last) g.last = row.day;
    groups.set(id, g);
  }
  return [...groups]
    .map(([id, g]) => ({ id, n: g.n, days: g.days.size, last: g.last }))
    .sort((a, b) => b.n - a.n || (a.last < b.last ? 1 : a.last > b.last ? -1 : a.id.localeCompare(b.id)));
}
/** How a row names its report. Past tense or a noun: a report row never reads like a current state. */
export const kindLabel: Record<ReportKind, string> = {
  alert: "Stock alert",
  direct: "Reported in stock",
  preorder: "Preorder",
  queue: "Queue",
};
/** One sentence for an answer, a FAQ or llms.txt. Empty when the scope has no report. */
export function reportSentence(s: Summary, subject: string, where = "") {
  if (!s.n || !s.first || !s.last) return "";
  const parts = [
    s.stock && s.stock.toLocaleString("en-US") + " online stock " + (s.stock === 1 ? "report" : "reports"),
    s.preorders && s.preorders.toLocaleString("en-US") + " preorder " + (s.preorders === 1 ? "report" : "reports"),
    s.queues && s.queues + " queue " + (s.queues === 1 ? "report" : "reports"),
    s.local &&
      s.local.toLocaleString("en-US") +
        " store " +
        (s.local === 1 ? "report" : "reports") +
        " at " +
        (s.stores === 1 ? "1 store" : s.stores.toLocaleString("en-US") + " stores"),
  ].filter(Boolean) as string[];
  const listed = parts.length < 2 ? parts.join("") : parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1];
  return (
    "Earlier reports for " +
    subject +
    where +
    ", " +
    reportSpan(s.first, s.last) +
    ": " +
    listed +
    " on " +
    (s.days === 1 ? "1 day" : s.days + " days") +
    ". They were gathered outside RestockWire’s own checks and none counts as a restock on its record."
  );
}
/** How a row names a store report. */
export const storeLabel = (l: StoreReport) =>
  l.pickup
    ? "Pickup reported"
    : l.units
      ? l.units + (l.units === 1 ? " unit" : " units") + " reported"
      : "Stock reported";
