import { type Model, brandNames, cards, money } from "./catalog";
import { reportQuestion } from "./reportArchive";
import { type Offer, byKey } from "./listings";
import { type Reading } from "./signals";
import { carried } from "./store";
import { article, join, theShop } from "./pages";
import { type Pair } from "./buyer";
import { type Report, against, inStock, naming, questions, spread } from "./report";

// Dated sentences built from the same public readings as the tables on the page. Each one names the card, the
// retailer and a time, so it can be quoted alone. A listed price is never presented as a completed purchase, and a
// marketplace seller is never counted as stock.
const list = (a: string[]) => join(a);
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

function parts(r: Report) {
  const { p, s } = r;
  const { attr, about, subject, where, one, many, single, model: m } = naming(p);
  const oneShop = !!p.seller && !p.otherSeller;
  const pair = !!p.model && !!p.otherModel;
  // "MSI Gaming Trio OC at Newegg": the listing name carries the card, the retailer is added when the page spans several.
  const name = (o: Offer) => o.name + (oneShop ? "" : " at " + theShop(o.shop));

  // Shipping right now.
  const read = r.shipment.filter((c) => c.data && !carried(c.data));
  // Some listings of the selection carry no dated reading: the sentence then counts what was seen, without a total.
  const partial = read.length < r.shipment.length;
  const at = read.reduce((t, c) => Math.max(t, c.data!.observed), 0);
  const open = [...r.available].sort((a, b) => (a.data!.price ?? Infinity) - (b.data!.price ?? Infinity));
  const rest = (state: string, one: string, many: string) => {
    const k = read.filter((c) => c.data!.state === state).length;
    return k ? n(k) + " " + (k === 1 ? one : many) : "";
  };
  const others = [
    rest("sold-out", "was sold out", "were sold out"),
    rest("marketplace", "had only a third-party offer", "had only a third-party offer"),
    rest("unavailable", "was not sold online", "were not sold online"),
  ].filter(Boolean);
  const stamp = "At the last check, " + minute(at) + ", ";
  const now =
    !read.length || !at
      ? undefined
      : open.length
        ? stamp +
          (partial
            ? count(open.length, attr + " listing")
            : open.length + " of " + count(read.length, attr + " listing")) +
          where +
          (open.length === 1 ? " was" : " were") +
          " in stock from the retailer itself: " +
          list(open.slice(0, 3).map((c) => name(c.offer) + (c.data!.price ? " (" + money(c.data!.price) + ")" : ""))) +
          (open.length > 3 ? ", among others" : "") +
          "." +
          (others.length ? " " + list(others) + "." : "")
        : stamp +
          "no " +
          attr +
          " listing" +
          where +
          " was in stock from the retailer itself." +
          (!others.length
            ? ""
            : read.length === 1
              ? (partial ? " One listing " : " The listing ") + others[0].replace(/^1 /, "") + "."
              : " " + list(others) + ".");

  // Best Buy queue.
  const lines = r.queue.filter((c) => c.data && !carried(c.data));
  const lineAt = lines.reduce((t, c) => Math.max(t, c.data!.observed), 0);
  const queue = lines.length
    ? r.inLine.length
      ? "Best Buy showed an open queue on " +
        count(r.inLine.length, attr + " listing") +
        " at the last check, " +
        minute(lineAt) +
        ": " +
        list(r.inLine.slice(0, 3).map((c) => c.offer.name)) +
        (r.inLine.length > 3 ? ", among others" : "") +
        "."
      : lines.every((c) => c.data!.state === "closed")
        ? "Best Buy showed no open queue on " +
          count(lines.length, "tracked " + attr + " listing") +
          " at the last check, " +
          minute(lineAt) +
          "."
        : undefined
    : undefined;

  // Restocks on record: one entry per stretch in which the retailer itself had a listing to buy at one price.
  const since = Math.min(floor(s.past), floor(s.restocks));
  const tracked = Number.isFinite(since) && (r.history.length > 0 || r.restocks.length > 0);
  // Restocks: stretches that began with the listing coming back. Prices on record use every in-stock stretch.
  const hits = tracked ? r.stock.filter((x) => x.back) : [];
  const priced = tracked ? r.stock : [];
  const tallyBy = <K extends string>(key: (o: Offer) => K, title: (k: K) => string) =>
    [...new Set(hits.map((h) => key(offerOf(h))))]
      .map((k) => ({ k, total: hits.filter((h) => key(offerOf(h)) === k).length }))
      .sort((a, b) => b.total - a.total)
      .map((x) => n(x.total) + " " + title(x.k));
  const split = !oneShop
    ? tallyBy(
        (o) => o.shop,
        (k) => "at " + theShop(k),
      )
    : !single
      ? tallyBy(
          (o) => o.model,
          (k) => "for the " + cards[k].name,
        )
      : [];
  const record = !tracked
    ? undefined
    : hits.length
      ? "Since " +
        day(since) +
        ", RestockWire has recorded " +
        count(hits.length, "restock") +
        " from a retailer itself for " +
        about +
        (split.length > 1 ? ": " + list(split.slice(0, 4)) + (split.length > 4 ? ", among others" : "") : "") +
        "."
      : "Since " + day(since) + ", RestockWire has recorded no restock from a retailer itself for " + about + ".";
  const openings = tracked ? r.returns.filter((x) => x.route === "queue" && x.state === "open") : [];
  // The queue is Best Buy's: the sentence names the cards and leaves the retailer of the page out.
  const queued = where ? about.slice(0, -where.length) : about;
  const queueRecord =
    !tracked || !r.queue.length
      ? undefined
      : openings.length
        ? "Since " +
          day(since) +
          ", RestockWire has recorded " +
          count(openings.length, "Best Buy queue opening") +
          " for " +
          queued +
          ". The latest was " +
          offerOf(openings[0]).name +
          " on " +
          minute(openings[0].observed) +
          "."
        : p.route === "queue"
          ? "Since " + day(since) + ", RestockWire has recorded no Best Buy queue opening for " + queued + "."
          : undefined;
  const last = hits[0];
  const latest = last
    ? "The latest restock on record for " +
      about +
      " is " +
      name(offerOf(last)) +
      ", first seen " +
      minute(last.observed) +
      (last.price ? " at " + money(last.price) : "") +
      "."
    : undefined;

  // Prices on record, per card: the lowest price at which a retailer itself had a listing in stock.
  const cardIn = (model: Model) =>
    single
      ? one
      : p.brand === "nvidia"
        ? "the " + cards[model].name + " Founders Edition"
        : p.brand
          ? article(brandNames[p.brand] + " " + cards[model].name)
          : "the " + cards[model].name;
  const lowest = r.ms.map((model: Model) => {
    const rows = priced.filter((x) => offerOf(x).model === model && inStock(x) && x.price);
    if (!rows.length) return undefined;
    const low = rows.reduce((a, b) =>
      b.price! < a.price! || (b.price === a.price && b.observed < a.observed) ? b : a,
    );
    return (
      "The lowest in-stock price on record for " +
      cardIn(model) +
      where +
      " is " +
      money(low.price!) +
      ", " +
      against(low.price!, model) +
      ": " +
      name(offerOf(low)) +
      " on " +
      day(low.observed) +
      "."
    );
  });
  const asks = r.history.filter((x) => x.route === "shipping" && x.state === "marketplace" && x.price);
  const askShops = [...new Set(asks.map((x) => theShop(offerOf(x).shop)))];
  const lo = asks.reduce((v, x) => Math.min(v, x.price!), Infinity),
    hi = asks.reduce((v, x) => Math.max(v, x.price!), 0);
  const thirdParty = asks.length
    ? "Since " +
      day(floor(asks)) +
      ", third-party offers on record for " +
      (p.seller ? about : about + " at " + list(askShops)) +
      (lo === hi ? " have been priced at " + money(lo) : " have ranged from " + money(lo) + " to " + money(hi)) +
      "." +
      (m ? " The lowest is " + against(lo, m) + "." : "") +
      " They never trigger an alert."
    : undefined;

  const numbers =
    p.model || p.seller || p.brand
      ? "RestockWire tracks " +
        count(r.goods.length, attr + " listing") +
        (oneShop ? where : "") +
        (oneShop
          ? single
            ? r.makers.length > 1
              ? ": " + spread(r.goods, "brand")
              : ""
            : r.ms.length > 1
              ? ": " + spread(r.goods, "model")
              : ""
          : r.shops.length > 1
            ? ": " + spread(r.goods, "shop")
            : " at " + theShop(r.shops[0])) +
        "."
      : undefined;
  return {
    one,
    about,
    plural: many || about !== one + where,
    where,
    pair,
    single,
    subject,
    now,
    queue,
    queueRecord,
    record,
    latest,
    lowest,
    thirdParty,
    numbers,
  };
}

// Which sentences belong on which page. Guides, plan pages and the index pages keep their own copy.
function selection(r: Report) {
  const { p } = r;
  switch (p.kind) {
    case "history": {
      const f = parts(r);
      return { f, lines: [f.record, f.latest, ...f.lowest, f.queueRecord] };
    }
    case "prices": {
      const f = parts(r);
      return { f, lines: [...f.lowest, f.thirdParty, f.now] };
    }
    case "method": {
      const f = parts(r);
      if (p.route === "queue") return { f, lines: [f.queue, f.queueRecord] };
      return { f, lines: [f.now, f.record, f.latest, f.thirdParty] };
    }
    case "live": {
      const f = parts(r);
      return { f, lines: [f.now, f.queue, f.record, f.latest, ...f.lowest, f.thirdParty, f.queueRecord] };
    }
    case "compare":
    case "model":
    case "seller":
    case "offer":
    case "brand":
    case "card-brand":
    case "line": {
      // A pair reads like the card or retailer page it compares. The index of pairs has no scope.
      if (!p.model && !p.seller && !p.brand) return;
      const f = parts(r);
      return {
        f,
        lines: [f.now, f.queue, f.record, f.latest, ...f.lowest, f.thirdParty, f.queueRecord, f.numbers],
      };
    }
    default:
      return;
  }
}
export function recordSubject(r: Report) {
  return naming(r.p).subject;
}
export function recordFacts(r: Report) {
  return (selection(r)?.lines ?? []).filter(present);
}

// Extra questions for the page FAQ and its markup. Every answer repeats sentences from the list above, so the two
// can never disagree.
export function recordQuestions(r: Report): Pair[] {
  const picked = selection(r);
  if (!picked) return [];
  const { f, lines } = picked;
  const on = (line?: string) => !!line && lines.includes(line);
  const low = f.single ? f.lowest.filter(present)[0] : undefined;
  const pairs: (Pair | false | undefined)[] = [
    on(f.record) && [
      f.single && !f.plural
        ? "When was " + f.one + " last in stock" + f.where + "?"
        : "When did " + f.about + " last come back in stock?",
      f.latest ?? f.record!,
    ],
    on(low) && ["What is the lowest in-stock price on record for " + f.one + f.where + "?", low!],
    on(f.thirdParty) && ["How much do third-party sellers ask for " + f.one + f.where + "?", f.thirdParty!],
    on(f.queueRecord) &&
      r.p.route === "queue" && ["When did Best Buy last open a graphics card queue?", f.queueRecord!],
  ];
  return pairs.filter(present);
}
export const allQuestions = (r: Report): Pair[] => [...questions(r), ...recordQuestions(r), ...reportQuestion(r.p)];
