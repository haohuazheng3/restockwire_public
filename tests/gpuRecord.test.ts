// The "On record" block and the questions built from it. Every sentence comes from public readings in the scope of
// its page, and a page with nothing on record says nothing.
import { describe, expect, it } from "vitest";
import { brandNames, brands } from "../src/lib/gpu/catalog";
import { listed, offers as catalog } from "../src/lib/gpu/listings";
import { corePages, pageFor } from "../src/lib/gpu/pages";
import { report } from "../src/lib/gpu/report";
import { allQuestions, recordFacts, recordQuestions, recordSubject } from "../src/lib/gpu/record";
import { schema } from "../src/lib/gpu/seo";
import { reading, type Reading } from "../src/lib/gpu/signals";
import type { Snapshot } from "../src/lib/gpu/snapshot";
import { at, day, empty, minute, offers as o, sample } from "./gpuSample";

const page = (path: string) => {
  const p = pageFor(path);
  if (!p) throw new Error("no page " + path);
  return p;
};
const facts = (path: string, data: Snapshot = sample()) => recordFacts(report(page(path), data));
const asked = (path: string, data: Snapshot = sample()) => recordQuestions(report(page(path), data));
const newegg = "/gpu/us/cards/rtx-5090/newegg";

describe("graphics card record sentences come from the public readings in scope", () => {
  it("states current stock, restocks, prices and third-party offers for one card at one retailer", () => {
    const lines = facts(newegg);
    const tracked = listed("newegg", "5090");
    expect(lines[0]).toBe(
      "At the last check, Dec 30, 2026, 9:59 AM ET, 2 RTX 5090 listings at Newegg were in stock from the retailer itself: " +
        o.ne5090.name +
        " ($2,899.99) and " +
        o.ne5090b.name +
        " ($3,099.99). 1 was sold out, 1 had only a third-party offer and 1 was not sold online.",
    );
    expect(lines).toContain(
      "Since Dec 20, 2026, RestockWire has recorded 3 restocks from a retailer itself for the RTX 5090 at Newegg.",
    );
    expect(lines).toContain(
      "The latest restock on record for the RTX 5090 at Newegg is " +
        o.ne5090.name +
        ", first seen Dec 30, 2026, 9:59 AM ET at $2,899.99.",
    );
    expect(lines).toContain(
      "The lowest in-stock price on record for the RTX 5090 at Newegg is $2,799.99, $800.99 (40%) over NVIDIA’s $1,999.00 price: " +
        o.ne5090.name +
        " on Dec 27, 2026.",
    );
    expect(lines).toContain(
      "Since Dec 30, 2026, third-party offers on record for the RTX 5090 at Newegg have been priced at $4,599.00. The lowest is $2,600.00 (130%) over NVIDIA’s $1,999.00 price. They never trigger an alert.",
    );
    const makers = brands
      .map((b) => [tracked.filter((x) => x.brand === b).length, brandNames[b]] as const)
      .filter(([n]) => n)
      .map(([n, name]) => n + " " + name);
    expect(lines.at(-1)).toBe(
      "RestockWire tracks " +
        tracked.length +
        " RTX 5090 listings at Newegg: " +
        makers.slice(0, -1).join(", ") +
        " and " +
        makers.at(-1) +
        ".",
    );
    // One retailer: no other retailer is named, and the Best Buy queue is not this page's business.
    expect(lines.join(" ")).not.toMatch(/Best Buy|Amazon|Walmart|ASUS Store|Zotac Store|queue/);
    expect(recordSubject(report(page(newegg), sample()))).toBe("RTX 5090 at Newegg");
    expect(asked(newegg).map(([q]) => q)).toEqual([
      "When was the RTX 5090 last in stock at Newegg?",
      "What is the lowest in-stock price on record for the RTX 5090 at Newegg?",
      "How much do third-party sellers ask for the RTX 5090 at Newegg?",
    ]);
  });

  it("never counts a marketplace seller, a stale reading or a sold-out price as stock", () => {
    const walmart = facts("/gpu/us/cards/rtx-5080/walmart");
    expect(walmart[0]).toBe(
      "At the last check, Dec 30, 2026, 9:58 AM ET, no RTX 5080 listing at Walmart was in stock from the retailer itself. The listing had only a third-party offer.",
    );
    expect(walmart.join(" ")).toContain(
      "Since Dec 20, 2026, RestockWire has recorded no restock from a retailer itself for the RTX 5080 at Walmart.",
    );
    expect(walmart.join(" ")).toContain(
      "third-party offers on record for the RTX 5080 at Walmart have ranged from $1,899.00 to $2,050.00.",
    );
    expect(walmart.join(" ")).not.toMatch(/latest restock|lowest in-stock price/);
    expect(asked("/gpu/us/cards/rtx-5080/walmart").map(([q]) => q)).toEqual([
      "When was the RTX 5080 last in stock at Walmart?",
      "How much do third-party sellers ask for the RTX 5080 at Walmart?",
    ]);
    // The only Amazon RTX 5080 reading is three hours old: it is neither current stock nor on the record.
    const amazon = facts("/gpu/us/cards/rtx-5080/amazon");
    expect(amazon.join(" ")).not.toMatch(/At the last check|\$1,199\.99|latest restock/);
    // A sold-out page that still shows a price lower than every restock is not the lowest in-stock price.
    const out = facts("/gpu/us/cards/rtx-5090/walmart").join(" ");
    expect(out).toContain(
      "no RTX 5090 listing at Walmart was in stock from the retailer itself. One listing was sold out.",
    );
    expect(out).not.toContain("$2,499.00");
    expect(facts("/gpu/us/retailers/zotac-store")[0]).toBe(
      "At the last check, Dec 30, 2026, 9:59 AM ET, no graphics card listing at the Zotac Store was in stock from the retailer itself. 1 was sold out and 1 was not sold online.",
    );
    const card = facts("/gpu/us/cards/rtx-5090").join(" ");
    expect(card).toContain("The lowest in-stock price on record for the RTX 5090 is $2,799.99");
    expect(card).not.toContain("$2,499.00");
    expect(card).toContain(
      "third-party offers on record for the RTX 5090 at Newegg and Amazon have ranged from $4,599.00 to $5,200.00.",
    );
  });

  it("reports the Best Buy queue apart from shipping stock", () => {
    const queue = facts("/gpu/us/ways-to-buy/queue");
    expect(queue).toEqual([
      "Best Buy showed an open queue on 1 graphics card listing at the last check, Dec 30, 2026, 9:59 AM ET: " +
        o.fe5090.name +
        ".",
      "Since Dec 20, 2026, RestockWire has recorded 2 Best Buy queue openings for graphics cards. The latest was " +
        o.fe5090.name +
        " on Dec 30, 2026, 9:59 AM ET.",
    ]);
    expect(asked("/gpu/us/ways-to-buy/queue")).toEqual([
      ["When did Best Buy last open a graphics card queue?", queue[1]],
    ]);
    const shop = facts("/gpu/us/retailers/best-buy").join(" ");
    // The retailer of the page is not repeated after "Best Buy queue openings".
    expect(shop).toContain("has recorded 2 Best Buy queue openings for graphics cards. The latest was");
    expect(shop).toContain(
      "3 restocks from a retailer itself for graphics cards at Best Buy: 2 for the RTX 5080 and 1 for the RTX 5090.",
    );
    // A queue opening is not a restock: the shipping record counts only listings the retailer itself had to buy.
    const founders = facts("/gpu/us/cards/rtx-5090/models/nvidia-founders-edition").join(" ");
    expect(founders).toContain(
      "no RTX 5090 Founders Edition listing was in stock from the retailer itself. The listing was sold out.",
    );
    expect(founders).toContain("recorded no restock from a retailer itself for the RTX 5090 Founders Edition.");
    expect(founders).toContain("recorded 2 Best Buy queue openings for the RTX 5090 Founders Edition.");
    const closed = sample();
    closed.current.set(o.fe5090.key + ":queue:", reading(o.fe5090, "queue", at - 20_000, "closed", 199900, "Best Buy"));
    expect(facts("/gpu/us/ways-to-buy/queue", closed)[0]).toBe(
      "Best Buy showed no open queue on 3 tracked graphics card listings at the last check, Dec 30, 2026, 9:59 AM ET.",
    );
    expect(facts("/gpu/us/ways-to-buy/shipping").join(" ")).not.toMatch(/queue/);
  });

  it("orders each page's sentences for its own question", () => {
    const history = facts("/gpu/us/restock-history/rtx-5090");
    expect(history[0]).toMatch(
      /^Since Dec 20, 2026, RestockWire has recorded 5 restocks from a retailer itself for the RTX 5090: 3 at Newegg, 1 at Best Buy and 1 at the ASUS Store\.$/,
    );
    expect(history.join(" ")).not.toMatch(/At the last check|RestockWire tracks/);
    const prices = facts("/gpu/us/prices");
    expect(
      prices.slice(0, 3).every((line) => line.startsWith("The lowest in-stock price on record for the RTX 50")),
    ).toBe(true);
    expect(prices.at(-1)).toMatch(
      /^At the last check, Dec 30, 2026, 9:59 AM ET, 8 graphics card listings were in stock/,
    );
    const brand = facts("/gpu/us/brands/asus").join(" ");
    expect(brand).toContain("The lowest in-stock price on record for an ASUS RTX 5090 is $2,799.99");
    expect(brand).toContain("The lowest in-stock price on record for an ASUS RTX 5070 is $579.99");
    const pair = facts("/gpu/us/compare/best-buy-vs-newegg").join(" ");
    expect(pair).toContain(
      "7 restocks from a retailer itself for graphics cards at Best Buy and Newegg: 4 at Newegg and 3 at Best Buy.",
    );
    expect(pair).not.toMatch(/Amazon|Walmart|ASUS Store|Zotac Store/);
    const cards = facts("/gpu/us/compare/rtx-5080-vs-rtx-5070").join(" ");
    expect(cards).not.toMatch(/RTX 5090/);
    expect(recordSubject(report(page("/gpu"), sample()))).toBe("graphics cards");
    expect(recordSubject(report(page("/gpu/us/cards/rtx-5090/brands/asus"), sample()))).toBe("ASUS RTX 5090 cards");
  });

  it("leaves guides, plan and index pages alone and says nothing without a record", () => {
    for (const path of [
      "/gpu/help/stock-checks",
      "/gpu/help/over-msrp",
      "/gpu/help",
      "/gpu/pricing",
      "/gpu/us/compare",
      "/gpu/us",
      "/gpu/us/cards",
      "/gpu/us/retailers",
      "/gpu/us/brands",
      "/gpu/us/ways-to-buy",
    ]) {
      expect(facts(path), path).toEqual([]);
      expect(asked(path), path).toEqual([]);
    }
    for (const p of corePages) {
      const r = report(p, empty());
      expect(recordFacts(r).length, p.path).toBeLessThan(2);
      expect(recordQuestions(r), p.path).toEqual([]);
    }
    // Current readings without any history: the block describes the check and invents no record.
    const fresh = sample();
    const only: Snapshot = { at, current: fresh.current, past: [], restocks: [] };
    for (const p of corePages) {
      const text = recordFacts(report(p, only)).join(" ");
      expect(text, p.path).not.toMatch(/Since |on record|restock/);
      expect(recordQuestions(report(p, only)), p.path).toEqual([]);
    }
    expect(facts(newegg, only)).toHaveLength(2);
    // A record of sold-out readings is a record with no restock, stated as such.
    const dry: Snapshot = {
      at,
      current: new Map(),
      past: fresh.past.filter((x) => x.state === "sold-out"),
      restocks: [],
    };
    expect(facts("/gpu/us/restock-history/rtx-5090", dry)).toEqual([
      "Since Dec 21, 2026, RestockWire has recorded no restock from a retailer itself for the RTX 5090.",
    ]);
  });

  it("does not call a listing found in stock at the first reading a restock, and still keeps its price", () => {
    const data = sample();
    // Every in-stock stretch of the RTX 5070 at Amazon becomes a first reading or a price change: none came back.
    const flat = {
      ...data,
      restocks: data.restocks.map((x) => (x.key.startsWith("amazon:") ? { ...x, back: false } : x)),
    };
    const lines = facts("/gpu/us/cards/rtx-5070/amazon", flat).join(" ");
    expect(lines).toContain("RestockWire has recorded no restock from a retailer itself for the RTX 5070 at Amazon.");
    expect(lines).not.toContain("The latest restock on record");
    expect(lines).toContain("The lowest in-stock price on record for the RTX 5070 at Amazon is $579.99");
    const r = report(pageFor("/gpu/us/restock-history/rtx-5070/amazon")!, flat);
    expect(r.returns.length).toBe(0);
    expect(r.latestHit).toBeUndefined();
    expect(r.restocks.length).toBe(2);
    expect(r.prices.length).toBe(2);
  });

  it("counts a restock once per stretch and follows new rows of the record", () => {
    const before = facts("/gpu/us/cards/rtx-5070/amazon").join(" ");
    expect(before).toContain("recorded 2 restocks from a retailer itself for the RTX 5070 at Amazon.");
    const extra: Reading[] = [
      reading(o.am5070, "shipping", at - 4 * day, "available", 54900, "Amazon.com"),
      reading(o.am5070, "shipping", at - 4 * day + 3 * minute, "sold-out", 54900, "Amazon.com"),
      // The same listing through a marketplace seller a day later: on the record, never a restock.
      reading(o.am5070, "shipping", at - 3 * day, "marketplace", 79900, "Example merchant"),
    ];
    const after = facts("/gpu/us/cards/rtx-5070/amazon", sample(extra)).join(" ");
    expect(after).toContain("recorded 3 restocks from a retailer itself for the RTX 5070 at Amazon.");
    expect(after).toContain(
      "The lowest in-stock price on record for the RTX 5070 at Amazon is $549.00, at NVIDIA’s $549.00 price: " +
        o.am5070.name +
        " on Dec 26, 2026.",
    );
    expect(after).toContain(
      "Since Dec 27, 2026, third-party offers on record for the RTX 5070 at Amazon have been priced at $799.00. The lowest is $250.00 (46%) over NVIDIA’s $549.00 price.",
    );
    // A reading for a listing that is not in the catalog is ignored everywhere.
    const stray = { ...extra[0], key: "amazon:B000000000", observed: at - 1000, price: 100 };
    const data = sample([stray]);
    for (const p of corePages) expect(recordFacts(report(p, data)).join(" "), p.path).not.toContain("$1.00");
    expect(catalog.some((x) => x.key === stray.key)).toBe(false);
  });

  it("answers every added question with sentences from the list, in two sentences or fewer", () => {
    const data = sample();
    let blocks = 0;
    for (const p of corePages) {
      const r = report(p, data);
      const lines = recordFacts(r);
      if (lines.length >= 2) blocks++;
      for (const line of lines) {
        expect(line, p.path).not.toMatch(/undefined|NaN|null|\[object|fastest|!|  |typically|usually/);
        expect(line.endsWith("."), p.path + ": " + line).toBe(true);
        // A count agrees with its noun. A number that ends a product name is not a count: ROG Astral Edition 20.
        expect(line, p.path).not.toMatch(/(?<![\d,.$]|RTX )\b1 (?:more )?(?:restocks|listings|openings)\b/);
        expect(line, p.path).not.toMatch(
          /(?<![\d,.$]|RTX |Edition )(?:0|[2-9]|[1-9]\d{1,2}) (?:more )?(?:restock|listing|opening)\b/,
        );
      }
      expect(new Set(lines).size, p.path).toBe(lines.length);
      for (const [q, a] of recordQuestions(r)) {
        expect(q.endsWith("?"), q).toBe(true);
        expect(q, p.path).not.toMatch(/ {2}|undefined/);
        const used = lines.filter((line) => a.includes(line));
        expect(used.join(" "), p.path + ": " + q).toBe(a);
        expect(used.length, p.path + ": " + q).toBeLessThanOrEqual(2);
      }
      const all = allQuestions(r);
      expect(new Set(all.map(([q]) => q)).size, p.path).toBe(all.length);
      const faq = (schema(r)["@graph"] as { "@type": string; mainEntity?: { name: string }[] }[]).find(
        (g) => g["@type"] === "FAQPage",
      );
      expect(
        faq?.mainEntity?.map((q) => q.name),
        p.path,
      ).toEqual(all.map(([q]) => q));
    }
    expect(blocks).toBeGreaterThan(60);
  });
});
