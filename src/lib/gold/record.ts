import { groupInfo, money, prices, shop } from "./catalog";
import { byKey } from "./listings";
import { scopeName } from "./pages";
import { type Pair, account, groupList, guides, recordDay } from "./buyer";
import { type Report, answer, cheapest, median, plural, span, spans, time } from "./report";

// The questions at the end of a gold page. Each answer is built from what the page itself shows: the readings of
// its listings and their record. Nothing here is a figure from anywhere else.
const none = "None on record yet. RestockWire began reading " + shop + " gold on " + recordDay + ".";
const alertAnswer = (what: string) =>
  "Choose Set up alerts, pick " +
  what +
  " and a price limit. One plan, $" +
  prices[0] +
  " a month, covers every group by email and Phone Push.";
const notASeller: Pair = [
  "Does RestockWire sell gold?",
  "No. RestockWire reports " + shop + "’s stock and prices and sends alerts. Orders are placed with " + shop + ".",
];
function lastRestock(r: Report) {
  const d = r.backs[0];
  if (!d) return none;
  return byKey.get(d.key)!.name + ", " + time(d.observed) + (d.price ? ", at " + money(d.price) : "") + ". " + plural(r.backs.length, "restock") + " on record.";
}
function sellOut(r: Report) {
  const done = spans(r);
  const mid = median(done.map((x) => x.sec));
  return mid === undefined ? none : span(mid) + " at the median, across " + plural(done.length, "restock") + " that sold out.";
}
export function allQuestions(r: Report): Pair[] {
  const { p } = r,
    what = scopeName(p);
  const picked = p.group ? groupInfo[p.group].short.toLowerCase() : "the groups you want";
  switch (p.kind) {
    case "guide":
      return guides[p.topic!].faq;
    case "guides":
      return [
        ["Where do I start?", "With how the alerts work, then price limits. Both take a minute."],
        ["Are the " + shop + " facts official?", "They describe what " + shop + " prints on its own listings. The listing is the authority."],
        notASeller,
      ];
    case "pricing":
      return [
        ["What does the plan cover?", "Every " + shop + " gold group: " + groupList + ", each with its own price limit."],
        ["Can I change groups later?", "Yes, in " + account + ". A change applies at once and the price stays the same."],
        ["Is reading the stock pages free?", "Yes. The pages are free to read. Alerts need the plan."],
        ["How do I cancel?", "In " + account + ", under Plan. Alerts run to the end of the paid period."],
      ];
    case "prices": {
      const low = cheapest(r);
      return [
        [
          "What is the lowest price per ounce for " + what + "?",
          low ? money(low.oz!) + " per troy ounce: the " + low.l.name + " at " + money(low.d!.price!) + "." : "The table fills in as " + shop + "’s prices are read.",
        ],
        ["Why do small bars cost more per ounce?", guides["price-per-ounce"].steps[1][1]],
        ["How is an alert’s price limit measured?", "As a percent over the lowest " + shop + " price for the same weight in the group."],
      ];
    }
    case "price-history":
      return [
        [
          "How often does " + shop + " change the price of " + what + "?",
          r.moves.length ? plural(r.moves.length, "change") + " on record since " + recordDay + "." : none,
        ],
        ["Does RestockWire show the market price of gold?", "No. The record holds " + shop + "’s own listed prices, reading by reading."],
        ["Does a price change trigger an alert?", "Only when a listing in stock drops to or under your limit. A rise never does."],
      ];
    case "restocks":
      return [
        ["When did " + shop + " last restock " + what + "?", lastRestock(r)],
        ["How long did restocks of " + what + " last?", sellOut(r)],
        ["How do I hear about the next one?", alertAnswer(picked)],
      ];
    case "sell-outs":
      return [
        ["How fast does " + what + " sell out?", sellOut(r)],
        ["Can an alert reserve a bar?", "No. An alert says a listing is back. Buying it is between you and " + shop + "."],
        ["How do I hear about the next restock?", alertAnswer(picked)],
      ];
    case "item": {
      const { l, d, oz } = r.rows[0];
      return [
        [
          "What does the " + l.name + " cost at " + shop + "?",
          d?.price ? money(d.price) + (oz ? ", which is " + money(oz) + " per troy ounce." : ".") : "The price shows here once " + shop + "’s price is read.",
        ],
        ["When did " + shop + " last restock it?", lastRestock(r)],
        ["What is " + shop + "’s item number?", l.sku + ". Search it on " + shop + "’s site to open the listing."],
        ["How do I get an alert for it?", alertAnswer(groupInfo[l.group].short.toLowerCase())],
      ];
    }
    default:
      return [
        ["Is " + what + " in stock at " + shop + " right now?", answer(r)],
        ["When did " + shop + " last restock " + what + "?", lastRestock(r)],
        ["How do I get an alert?", alertAnswer(picked)],
        notASeller,
      ];
  }
}
/** Dated sentences from the public readings of the page: what is on record, stated once each. */
export function recordFacts(r: Report): string[] {
  const out: string[] = [];
  if (["guide", "guides", "pricing"].includes(r.p.kind)) return out;
  const back = r.backs[0],
    move = r.moves[0],
    low = cheapest(r),
    done = spans(r);
  if (back) out.push("Last restock: " + byKey.get(back.key)!.name + ", " + time(back.observed) + (back.price ? ", " + money(back.price) : "") + ".");
  if (r.backs.length > 1) out.push(plural(r.backs.length, "restock") + " on record since " + recordDay + ".");
  const mid = median(done.map((x) => x.sec));
  if (mid !== undefined) out.push("Median time in stock after a restock: " + span(mid) + ", across " + plural(done.length, "restock") + ".");
  if (move) out.push("Last price change: " + move.l.name + ", " + money(move.from) + " to " + money(move.to) + ", " + time(move.at) + ".");
  if (low && r.rows.length > 1 && (back || move)) out.push("Lowest price per troy ounce now: " + money(low.oz!) + ", the " + low.l.name + ".");
  return out;
}
