import type { Listing } from "./catalog";
import { drawingUrl, queueUrl, walmartEventUrl, walmartListing, type RetailEvent } from "./events";
import { matchesListingTitle } from "./signals";
import { parsePrice } from "./options";

const day = 86_400_000;
const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const regions = {
  PST: ["America/Los_Angeles", 8],
  PDT: ["America/Los_Angeles", 7],
  MST: ["America/Denver", 7],
  MDT: ["America/Denver", 6],
  CST: ["America/Chicago", 6],
  CDT: ["America/Chicago", 5],
  EST: ["America/New_York", 5],
  EDT: ["America/New_York", 4],
} as const;

// Walmart publishes a local wall time with a US zone abbreviation and no year.
// Interpret it near this check, including Dec → Jan, and reject DST conflicts.
function entryTime(date: string, clock: string, zone: string, now: number, modifiedAt: number) {
  if (!Object.hasOwn(regions, zone)) return null;
  const [timeZone, offset] = regions[zone as keyof typeof regions];
  const clockParts = /^(1[0-2]|0?[1-9]):([0-5]\d)\s*(am|pm)$/i.exec(clock);
  if (!clockParts) return null;
  const hour = (Number(clockParts[1]) % 12) + (clockParts[3].toLowerCase() === "pm" ? 12 : 0);
  const minute = Number(clockParts[2]);
  const local = new Date(now - offset * 3_600_000);
  const exact = /^([A-Z][a-z]{2}) (\d{1,2})$/.exec(date);
  let month: number, dom: number;
  if (exact) {
    month = months.indexOf(exact[1]);
    dom = Number(exact[2]);
    if (month < 0) return null;
  } else {
    // The public CDN can serve a page rendered on a previous day.
    const rendered = new Date(modifiedAt - offset * 3_600_000);
    if (
      !/^(today|tomorrow)$/i.test(date) ||
      !Number.isFinite(modifiedAt) ||
      modifiedAt > now + 60_000 ||
      rendered.toISOString().slice(0, 10) !== local.toISOString().slice(0, 10)
    )
      return null;
    const target = new Date(local.getTime() + (date.toLowerCase() === "today" ? 0 : day));
    month = target.getUTCMonth();
    dom = target.getUTCDate();
  }
  const zoneName = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" });
  for (const year of [local.getUTCFullYear(), local.getUTCFullYear() + 1]) {
    const time: number = Date.UTC(year, month, dom, hour, minute);
    if (new Date(time).getUTCMonth() !== month) continue;
    const utc = time + offset * 3_600_000;
    if (utc < now - day || utc > now + 31 * day) continue;
    if (zoneName.formatToParts(utc).some((p) => p.type === "timeZoneName" && p.value === zone)) return utc;
  }
  return null;
}

type Fields = Record<string, unknown>;
const isObject = (v: unknown): v is Fields => !!v && typeof v === "object" && !Array.isArray(v);
const rows = (v: unknown) => (Array.isArray(v) ? v.filter(isObject) : []);
function field(v: unknown, ...keys: string[]): unknown {
  for (const key of keys) v = isObject(v) ? v[key] : undefined;
  return v;
}

function exactEdition(item: Fields, listing: Listing, sku: string) {
  if (item.id !== sku || typeof item.name !== "string" || typeof item.canonicalUrl !== "string") return false;
  const link = URL.parse(item.canonicalUrl, drawingUrl);
  if (
    !link ||
    link.origin !== "https://www.walmart.com" ||
    link.username ||
    link.password ||
    !link.pathname.startsWith("/ip/") ||
    !link.pathname.endsWith("/" + sku)
  )
    return false;
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replaceAll("é", "e")
      .replace(/[^a-z0-9]/g, "");
  const t = norm(item.name);
  if (!t.includes("pokemon") || !matchesListingTitle(listing, item.name)) return false;
  if (/multipack|packof[2-9]|caseof|[2-9]count|japanese|korean|pokemoncenter|lotof|[2-9]boxes|[2-9]tins/.test(t))
    return false;
  // "Display" is the product itself only for a sealed 36-pack Booster Display Box.
  if (t.includes("display") && listing.product.name !== "Booster Display Box") return false;
  // A 30th Celebration tin holds five packs and an Ascended Heroes tin four: any other count is another offer.
  const otherCount = listing.product.id === "ascended-heroes-tin" ? /[2356789]pack/ : /[2346789]pack/;
  if (listing.product.name === "Tin" && (/minitin|tinbundle/.test(t) || otherCount.test(t))) return false;
  if (listing.product.name === "Mini Tin" && /[3-9]pack|tinbundle/.test(t)) return false;
  if (sku === "20887353294" && !(t.includes("day") && t.includes("night") && /1atrandom/.test(t))) return false;
  if (sku === "20874702667" && !(t.includes("sylveon") && t.includes("greninja") && /1boxatrandom/.test(t))) return false;
  return !t.includes("boosterbundle") || !t.includes("elitetrainerbox");
}

function officialOffer(item: Fields) {
  const sku = item.usItemId;
  if (
    typeof sku !== "string" ||
    item.isDE !== true ||
    item.isSponsoredFlag === true ||
    item.sellerName !== "Walmart.com" ||
    (item.sellerId != null && item.sellerId !== "F55CDC31AB754BB68FE0B39041159D63") ||
    typeof item.price !== "number"
  )
    return;
  const listing = walmartListing(sku);
  const price = parsePrice(String(item.price));
  if (listing && price && exactEdition(item, listing, sku)) return { sku, listing: listing.key, price };
}

function collect(results: Map<string, RetailEvent | null>, event: RetailEvent) {
  const prev = results.get(event.listing);
  if (prev === null) return;
  if (
    prev &&
    (prev.price !== event.price ||
      prev.startsAt !== event.startsAt ||
      prev.endsAt !== event.endsAt ||
      prev.url !== event.url)
  )
    results.set(event.listing, null);
  else results.set(event.listing, event);
}

function entryWindow(badge: Fields, active: boolean, now: number, modifiedAt: number) {
  if (
    badge.key !== "DRAW_ELIGIBLE" ||
    typeof badge.text !== "string" ||
    (badge.slaText != null && typeof badge.slaText !== "string")
  )
    return;
  // Read the whole visible badge, regardless of where Walmart splits the
  // label, "today" and the clock between the two fields.
  const text = (badge.text + " " + (badge.slaText ?? "")).replace(/\s+/g, " ").trim();
  const labelParts = /^(drawing entry window|drawing ends):? (.+)$/i.exec(text);
  if (!labelParts) return;
  const label = labelParts[1].toLowerCase();
  const value = labelParts[2];
  if (label === "drawing entry window") {
    const parts = /^([^,]+), ([\d:]+ ?[ap]m) [-–] ([\d:]+ ?[ap]m) ([A-Z]{3})$/i.exec(value);
    if (!parts) return;
    const startsAt = entryTime(parts[1], parts[2], parts[4].toUpperCase(), now, modifiedAt);
    const endsAt = entryTime(parts[1], parts[3], parts[4].toUpperCase(), now, modifiedAt);
    if (startsAt && endsAt && startsAt < endsAt && endsAt > now) return { startsAt, endsAt };
  } else if (active && label === "drawing ends") {
    const parts = /^([^,]+), ([\d:]+ ?[ap]m) ([A-Z]{3})$/i.exec(value);
    if (!parts) return;
    const endsAt = entryTime(parts[1], parts[2], parts[3].toUpperCase(), now, modifiedAt);
    if (endsAt && endsAt > now && endsAt <= now + day) return { startsAt: null, endsAt };
  }
}

function directory(html: string) {
  const raw = /<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html)?.[1];
  if (!raw) throw new Error("Missing Walmart calendar data");
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("Invalid Walmart calendar data");
  }
  return rows(field(data, "props", "pageProps", "initialData", "contentLayout", "modules"));
}

export type CalendarSnapshot = {
  kind: "drawing" | "queue";
  start: number;
  ms: number;
  status: number;
  modifiedAt: number;
  age: number | null;
  body: Uint8Array;
  error?: string;
  matched: string[];
  diagnostics: string[];
  boundaries: number[];
};
export type CalendarContext = {
  previous?: RetailEvent[];
  closed?: Set<string>;
  boundaries?: Set<number>;
  diagnostics?: string[];
  capture?: (record: CalendarSnapshot) => void;
};
const itemId = (item: Fields) =>
  typeof item.usItemId === "string" && /^\d{8,14}$/.test(item.usItemId) ? item.usItemId : "unknown";
function trackWindow(ctx: CalendarContext, window: { startsAt: number | null; endsAt: number }) {
  if (window.startsAt) ctx.boundaries?.add(window.startsAt);
  ctx.boundaries?.add(window.endsAt);
}

// An anonymous Active card can have only "Drawing ends today". Validate that
// clock against the previous absolute slot, for the *same* seller, SKU, edition
// and price. Neither a missing button nor the CDN render date is a sale signal.
function matchesAnnouncedWindow(
  previous: RetailEvent[],
  listing: string,
  url: string,
  price: number,
  badge: Fields,
  now: number,
) {
  const current = entryWindow(badge, true, now, now);
  if (!current) return;
  return previous.find(
    (e) =>
      e.kind === "drawing" &&
      e.listing === listing &&
      e.url === url &&
      e.price === price &&
      e.startsAt !== null &&
      e.startsAt <= now &&
      e.endsAt === current.endsAt &&
      (current.startsAt === null || current.startsAt === e.startsAt),
  );
}

// A drawing card can say IN_STOCK even after entries close.
export function parseWalmartDrawings(
  html: string,
  now: number,
  modifiedAt = NaN,
  ctx: CalendarContext = {},
): RetailEvent[] {
  const modules = directory(html);
  const results = new Map<string, RetailEvent | null>();
  let recognized = false;
  for (const moduleRow of modules) {
    const title = String(field(moduleRow, "configs", "title"))
      .trim()
      .toLowerCase();
    if (
      moduleRow.type !== "PrismItemCarousel" ||
      // Between drawings the page holds one list only, titled "More closed drawings" (seen 2026-12-29
      // from 6 pm ET on): without it every read failed as an unknown page until the next drawing was listed.
      !/^(?:(?:upcoming|active|(?:more )?closed|cancelled|canceled) drawings|enter more current drawings)$/.test(title)
    )
      continue;
    recognized = true;
    const closed = /^(?:more )?(closed|cancel)/.test(title);
    const active = /^(active|enter more current)/.test(title);
    const products = field(moduleRow, "configs", "productsConfig", "products");
    ctx.diagnostics?.push(title + ":" + rows(products).length);
    if (closed) {
      for (const item of rows(products)) {
        const id = itemId(item);
        if (item.id === id) ctx.closed?.add(id);
      }
      continue;
    }
    if (!Array.isArray(products)) throw new Error("Missing Walmart drawing products");
    for (const item of rows(products)) {
      const offer = officialOffer(item);
      const id = itemId(item);
      // A Pokémon item under an item number the catalogue does not know is a drawing we would miss:
      // the journal names it so the number can be added to alternateOffers.
      const pokemon = typeof item.name === "string" && /pok[eé]mon/i.test(item.name);
      const untracked = pokemon ? "untracked-pokemon" : "untracked";
      let reason = !offer ? (walmartListing(id) ? "offer-rejected" : untracked) : "missing-badge";
      for (const group of rows(field(item, "badges", "groups"))) {
        if (group.name !== "draw") continue;
        for (const badge of rows(group.members)) {
          if (badge.key !== "DRAW_ELIGIBLE") continue;
          const window = entryWindow(badge, active, now, modifiedAt);
          if (window) trackWindow(ctx, window);
          if (!offer) continue;
          const { listing, sku, price } = offer;
          const url = walmartEventUrl("drawing", sku);
          const prior = active && matchesAnnouncedWindow(ctx.previous ?? [], listing, url, price, badge, now);
          if (prior) {
            reason = "active-matched-schedule";
            collect(results, prior);
            continue;
          }
          if (!window) {
            reason = "unverified-time";
            continue;
          }
          if (window.startsAt === null || window.startsAt <= now) {
            if (!active || item.showDrawCTA !== true) {
              reason = "no-active-proof";
              continue;
            }
            if (
              ctx.previous?.some(
                (e) =>
                  e.listing === listing &&
                  e.startsAt &&
                  e.startsAt <= now &&
                  e.endsAt &&
                  e.endsAt > now &&
                  (e.url !== url || e.price !== price || e.endsAt !== window.endsAt),
              )
            ) {
              reason = "conflicting-window";
              continue;
            }
          }
          reason = active ? "active-badge" : "announced";
          collect(results, { listing, kind: "drawing", ...window, price, url });
        }
      }
      ctx.diagnostics?.push(id + ":" + reason + (item.showDrawCTA === true ? ":cta" : ":no-cta"));
    }
  }
  if (!recognized) throw new Error("Missing Walmart drawing directory");
  return [...results.values()].filter((r): r is RetailEvent => r !== null);
}

export class CalendarBlocked extends Error {
  constructor(
    readonly status: number,
    readonly retryMs: number,
  ) {
    super("Walmart calendar unavailable");
  }
}
async function fetchCalendar(kind: CalendarSnapshot["kind"], ctx: CalendarContext) {
  const url = kind === "drawing" ? drawingUrl : queueUrl;
  const parse = kind === "drawing" ? parseWalmartDrawings : parseWalmartQueue;
  const diagnostics: string[] = ctx.diagnostics ?? [];
  const boundaries = ctx.boundaries ?? new Set<number>();
  const record: CalendarSnapshot = {
    kind,
    start: Date.now(),
    ms: 0,
    status: 0,
    modifiedAt: NaN,
    age: null,
    body: new Uint8Array(),
    matched: [],
    diagnostics,
    boundaries: [],
  };
  try {
    const response = await fetch(url, {
      headers: { "user-agent": "RestockWire/1.0 (+https://restockwire.com)", "accept-language": "en-US,en;q=0.8" },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    record.status = response.status;
    record.modifiedAt = Date.parse(response.headers.get("last-modified") ?? "");
    const age = response.headers.get("age");
    if (age && /^\d+$/.test(age)) record.age = Number(age);
    const retry = response.headers.get("retry-after") ?? "";
    const denied = [401, 403, 429].includes(response.status);
    const reader = response.body?.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    try {
      while (reader) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 8 * 1024 * 1024) {
          await reader.cancel();
          diagnostics.push("body-limit");
          throw new Error("Walmart calendar too large");
        }
        parts.push(value);
      }
    } finally {
      record.body = Buffer.concat(parts);
      if (denied) record.error = "blocked";
    }
    if (denied) throw new CalendarBlocked(response.status, Number(retry) * 1000 || Date.parse(retry) - Date.now() || 0);
    if (response.status !== 200 || !/^text\/html\b/i.test(response.headers.get("content-type") ?? ""))
      throw new Error("Walmart calendar unavailable");
    const html = new TextDecoder().decode(record.body);
    if (/<title[^>]*>[^<]*(captcha|robot|access denied|just a moment|verify your identity)/i.test(html))
      throw new CalendarBlocked(200, 0);
    const matches = parse(html, Date.now(), record.modifiedAt, { ...ctx, diagnostics, boundaries });
    record.matched = matches.map((e) => e.listing);
    return matches;
  } catch (error) {
    if (record.error === "blocked" && !(error instanceof CalendarBlocked)) throw new CalendarBlocked(record.status, 0);
    record.error = error instanceof CalendarBlocked ? "blocked" : !record.status ? "network" : "unverified";
    throw error;
  } finally {
    record.ms = Date.now() - record.start;
    record.boundaries = [...boundaries];
    ctx.capture?.(record);
  }
}
export const discoverDrawings = (ctx: CalendarContext = {}) => fetchCalendar("drawing", ctx);
export const discoverQueues = (ctx: CalendarContext = {}) => fetchCalendar("queue", ctx);

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});
function easternDay(ms: number) {
  const parts = Object.fromEntries(eastern.formatToParts(ms).map(({ type, value }) => [type, Number(value)]));
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
}

// Walmart sometimes leaves "Monday" up long after a drop. Anchor weekdays
// to the published page's Eastern date, never to the next week at read time.
export function queueStart(text: string, now: number, modifiedAt: number) {
  const title = text.trim().replace(/\s+/g, " ");
  const parts =
    /^(?:Available online only\s*[-–—]\s*)?start(?:ing|s)(?: on)? (.+?) at ((?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*[ap]m) (ET|EST|EDT)[.!]?$/i.exec(
      title,
    );
  if (!parts) return;
  const clock = parts[2].includes(":") ? parts[2] : parts[2].replace(/\s*([ap]m)$/i, ":00$1");
  const weekday = weekdays.findIndex((w) => parts[1].toLowerCase() === w.toLowerCase());
  let date: string;
  let year: number | undefined;
  let expectedWeekday: number | undefined;
  if (weekday >= 0) {
    if (!Number.isFinite(modifiedAt) || modifiedAt > now + 60000 || now - modifiedAt > 7 * day) return;
    const published = easternDay(modifiedAt);
    const ahead = (weekday - published.getUTCDay() + 7) % 7;
    // Bare weekdays on a page rendered immediately after a drop are ambiguous.
    if (ahead > 3) return;
    const d = new Date(published.getTime() + day * ahead);
    year = d.getUTCFullYear();
    date = months[d.getUTCMonth()] + " " + d.getUTCDate();
  } else {
    const exact =
      /^(?:(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday),? )?(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?) (\d{1,2})(?:,? (\d{4}))?$/i.exec(
        parts[1],
      );
    if (!exact) return;
    if (exact[1]) expectedWeekday = weekdays.findIndex((w) => w.toLowerCase() === exact[1].toLowerCase());
    if (exact[4]) year = Number(exact[4]);
    date = months.find((m) => m.toLowerCase() === exact[2].slice(0, 3).toLowerCase()) + " " + exact[3];
  }
  const zones = parts[3].toUpperCase() === "ET" ? ["EST", "EDT"] : [parts[3].toUpperCase()];
  const anchor = weekday >= 0 ? modifiedAt : now;
  const candidates = zones
    .map((z) => entryTime(date, clock, z, anchor, modifiedAt))
    .filter((t): t is number => t !== null);
  if (candidates.length !== 1) return;
  const local = easternDay(candidates[0]);
  if ((year && year !== local.getUTCFullYear()) || (expectedWeekday != null && expectedWeekday !== local.getUTCDay()))
    return;
  return candidates[0];
}

// The queue directory advertises a drop time, never a guaranteed place or
// a closing time. The hour after launch is only an internal stock guard.
export function parseWalmartQueue(html: string, now: number, modifiedAt = NaN, ctx: CalendarContext = {}): RetailEvent[] {
  const modules = directory(html);
  const drops = modules.filter(
    (m) => m.type === "PrismItemCarousel" && field(m, "configs", "title") === "Upcoming drops",
  );
  if (drops.length !== 1) throw new Error("Missing Walmart queue directory");
  const products = field(drops[0], "configs", "productsConfig", "products");
  if (!Array.isArray(products)) throw new Error("Missing Walmart queue products");
  if (!products.length) return [];
  const banners = modules
    .filter((m) => m.type === "SkinnyBanner")
    .map((m) => field(m, "configs", "campaignsV1"))
    .filter((c) => field(c, "heading", "title") === "Check out our upcoming drops");
  const title = field(banners[0], "subHeading", "title");
  if (banners.length !== 1 || typeof title !== "string") throw new Error("Missing Walmart queue banner");
  const startsAt = queueStart(title, now, modifiedAt);
  ctx.diagnostics?.push("upcoming-drops:" + products.length);
  if (startsAt) ctx.boundaries?.add(startsAt);
  if (!startsAt || startsAt <= now) {
    ctx.diagnostics?.push(startsAt ? "past-drop" : "unverified-time");
    return [];
  }
  const results = new Map<string, RetailEvent | null>();
  for (const item of rows(products)) {
    const offer = officialOffer(item);
    ctx.diagnostics?.push(itemId(item) + (offer ? ":listed" : ":excluded"));
    if (!offer || item.showDrawCTA === true || rows(field(item, "badges", "groups")).some((g) => g.name === "draw"))
      continue;
    const { sku, listing, price } = offer;
    collect(results, {
      listing,
      price,
      kind: "queue",
      startsAt,
      endsAt: startsAt + 3600000,
      url: walmartEventUrl("queue", sku),
    });
  }
  return [...results.values()].filter((r): r is RetailEvent => r !== null);
}
