import { retailers, shops, type Listing, type Retailer } from "./catalog";
import { warehouseItem } from "./costcoReadings";
import type { LocalRow } from "./history";
import { namedSellers, recordedRange, type Spot } from "./offerHistory";
import { priceGuide, tinPrices } from "./prices";
import { usd, type Evidence } from "./retailHistory";
import type { State } from "./signals";

// Sentences a reader or an answer engine can quote alone: each names the
// product, the retailer and a date. Every figure comes from the delayed
// public record. A posted price is never stated as a live offer, and nothing
// here reports how the checks themselves performed.
export type LiveRow = Listing & {
  state: State;
  price: number | null;
  at?: Date;
};
export type Answer = { q: string; a: string };
type Card = Listing["product"];

const list = new Intl.ListFormat("en-US");
const present = <T>(v: T | undefined | null | false | 0 | ""): v is T => !!v;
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
const day = (ms: number) => dayFormat.format(ms);
const minute = (ms: number) => minuteFormat.format(ms) + " ET";
const plural = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");
const span = (lo: number, hi: number) => (lo === hi ? usd(lo) : usd(lo) + "–" + usd(hi));
const numberName: Record<Retailer, string> = {
  target: "TCIN",
  walmart: "item",
  costco: "item",
  amazon: "ASIN",
};
const numberTitle: Record<Retailer, string> = {
  target: "TCIN",
  walmart: "Walmart item number",
  costco: "Costco item number",
  amazon: "ASIN",
};
// One listing, then several. Unconfirmed readings are left out of both.
const seen: Record<State, [string, string]> = {
  available: ["was in stock", "were in stock"],
  unavailable: ["was sold out", "were sold out"],
  invitation: ["was sold by invitation only", "were sold by invitation only"],
  drawing: ["was sold by drawing only", "were sold by drawing only"],
  preorder: ["was a preorder only", "were preorders only"],
  marketplace: ["had only a third-party offer", "had only a third-party offer"],
  store: ["was listed in stores only", "were listed in stores only"],
  no_offer: ["had no featured offer", "had no featured offer"],
  unverified: ["was unverified", "were unverified"],
  unknown: ["had no dated reading", "had no dated reading"],
};
const notice = {
  drawing: "a drawing announcement",
  queue: "a queue announcement",
  invitation: "an invitation request",
  preorder: "a preorder listing",
  release: "a scheduled release",
} as const;
const caveat = "A notice doesn’t confirm stock or a purchase.";

function percent(price: number, msrp: number) {
  return Math.round((Math.abs(price - msrp) / msrp) * 100);
}
// "$20.00 (40%) above the $49.99 US MSRP", or the exact match.
export function against(price: number, msrp: number) {
  if (price === msrp) return "matching the " + usd(msrp) + " US MSRP";
  return (
    usd(Math.abs(price - msrp)) +
    " (" +
    percent(price, msrp) +
    "%) " +
    (price > msrp ? "above" : "below") +
    " the " +
    usd(msrp) +
    " US MSRP"
  );
}
const offerName = (l: Listing) => retailers[l.store] + (l.variant ? " " + l.variant : "");
const ids = (items: Listing[]) =>
  items.map((l) => (l.variant ? l.variant + " " : "") + numberName[l.store] + " " + l.sku).join(", ");
function numbers(items: Listing[]) {
  return list.format(
    shops.flatMap((store) => {
      const mine = items.filter((l) => l.store === store);
      return mine.length ? [retailers[store] + " (" + ids(mine) + ")"] : [];
    }),
  );
}
const observed = (r: LiveRow) => r.state !== "unknown" && r.state !== "unverified";

// The same range the price panel shows: regular quotes plus separate price
// checks, split by who sells. Costco stock checks return no price.
const spotTime = (s: Spot) => s.at ?? Date.parse(s.day + "T12:00:00Z");
function recorded(r: Evidence, third: boolean) {
  if (!r.data || r.l.store === "costco") return;
  const mine = (m: string) => (m === "marketplace") === third;
  const quotes = r.data.quotes.filter(
    (q) => q.listing === r.l.key && mine(q.merchant) && q.n > 0 && q.first <= q.last && q.low > 0,
  );
  const spots = r.data.spots.filter(
    (s) => s.listing === r.l.key && s.kind !== "invitation" && mine(s.merchant) && s.cents > 0,
  );
  const range = recordedRange({ quotes, spots });
  if (!range) return;
  const times = [...quotes.flatMap((q) => [q.first, q.last]), ...spots.map(spotTime)].filter(Number.isFinite);
  const best = range.quote?.best;
  const source = range.lowSpot
    ? range.lowSpot.kind === "comparison"
      ? "in a seller comparison"
      : third
        ? "from a third-party seller in a separate price check"
        : "in a separate price check"
    : best!.route === "preorder"
      ? third
        ? "on a third-party preorder listing"
        : "on a preorder listing"
      : best!.route === "store"
        ? "on an in-store listing"
        : third
          ? "from a third-party seller"
          : best!.lowState === "unavailable"
            ? "on a sold-out listing"
            : "on the listing";
  return {
    low: range.low,
    high: range.high,
    lowAt: range.lowSpot ? spotTime(range.lowSpot) : best!.lowAt,
    first: Math.min(...times),
    last: Math.max(...times),
    source,
  };
}
// The lowest dated price of any kind. The source keeps a third-party ask or
// a sold-out listing from reading as a price somebody could pay. A confirmed
// restock is the one kind that was orderable, so it wins a tie.
function lowest(r: Evidence) {
  const restock = [r.last, ...r.windows]
    .flatMap((x) => (x?.price ? [x] : []))
    .reduce<{ price: number; time: number } | undefined>(
      (a, b) => (!a || b.price! < a.price ? { price: b.price!, time: b.time } : a),
      undefined,
    );
  const options = [
    restock && {
      low: restock.price,
      lowAt: restock.time,
      source: "at a confirmed restock",
      confirmed: true,
    },
    ...[recorded(r, false), recorded(r, true)].filter(present).map((x) => ({ ...x, confirmed: false })),
  ].filter(present);
  if (!options.length) return;
  const best = options.reduce((a, b) => (b.low < a.low ? b : a));
  return {
    cents: best.low,
    at: best.lowAt,
    source: best.source,
    confirmed: best.confirmed,
    l: r.l,
    reference: r.reference,
  };
}
type Low = NonNullable<ReturnType<typeof lowest>>;
const cheapest = (rows: Evidence[]) =>
  rows.flatMap((r) => lowest(r) ?? []).reduce<Low | undefined>((a, b) => (!a || b.cents < a.cents ? b : a), undefined);
const lowText = (low: Low) => usd(low.cents) + " " + low.source + " at " + offerName(low.l) + " on " + day(low.at);

function listedFact(r: Evidence, title: string) {
  const post = r.retailer?.latest;
  if (!post) return;
  const range = recorded(r, false);
  const who = post.merchant === "direct" ? offerName(r.l) + " as the seller" : "The " + offerName(r.l) + " listing";
  return (
    who +
    " showed " +
    title +
    " at " +
    usd(post.latest) +
    " on " +
    day(post.last) +
    (post.lastState === "unavailable" ? ", sold out when seen" : "") +
    (r.reference ? ", " + against(post.latest, r.reference) : "") +
    "." +
    (range && range.low !== range.high
      ? " Its recorded prices run " + span(range.low, range.high) + " since " + day(range.first) + "."
      : "")
  );
}
function thirdPartyFact(r: Evidence, title: string) {
  const range = recorded(r, true);
  if (!range) return;
  const where = " on record at " + offerName(r.l) + " for " + title;
  const over = r.reference ? " The lowest is " + against(range.low, r.reference) + "." : "";
  if (range.low === range.high)
    return (
      "The only third-party asking price" + where + " is " + usd(range.low) + ", seen " + day(range.lowAt) + "." + over
    );
  return (
    "Third-party asking prices" +
    where +
    " run " +
    span(range.low, range.high) +
    (day(range.first) === day(range.last)
      ? ", all seen " + day(range.first)
      : " between " + day(range.first) + " and " + day(range.last)) +
    "." +
    over
  );
}
function confirmedFact(r: Evidence, title: string) {
  if (!r.low) return;
  return (
    "The lowest price RestockWire has confirmed with shipping stock for " +
    title +
    " at " +
    offerName(r.l) +
    " is " +
    usd(r.low) +
    (r.reference ? ", " + against(r.low, r.reference) : "") +
    "."
  );
}
function sellerFact(r: Evidence) {
  if (r.l.store !== "walmart" && r.l.store !== "amazon") return;
  const data = r.data;
  const first = data?.activity.length ? Math.min(...data.activity.map((a) => a.first)) : 0;
  if (!data || !first) return;
  const shop = retailers[r.l.store];
  const id = numberName[r.l.store] + " " + r.l.sku;
  const named = namedSellers(data).filter((s) => s.merchant === "marketplace").length;
  const direct = data.quotes.some((q) => q.merchant === "direct" && q.route === "shipping");
  return [
    named
      ? "RestockWire has recorded " +
        plural(named, "named third-party seller") +
        " on " +
        shop +
        " " +
        id +
        " since " +
        day(first) +
        "."
      : "",
    direct
      ? shop + " itself also appears as the seller of " + id + " in these records."
      : "No priced record since " + day(first) + " shows " + shop + " itself as the seller of " + id + ".",
  ]
    .filter(Boolean)
    .join(" ");
}
function noticeFacts(rows: Evidence[], title: string) {
  return rows.flatMap((r) => {
    const kinds = new Set<string>();
    return (r.data?.events ?? []).flatMap((e) => {
      if (e.withdrawn || e.listing !== r.l.key || kinds.has(e.kind)) return [];
      kinds.add(e.kind);
      return [
        "On record at " +
          offerName(r.l) +
          ": " +
          (e.kind === "queue" && r.l.store === "costco" ? "a waiting room" : notice[e.kind]) +
          " for " +
          title +
          (e.cents ? " at " + usd(e.cents) : "") +
          ", last seen " +
          day(e.last) +
          ".",
      ];
    });
  });
}
// A listing added later has a shorter record than the archive itself.
function firstSeen(r: Evidence) {
  if (!r.data) return;
  const times = [
    ...r.data.quotes.map((q) => q.first),
    ...r.data.activity.map((a) => a.first),
    ...r.data.spots.map(spotTime),
  ].filter((t) => t > 0);
  return times.length ? Math.min(...times) : undefined;
}
// "None since" has to hold for every listing, so it starts at the newest
// one. A count starts where the oldest listing's record starts.
function recordStart(rows: Evidence[], since: number, none: boolean) {
  const starts = rows.map((r) => Math.max(since, firstSeen(r) ?? since));
  return none ? Math.max(...starts) : Math.min(...starts);
}
function restockFacts(rows: Evidence[], subject: string, since: number | null) {
  if (since === null || !rows.length) return { record: undefined, latest: undefined };
  const total = rows.reduce((n, r) => n + r.returns, 0);
  const last = rows.flatMap((r) => (r.last ? [r.last] : [])).sort((a, b) => b.time - a.time)[0];
  if (!total || !last) {
    const earlier = rows.flatMap((r) => (r.earlier ? [r.earlier] : [])).sort((a, b) => b.time - a.time)[0];
    return {
      record:
        "RestockWire has recorded no confirmed online restock of " +
        subject +
        " since " +
        day(recordStart(rows, since, true)) +
        "." +
        (earlier
          ? " An earlier record shows a return at " + offerName(earlier.l) + " on " + day(earlier.time) + "."
          : ""),
      latest: undefined,
    };
  }
  const split =
    rows.filter((r) => r.returns).length > 1
      ? ": " + list.format(rows.filter((r) => r.returns).map((r) => r.returns + " at " + offerName(r.l)))
      : "";
  return {
    record:
      "RestockWire has recorded " +
      plural(total, "confirmed online restock") +
      " of " +
      subject +
      " since " +
      day(recordStart(rows, since, false)) +
      split +
      ".",
    latest:
      "The latest confirmed restock of " +
      subject +
      (subject.endsWith(" at " + offerName(last.l)) ? " was on " : " was at " + offerName(last.l) + " on ") +
      minute(last.time) +
      (last.price ? " at " + usd(last.price) : "") +
      (last.msrp === true ? ", at or below MSRP" : last.msrp === false ? ", above MSRP" : "") +
      ".",
  };
}
function stockFact(rows: LiveRow[], title: string) {
  const fresh = rows.filter(observed);
  const at = Math.max(0, ...fresh.map((r) => r.at?.getTime() ?? 0));
  if (!fresh.length || !at) return;
  const open = fresh.filter((r) => r.state === "available");
  const when = "At the last check, " + minute(at) + ", " + title + " ";
  if (open.length)
    return (
      when +
      "was in stock for shipping at " +
      list.format(open.map((r) => offerName(r) + (r.price ? " for " + usd(r.price) : ""))) +
      "."
    );
  return when + list.format(fresh.map((r) => seen[r.state][0] + " at " + offerName(r))) + ".";
}
function referenceFact(product: Card) {
  const guide = priceGuide(product.id);
  if (guide.kind === "variant") return tinPrices(guide);
  return guide.kind === "msrp"
    ? "The US MSRP of " + product.title + " is " + usd(guide.cents) + " before tax and shipping."
    : "Costco’s online reference for " +
        product.title +
        " is " +
        usd(guide.cents) +
        ". Costco alerts track stock only.";
}
function warehouseFact(local: readonly LocalRow[] | undefined, since: number | null) {
  if (!local || since === null) return;
  const returns = local.filter((r) => r.restocked);
  if (!returns.length) return;
  const latest = Math.max(...returns.map((r) => Date.parse(r.checked_at)));
  return (
    "At Costco warehouses, RestockWire has recorded " +
    plural(returns.length, "in-warehouse return") +
    " of item " +
    warehouseItem +
    " across " +
    plural(new Set(returns.map((r) => r.warehouse)).size, "location") +
    " since " +
    day(since) +
    ". The latest was on " +
    minute(latest) +
    "."
  );
}

export type ProductInput = {
  product: Card;
  // Set on a retailer page. Without a monitored listing there it is a guide.
  store?: Retailer;
  // Every monitored listing of the product, whichever page asks.
  rows: LiveRow[];
  evidence: Evidence[];
  since: number | null;
  local?: readonly LocalRow[];
};
function scope(input: ProductInput) {
  const { product, store } = input;
  const monitored = !!store && input.rows.some((r) => r.store === store);
  const mine = (l: Listing) => !monitored || l.store === store;
  return {
    monitored,
    guide: !!store && !monitored,
    subject: product.title + (monitored ? " at " + retailers[store!] : ""),
    rows: input.rows.filter(mine),
    evidence: input.evidence.filter((r) => mine(r.l)),
    others: input.evidence.filter((r) => !mine(r.l)),
  };
}
const trackedFact = (title: string, rows: Listing[]) =>
  rows.length ? "RestockWire tracks " + title + " at " + numbers(rows) + "." : undefined;

export function productFacts(input: ProductInput) {
  const { product, since } = input;
  const s = scope(input);
  const title = product.title;
  const { record, latest } = restockFacts(s.evidence, s.subject, since);
  const best = cheapest(s.evidence);
  if (s.guide)
    return [
      trackedFact(title, input.rows),
      best && "The lowest price on record for " + title + " at a monitored retailer is " + lowText(best) + ".",
      record,
      latest,
    ].filter(present);
  const elsewhere = s.monitored ? cheapest(s.others) : undefined;
  const prices = s.evidence.flatMap((r) => [listedFact(r, title), thirdPartyFact(r, title), confirmedFact(r, title)]);
  return [
    stockFact(s.rows, title),
    record,
    latest,
    s.evidence.some((r) => r.l.key === "costco-" + warehouseItem) ? warehouseFact(input.local, since) : undefined,
    ...prices,
    prices.some(Boolean) ? undefined : referenceFact(product),
    ...(s.monitored ? s.evidence.map(sellerFact) : []),
    elsewhere && (!best || elsewhere.cents < best.cents)
      ? "Elsewhere, the lowest price on record for " + title + " is " + lowText(elsewhere) + "."
      : undefined,
    ...noticeFacts(s.evidence, title).map((n) => n + " " + caveat),
    s.monitored ? "RestockWire tracks " + s.subject + " as " + ids(s.rows) + "." : trackedFact(title, input.rows),
  ].filter(present);
}

// Questions for the page FAQ. Each answer repeats sentences from the facts,
// so the visible list and the FAQ markup can never disagree.
export function productAnswers(input: ProductInput): Answer[] {
  const { product, store, since } = input;
  const s = scope(input);
  const title = product.title;
  const tracked = trackedFact(title, input.rows);
  if (s.guide)
    return tracked
      ? [
          {
            q: "Where does RestockWire track " + title + " instead of " + retailers[store!] + "?",
            a: tracked,
          },
        ]
      : [];
  const { record, latest } = restockFacts(s.evidence, s.subject, since);
  const best = cheapest(s.evidence);
  const sellers = s.monitored ? s.evidence.map(sellerFact).filter(present) : [];
  const notices = noticeFacts(s.evidence, title);
  const shop = s.monitored ? retailers[store!] : undefined;
  return [
    record && {
      q: "When did " + s.subject + " last restock" + (shop ? "" : " online") + "?",
      a: latest ?? record,
    },
    best && {
      q: "What is the lowest price on record for " + s.subject + "?",
      a:
        lowText(best) +
        (best.reference ? ", " + against(best.cents, best.reference) : "") +
        "." +
        (best.confirmed ? "" : " An asking price alone doesn’t confirm shipping."),
    },
    sellers.length > 0 && {
      q: "Does " + shop + " sell " + title + " itself?",
      a: sellers[0],
    },
    notices.length > 0 && {
      q: "Is there a drawing, queue, invitation or preorder on record for " + s.subject + "?",
      a: notices.length > 1 ? notices.slice(0, 2).join(" ") : notices[0] + " " + caveat,
    },
    tracked && {
      q: shop
        ? "What is the " + numberTitle[store!] + " for " + title + "?"
        : "Which item numbers does RestockWire track for " + title + "?",
      a: shop ? "The tracked " + shop + " listing is " + ids(s.rows) + "." : tracked,
    },
  ].filter(present);
}

export type GroupInput = {
  // "Pokémon cards at Target", "Prismatic Evolutions products" and so on.
  subject: string;
  rows: LiveRow[];
  evidence: Evidence[];
  since: number | null;
};
function markups(evidence: Evidence[], pick: (r: Evidence) => number | undefined) {
  return evidence
    .flatMap((r) => {
      const cents = pick(r);
      return cents && r.reference ? [{ r, cents, over: (cents - r.reference) / r.reference }] : [];
    })
    .sort((a, b) => a.over - b.over || a.r.l.key.localeCompare(b.r.l.key));
}
const share = (over: number) => (over < 0 ? "−" : "") + Math.round(Math.abs(over) * 100) + "%";
const shares = (lo: number, hi: number) => (share(lo) === share(hi) ? share(lo) : share(lo) + " to " + share(hi));
function groupParts(input: GroupInput) {
  const { subject, rows, evidence, since } = input;
  const fresh = rows.filter(observed);
  const at = Math.max(0, ...fresh.map((r) => r.at?.getTime() ?? 0));
  const open = fresh.filter((r) => r.state === "available");
  const states = [...new Set(fresh.filter((r) => r.state !== "available").map((r) => r.state))]
    .map((state) => ({
      state,
      n: fresh.filter((r) => r.state === state).length,
    }))
    .sort((a, b) => b.n - a.n);
  const posted = markups(evidence, (r) => r.retailer?.latest.latest);
  const asked = markups(evidence, (r) => recorded(r, true)?.low);
  const above = posted.filter((p) => p.over > 0).length;
  const total = evidence.reduce((n, r) => n + r.returns, 0);
  const last = evidence.flatMap((r) => (r.last ? [r.last] : [])).sort((a, b) => b.time - a.time)[0];
  const near = posted[0],
    far = posted.at(-1);
  const name = (r: Evidence) => r.l.product.title + " at " + offerName(r.l);
  return {
    stock:
      fresh.length && at
        ? "At the last check, " +
          minute(at) +
          ", " +
          open.length +
          " of " +
          plural(fresh.length, "monitored listing") +
          " for " +
          subject +
          (open.length === 1 ? " was" : " were") +
          " in stock for shipping." +
          (states.length
            ? " " +
              list.format(
                states.map(
                  (s) =>
                    (s.n === fresh.length && s.n > 1 ? (s.n === 2 ? "Both" : "All " + s.n) : s.n) +
                    " " +
                    seen[s.state][s.n === 1 ? 0 : 1],
                ),
              ) +
              "."
            : "")
        : undefined,
    listed: posted.length
      ? above +
        " of " +
        plural(posted.length, "listed price") +
        " on record for " +
        subject +
        (above === 1 ? " is" : " are") +
        " above US MSRP" +
        (posted.length > 1 ? ", " + shares(near.over, far!.over) + " over" : "") +
        "."
      : undefined,
    nearest:
      posted.length > 1
        ? "Closest to MSRP on record for " +
          subject +
          ": " +
          name(near.r) +
          ", listed at " +
          usd(near.cents) +
          " against a " +
          usd(near.r.reference!) +
          " MSRP."
        : undefined,
    furthest:
      posted.length > 2
        ? "Furthest above MSRP on record for " +
          subject +
          ": " +
          name(far!.r) +
          ", listed at " +
          usd(far!.cents) +
          " against a " +
          usd(far!.r.reference!) +
          " MSRP."
        : undefined,
    asks: asked.length
      ? asked.length === 1
        ? "The lowest third-party ask on record for " +
          subject +
          " is " +
          share(asked[0].over) +
          " over US MSRP, for " +
          name(asked[0].r) +
          "."
        : "Across " +
          plural(asked.length, "listing") +
          " with third-party asks for " +
          subject +
          ", the lowest ask on record runs " +
          shares(asked[0].over, asked.at(-1)!.over) +
          " over US MSRP."
      : undefined,
    restocks:
      since === null || !evidence.length
        ? undefined
        : total && last
          ? "RestockWire has recorded " +
            plural(total, "confirmed online restock") +
            " across " +
            subject +
            " since " +
            day(recordStart(evidence, since, false)) +
            ". The latest was " +
            last.l.product.title +
            " at " +
            offerName(last.l) +
            " on " +
            minute(last.time) +
            (last.price ? " at " + usd(last.price) : "") +
            "."
          : "RestockWire has recorded no confirmed online restock across " +
            subject +
            " since " +
            day(recordStart(evidence, since, true)) +
            ".",
  };
}
export function groupFacts(input: GroupInput) {
  const p = groupParts(input);
  return [p.stock, p.listed, p.nearest, p.furthest, p.asks, p.restocks].filter(present);
}
export function groupAnswers(input: GroupInput): Answer[] {
  const p = groupParts(input);
  return [
    p.listed && {
      q: "Are " + input.subject + " listed above MSRP?",
      a: [p.listed, p.nearest].filter(present).join(" "),
    },
    p.restocks && {
      q: "When did " + input.subject + " last restock online?",
      a: p.restocks,
    },
  ].filter(present);
}
