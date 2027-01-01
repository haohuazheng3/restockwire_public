import { byKey, consoles, label, money, shopNames, item, type Model, type Offer } from "./catalog";
import { reportQuestion } from "./reportArchive";
import { locationName, placeByKey } from "./places";
import { restockFacts, restockSubject } from "./restocks";
import { positive, type Reading } from "./signals";
import { carried } from "./store";
import { questions, sellingPlace, shownPrice, type Report } from "./report";
import { sellerGuide, type Pair } from "./buyer";

// Dated sentences built from the same public readings as the tables on the
// page. Each one names the console, the retailer and a time, so it can be
// quoted alone. A listed price is never presented as a confirmed purchase.
const list = (a: string[]) => new Intl.ListFormat("en-US", { style: "long", type: "conjunction" }).format(a);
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
const n = (v: number) => v.toLocaleString("en-US");
const count = (v: number, one: string, many = one + "s") => n(v) + " " + (v === 1 ? one : many);
const floor = (rows: Reading[]) => rows.reduce((t, r) => Math.min(t, r.observed), Infinity);
const offerOf = (r: Reading) => byKey.get(r.key)!;

function against(price: number, m: Model) {
  const msrp = consoles[m].msrp;
  if (price === msrp) return "the US list price";
  const share = Math.round((Math.abs(price - msrp) / msrp) * 100);
  return (
    money(Math.abs(price - msrp)) +
    (share ? " (" + share + "%) " : " ") +
    (price > msrp ? "above" : "below") +
    " the " +
    money(msrp) +
    " US list price"
  );
}
function scope(r: Report) {
  const { p } = r;
  const m = p.model,
    s = p.seller;
  const single = !!m && !p.otherModel;
  const bundle = s === "costco" && !p.otherSeller;
  const pair = !!m && !!p.otherModel;
  const noun = pair
    ? consoles[m!].name + " and " + consoles[p.otherModel!].name
    : single
      ? label(m!) + (bundle ? " bundle" : "")
      : bundle
        ? "PS5 bundles"
        : "PS5 consoles";
  const who = s ? shopNames[s] + (p.otherSeller ? " or " + shopNames[p.otherSeller] : "") : "";
  const subject =
    noun + (s && !pair ? " at " + shopNames[s] + (p.otherSeller ? " and " + shopNames[p.otherSeller] : "") : "");
  // "the PS5 Pro 2 TB" in a single-console sentence, "a PS5" otherwise.
  const one = single
    ? "the " + label(m!)
    : pair
      ? "the " + consoles[m!].name + " or " + consoles[p.otherModel!].name
      : "a PS5";
  const name = (o: Offer) =>
    [single ? "" : consoles[o.model].name, s && !p.otherSeller ? "" : shopNames[o.shop]].filter(Boolean).join(" at ") ||
    shopNames[o.shop];
  return { subject, noun, who, pair, single, one, name };
}

// A window opens at the first reading that shows stock and closes at the
// next reading that does not. A price change inside it stays one window.
function windows(history: Reading[]) {
  const listings = new Map<string, Reading[]>();
  for (const h of history) {
    if (h.store || h.route !== "shipping") continue;
    const rows = listings.get(h.key) ?? [];
    rows.push(h);
    listings.set(h.key, rows);
  }
  const found: { r: Reading; end?: number }[] = [];
  for (const rows of listings.values()) {
    rows.sort((a, b) => b.observed - a.observed);
    rows.forEach((cur, i) => {
      if (!positive(cur.state) || (rows[i + 1] && positive(rows[i + 1].state))) return;
      found.push({
        r: cur,
        end: rows
          .slice(0, i)
          .reverse()
          .find((x) => !positive(x.state))?.observed,
      });
    });
  }
  return found.sort((a, b) => b.r.observed - a.r.observed);
}

function parts(r: Report) {
  const { p, s } = r;
  const { subject, noun, who, pair, single, one, name } = scope(r);
  const m = single ? p.model! : undefined;

  // Shipping right now.
  const read = r.shipment.filter((c) => c.data && !carried(c.data));
  // Some listings of the selection carry no dated reading: the sentence then counts what was seen, without a total.
  const partial = read.length < r.shipment.length;
  const at = read.reduce((t, c) => Math.max(t, c.data!.observed), 0);
  const open = r.available;
  const rest = (state: string, one: string, many: string) => {
    const cells = read.filter((c) => !open.includes(c) && c.data!.state === state);
    if (!cells.length) return "";
    const shops = [...new Set(cells.map((c) => shopNames[c.offer.shop]))];
    if (single && !p.seller) return list(shops) + " " + (shops.length === 1 ? one : many);
    if (!partial && cells.length === read.length)
      return (cells.length === 2 ? "Both" : "All " + n(cells.length)) + " " + many;
    return n(cells.length) + " " + (cells.length === 1 ? one : many);
  };
  const others = [
    rest("sold-out", "was sold out", "were sold out"),
    rest("marketplace", "had only a third-party offer", "had only a third-party offer"),
    rest("unavailable", "was not orderable", "were not orderable"),
  ].filter(Boolean);
  const alone = read.length === 1 ? read[0] : undefined;
  const phrase = (c: (typeof read)[number]) => {
    const cost = c.data!.price ? shownPrice(c.offer, c.data!.price) : "";
    const at = " at " + shopNames[c.offer.shop];
    if (open.includes(c)) return "in stock for shipping" + at + (cost ? ", priced at " + cost : "");
    if (c.data!.state === "marketplace")
      return "offered only by a third-party seller" + at + (cost ? ", at " + cost : "");
    if (c.data!.state === "sold-out") return "sold out" + at + (cost ? ", listed at " + cost : "");
    return "not orderable" + at;
  };
  const now =
    !read.length || !at
      ? undefined
      : alone
        ? "At the last check, " + minute(at) + ", the " + label(alone.offer.model) + " was " + phrase(alone) + "."
        : "At the last check, " +
          minute(at) +
          ", " +
          (!partial
            ? open.length + " of " + count(read.length, "tracked shipping listing")
            : open.length
              ? count(open.length, "tracked shipping listing")
              : "no tracked shipping listing") +
          " for " +
          subject +
          (open.length === 1 || (partial && !open.length) ? " was" : " were") +
          " in stock" +
          (open.length
            ? ": " +
              list(
                open
                  .slice(0, 4)
                  .map((c) => name(c.offer) + (c.data!.price ? " (" + shownPrice(c.offer, c.data!.price) + ")" : "")),
              )
            : "") +
          "." +
          (others.length ? " " + list(others) + "." : "");

  // Best Buy queue.
  const lines = r.queue.filter((c) => c.data && !carried(c.data));
  const lineAt = lines.reduce((t, c) => Math.max(t, c.data!.observed), 0);
  const queue = lines.length
    ? r.inLine.length
      ? "Best Buy showed an open queue for " +
        list(r.inLine.map((c) => label(c.offer.model))) +
        " at the last check, " +
        minute(lineAt) +
        "."
      : lines.every((c) => c.data!.state === "closed")
        ? "Best Buy showed no open queue for " +
          (single ? label(m!) : list(lines.map((c) => label(c.offer.model)))) +
          " at the last check, " +
          minute(lineAt) +
          "."
        : undefined
    : undefined;

  // Shipping windows on record.
  const national = s.past.filter((x) => !x.store);
  const since = floor(national);
  const tracked = Number.isFinite(since) && r.history.some((h) => !h.store && h.route === "shipping");
  const hits = tracked ? windows(r.history) : [];
  const byListing = [...new Set(hits.map((h) => h.r.key))]
    .map((key) => ({
      o: byKey.get(key)!,
      k: hits.filter((h) => h.r.key === key).length,
    }))
    .sort((a, b) => b.k - a.k);
  const priced = hits.filter((h) => h.r.price);
  const atList = priced.filter((h) => h.r.price === consoles[offerOf(h.r).model].msrp).length;
  const record = !tracked
    ? undefined
    : hits.length
      ? "Since " +
        day(since) +
        ", RestockWire has recorded " +
        count(hits.length, "shipping availability window") +
        " for " +
        subject +
        (byListing.length > 1
          ? ": " +
            list(byListing.slice(0, 4).map((x) => n(x.k) + " for " + name(x.o))) +
            (byListing.length > 4 ? ", among others" : "")
          : "") +
        "." +
        (priced.length !== hits.length || !atList
          ? ""
          : atList < hits.length
            ? " " + n(atList) + " of them were at the US list price."
            : hits.length === 1
              ? " It was at the US list price."
              : " All were at the US list price.")
      : "Since " + day(since) + ", RestockWire has recorded no shipping availability for " + subject + ".";
  const last = hits[0];
  const one1 = r.shipment.length === 1 || (single && !!p.seller && !p.otherSeller);
  const latest = last
    ? "The latest shipping window for " +
      subject +
      " opened " +
      minute(last.r.observed) +
      (one1 ? "" : single ? " at " + shopNames[offerOf(last.r).shop] : ": " + name(offerOf(last.r))) +
      (last.r.price ? ", priced at " + shownPrice(offerOf(last.r), last.r.price) : "") +
      "."
    : undefined;
  const ended = hits.filter((h) => h.end);
  const quick = ended.filter((h) => h.end! - h.r.observed <= 120_000).length;
  const duration =
    ended.length >= 30
      ? n(quick) +
        " of " +
        n(ended.length) +
        " recorded shipping windows for " +
        subject +
        " closed within 2 minutes of first being seen."
      : undefined;

  // Prices on record.
  const firstParty = r.ms.map((model) => {
    const rows = r.firstParty.filter((x) => offerOf(x).model === model);
    if (!rows.length) return undefined;
    const low = rows.reduce((a, b) =>
      b.price! < a.price! || (b.price === a.price && b.observed < a.observed) ? b : a,
    );
    const here = p.seller && !p.otherSeller;
    return (
      "The lowest first-party listing on record for " +
      label(model) +
      (here ? " at " + shopNames[p.seller!] : "") +
      " is " +
      money(low.price!) +
      ", " +
      against(low.price!, model) +
      ", seen " +
      (here ? "" : "at " + shopNames[offerOf(low).shop] + " ") +
      "on " +
      day(low.observed) +
      (positive(low.state) ? " while in stock" : " while sold out") +
      "."
    );
  });
  const asks = r.history.filter((x) => !x.store && x.route === "shipping" && x.state === "marketplace" && x.price);
  const askShops = [...new Set(asks.map((x) => shopNames[offerOf(x).shop]))];
  const lo = asks.reduce((v, x) => Math.min(v, x.price!), Infinity),
    hi = asks.reduce((v, x) => Math.max(v, x.price!), 0);
  const thirdParty = asks.length
    ? "Third-party offers on record for " +
      (p.seller && !p.otherSeller ? subject : noun + " at " + list(askShops)) +
      (lo === hi ? " were priced at " + money(lo) : " run " + money(lo) + "–" + money(hi)) +
      " since " +
      day(floor(asks)) +
      "." +
      (m ? " The lowest is " + against(lo, m) + "." : "")
    : undefined;

  // Stores and warehouses.
  const shopFacts = (["target", "costco"] as const).map((shop) => {
    const sites = r.sites.filter((x) => x.site.shop === shop);
    const checked = sites.filter((x) => x.checked.length);
    const showing = checked.filter((x) => x.slots.some((c) => c.data && positive(c.data.state)));
    const past = r.history.filter((h) => h.store && positive(h.state) && offerOf(h).shop === shop);
    const stores = new Set(past.map((h) => h.store));
    const states = new Set(past.map((h) => placeByKey.get(shop + "-" + h.store)?.state).filter(Boolean));
    return {
      shop,
      checked: checked.length,
      showing: showing.length,
      stores: stores.size,
      states: states.size,
    };
  });
  const [target, costco] = shopFacts;
  const what = single ? label(m!) : "PS5";
  const localNow =
    target.checked || costco.checked
      ? "In the latest local readings, " +
        list(
          [
            target.checked &&
              n(target.showing) +
                " of " +
                count(target.checked, "Target store") +
                " showed " +
                what +
                " pickup available",
            costco.checked &&
              n(costco.showing) +
                " of " +
                count(costco.checked, "Costco warehouse", "Costco warehouses") +
                " reported " +
                (!single ? "a PS5 bundle" : target.checked ? "the bundle" : "the " + what + " bundle") +
                " in stock",
          ].filter(present),
        ) +
        "."
      : undefined;
  const localSince = floor(s.localFinds);
  const localPast =
    Number.isFinite(localSince) && (target.stores || costco.stores)
      ? "Since " +
        day(localSince) +
        ", RestockWire has recorded " +
        list(
          [
            target.stores &&
              what +
                " pickup availability at " +
                count(target.stores, "Target store") +
                (target.states > 1 ? " in " + n(target.states) + " states" : ""),
            costco.stores &&
              (target.stores ? "bundle" : what + " bundle") +
                " stock at " +
                count(costco.stores, "Costco warehouse", "Costco warehouses"),
          ].filter(present),
        ) +
        "."
      : undefined;
  const find = r.history.find((h) => h.store && positive(h.state));
  const localLatest =
    localPast && find
      ? "The latest local report for " +
        subject +
        (single ? " came from " : " was " + label(offerOf(find).model) + " at ") +
        sellingPlace(find) +
        " on " +
        minute(find.observed) +
        "."
      : undefined;

  const numbers =
    m && !p.seller
      ? "RestockWire tracks the " +
        label(m) +
        " as " +
        list(
          r.shops.map(
            (shop) => sellerGuide[shop].alias + " " + item(shop, m).sku + (shop === "costco" ? " (bundle)" : ""),
          ),
        ) +
        "."
      : undefined;
  return {
    one,
    who,
    pair,
    places: target.stores && costco.stores ? "both" : costco.stores ? "costco" : "target",
    single,
    subject,
    now,
    queue,
    record,
    latest,
    duration,
    firstParty,
    thirdParty,
    localNow,
    localPast,
    localLatest,
    numbers,
  };
}

// Which sentences belong on which page. Store, city and state pages, guides
// and plan pages keep their own copy.
function selection(r: Report) {
  const { p } = r;
  if (p.geo) return;
  const f = parts(r);
  const local = [f.localNow, f.localPast, f.localLatest];
  switch (p.kind) {
    case "history":
      return {
        f,
        lines: [f.record, f.latest, f.duration, f.localPast, f.localLatest],
      };
    case "prices":
      return { f, lines: [...f.firstParty, f.thirdParty, f.now] };
    case "stores":
      return { f, lines: local };
    case "method":
      if (p.route === "queue") return { f, lines: [f.queue, f.now] };
      if (p.route === "pickup" || p.route === "in-store") return { f, lines: local };
      return {
        f,
        lines: [f.now, f.record, f.latest, f.duration, f.thirdParty],
      };
    case "live":
      return {
        f,
        lines: [f.now, f.queue, f.record, f.latest, ...f.firstParty, f.thirdParty, f.localNow],
      };
    case "compare":
    case "model":
    case "seller":
    case "offer":
      // A pair reads like the model or seller page it compares. The index of pairs has no scope.
      if (!p.model && !p.seller) return;
      return {
        f,
        lines: [f.now, f.queue, f.record, f.latest, f.duration, ...f.firstParty, f.thirdParty, ...local, f.numbers],
      };
    default:
      return;
  }
}
export function recordSubject(r: Report) {
  return r.area ? restockSubject(r.area) : scope(r).subject;
}
export function recordFacts(r: Report) {
  // A state, city or store page lists the local restocks of its own stores.
  if (r.p.geo) return restockFacts(r.lines);
  return (selection(r)?.lines ?? []).filter(present);
}

// Extra questions for the page FAQ and its markup. Every answer repeats
// sentences from the list above, so the two can never disagree.
export function recordQuestions(r: Report): Pair[] {
  if (r.p.geo) {
    const l = r.lines,
      a = r.area;
    // A state’s restock page asks these itself.
    if (!l || l.none || !a || r.p.kind === "history") return [];
    const what = a.model ? label(a.model) : "PS5";
    const asked: (Pair | "" | undefined)[] = [
      [
        a.store
          ? "When did " + locationName(a.store) + " last restock the " + what + "?"
          : "When was the last " + what + " restock " + a.where + "?",
        [l.count, l.latest].filter(present).join(" "),
      ],
      l.timing && [
        "What time of day do " + what + " restocks show up " + a.where + "?",
        l.timing + " The part of the day is each store’s local time, when its status was first seen to change.",
      ],
    ];
    return asked.filter(present);
  }
  const picked = selection(r);
  if (!picked) return [];
  const { f, lines } = picked;
  const { p } = r;
  const on = (line?: string) => !!line && lines.includes(line);
  const where = p.seller && !p.otherSeller ? " at " + shopNames[p.seller] : "";
  const low = f.single ? f.firstParty.filter(present)[0] : undefined;
  const anywhere = p.seller ? " at " + f.who : "";
  const pairs: (Pair | false | undefined)[] = [
    on(f.record) && [
      f.single || f.pair
        ? "When was " + f.one + " last in stock for shipping" + where + "?"
        : "When did " + (f.who || "a tracked retailer") + " last have a PS5 in stock for shipping?",
      f.latest ? [f.latest, on(f.duration) && f.duration].filter(present).join(" ") : f.record!,
    ],
    on(low) && ["What is the lowest price on record for " + f.one + where + "?", low!],
    on(f.thirdParty) && ["How much do third-party sellers ask for " + f.one + anywhere + "?", f.thirdParty!],
    on(f.localPast) && [
      f.places === "costco"
        ? "How many Costco warehouses have reported " + (f.single ? f.one + " bundle" : "a PS5 bundle") + " in stock?"
        : f.places === "target"
          ? "How many Target stores have reported " + f.one + " available for pickup?"
          : "How many stores have reported " + f.one + " in stock locally?",
      [f.localPast, on(f.localLatest) && f.localLatest].filter(present).join(" "),
    ],
  ];
  return pairs.filter(present);
}
export const allQuestions = (r: Report): Pair[] => [...questions(r), ...recordQuestions(r), ...reportQuestion(r.p)];
