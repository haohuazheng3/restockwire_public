/**
 * The member dashboards' restock modules (owner, 2026-12-31): for each retailer a member watches, when its restocks
 * land, how long one lasts and what to have ready. Pokémon, PS5 and graphics cards feed the same shapes from their
 * own records; this file is the arithmetic, with nothing board-specific and nothing read from a database.
 *
 * What keeps the numbers honest:
 *  - a restock is a listing read as not for sale and then as for sale; a listing's first reading is never one;
 *  - how long one lasted is known only when readings close together bracket its end. A history that keeps one row
 *    per change cannot show that: its lengths would mostly restate how far apart two readings were, so restocks
 *    taken from such a history carry no length;
 *  - a retailer with nothing on record gets no row and no sentence;
 *  - a busiest hour needs PATTERN marks, a typical length needs LASTS timed restocks;
 *  - weekdays are drawn only once the record spans WEEKS days, so that every weekday has come round twice.
 */
import { hourLabel } from "@/lib/restockTimes";

export const ZONE = "America/New_York";
export const PATTERN = 5;
export const LASTS = 3;
export const WEEKS = 14;
/** The upper edges of the first three length bands, in seconds: under a minute, 1–5 min, 5–60 min, then longer. */
export const BANDS = [60, 300, 3600] as const;
export const BAND_LABELS = ["under 1 min", "1–5 min", "5–60 min", "over 1 h"] as const;

/** One restock at a retailer. */
export interface Mark {
  /** The row it belongs to: a retailer, or a retailer and a way to buy ("target:pickup"). */
  shop: string;
  /** When stock was first read (ms). */
  at: number;
  /** When the first reading without stock followed (ms). Absent while that is not known. */
  end?: number;
  /** A public report from before our own record: drawn apart, never timed, never counted as ours. */
  reported?: boolean;
}

/** One row of a history that keeps a row per change of state or price, and repeats a row after a break in the readings. */
export interface Change {
  key: string;
  route: string;
  store: string;
  observed: number;
  state: string;
  price: number | null;
}

/**
 * The restocks in such a history. `keep` says which ones count for this member (their consoles, retailers, price
 * limit); `shopOf` names the row a restock belongs to.
 */
export function restocksFrom<R extends Change>(
  rows: R[],
  positive: (state: R["state"]) => boolean,
  keep: (r: R) => boolean,
  shopOf: (r: R) => string | undefined,
): Mark[] {
  const lines = new Map<string, R[]>();
  for (const r of rows) {
    const id = r.key + "|" + r.route + "|" + r.store;
    const line = lines.get(id);
    if (line) line.push(r);
    else lines.set(id, [r]);
  }
  const marks: Mark[] = [];
  for (const line of lines.values()) {
    line.sort((a, b) => a.observed - b.observed);
    for (let i = 1; i < line.length; i++) {
      const cur = line[i];
      if (!positive(cur.state) || positive(line[i - 1].state) || cur.observed === line[i - 1].observed || !keep(cur))
        continue;
      const shop = shopOf(cur);
      if (!shop) continue;
      marks.push({ shop, at: cur.observed });
    }
  }
  return marks.sort((a, b) => b.at - a.at);
}

/** What one retailer's row draws. Hours and weekdays are Eastern; Sunday is day 0. */
export interface ShopShape {
  shop: string;
  name: string;
  /** Restocks on our own record, and public reports from before it. */
  own: number;
  reported: number;
  byHour: number[];
  reportedByHour: number[];
  byDay: number[];
  reportedByDay: number[];
  /** The busiest hour and weekday, named only with PATTERN marks; ours alone once ours are enough. The weekday also needs WEEKS days of record. */
  peak: number | null;
  peakDay: number | null;
  /** The latest restock on our own record (ms). */
  last: number | null;
  /** The timed restocks: how many, their median length and how many ended inside each band. */
  lasts: { n: number; medianSec: number; bands: number[] } | null;
}

const clock = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "2-digit", hourCycle: "h23", weekday: "short" });
const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** The Eastern hour (0–23) and weekday (Sunday 0) of a moment. */
export function easternOf(ms: number): { hour: number; day: number } {
  const parts = clock.formatToParts(new Date(ms));
  return {
    hour: Number(parts.find((p) => p.type === "hour")!.value) % 24,
    day: WEEK.indexOf(parts.find((p) => p.type === "weekday")!.value),
  };
}
const top = (counts: number[]) => counts.indexOf(Math.max(...counts));

/** One shape per retailer that has anything on record, busiest first. `names` also decides which rows exist. */
export function shapes(marks: Mark[], names: Record<string, string>): ShopShape[] {
  const by = new Map<string, Mark[]>();
  for (const m of marks) {
    if (!(m.shop in names) || !Number.isFinite(m.at)) continue;
    const list = by.get(m.shop);
    if (list) list.push(m);
    else by.set(m.shop, [m]);
  }
  return [...by]
    .map(([shop, list]): ShopShape => {
      const zero = (n: number) => Array<number>(n).fill(0);
      const byHour = zero(24),
        reportedByHour = zero(24),
        byDay = zero(7),
        reportedByDay = zero(7);
      const lengths: number[] = [];
      let own = 0,
        reported = 0,
        last: number | null = null,
        from = Infinity,
        to = -Infinity;
      for (const m of list) {
        const { hour, day } = easternOf(m.at);
        from = Math.min(from, m.at);
        to = Math.max(to, m.at);
        if (m.reported) {
          reported++;
          reportedByHour[hour]++;
          reportedByDay[day]++;
          continue;
        }
        own++;
        byHour[hour]++;
        byDay[day]++;
        if (last === null || m.at > last) last = m.at;
        if (m.end !== undefined && m.end > m.at) lengths.push((m.end - m.at) / 1000);
      }
      const both = own < PATTERN;
      const enough = (both ? own + reported : own) >= PATTERN;
      const hours = both ? byHour.map((n, h) => n + reportedByHour[h]) : byHour;
      const days = both ? byDay.map((n, d) => n + reportedByDay[d]) : byDay;
      lengths.sort((a, b) => a - b);
      const mid = lengths.length >> 1;
      return {
        shop,
        name: names[shop],
        own,
        reported,
        byHour,
        reportedByHour,
        byDay,
        reportedByDay,
        peak: enough ? top(hours) : null,
        peakDay: enough && to - from >= WEEKS * 86400000 ? top(days) : null,
        last,
        lasts:
          lengths.length >= LASTS
            ? {
                n: lengths.length,
                medianSec: Math.round(lengths.length % 2 ? lengths[mid] : (lengths[mid - 1] + lengths[mid]) / 2),
                bands: [
                  lengths.filter((s) => s < BANDS[0]).length,
                  lengths.filter((s) => s >= BANDS[0] && s < BANDS[1]).length,
                  lengths.filter((s) => s >= BANDS[1] && s < BANDS[2]).length,
                  lengths.filter((s) => s >= BANDS[2]).length,
                ],
              }
            : null,
      };
    })
    .sort((a, b) => b.own + b.reported - (a.own + a.reported) || a.name.localeCompare(b.name));
}

/** A length in the unit a person would say it in: <1 min, 4 min, 9 h, 3 d. Never in seconds. */
export function spanOf(sec: number): { value: number | string; unit: "min" | "h" | "d" } {
  if (sec < 60) return { value: "<1", unit: "min" };
  if (sec < 5400) return { value: Math.round(sec / 60), unit: "min" };
  if (sec < 129600) return { value: Math.round(sec / 3600), unit: "h" };
  return { value: Math.round(sec / 86400), unit: "d" };
}
export const spanText = (sec: number) => {
  const s = spanOf(sec);
  return s.value + " " + s.unit;
};
/** "7 AM". */
export const hourText = (h: number) => hourLabel(h);
const dayFormat = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, month: "short", day: "numeric" });
/** "Dec 30", Eastern. */
export const dayText = (ms: number) => dayFormat.format(ms);

export interface Step {
  title: string;
  hint?: string;
}
/** What to have ready at one retailer, and where its full guide is. */
export interface Guide {
  shop: string;
  name: string;
  steps: Step[];
  href?: string;
}
/** Everything the three modules draw for one member. */
export interface Insights {
  /** When the record was read (ms): the hour the charts mark as now. */
  at: number;
  shapes: ShopShape[];
  guides: Guide[];
  /** When the record our own restocks come from begins (ms). */
  since: number | null;
  /** The days the public reports cover, when any are drawn: "Sep 27 – Dec 21". */
  reports?: string;
}
