// The gold catalog, a member's rules, the price limit per weight, what Costco's answers mean, the setup draft and
// the words of an alert. No network and no database.
import { describe, expect, it } from "vitest";
import { start, pack, draftLife } from "../src/components/gold/draft";
import { groups, groupInfo, mintNames, money, perOunce, prices as plans, publicDelay, shelfLife } from "../src/lib/gold/catalog";
import { notice, mailOf, pushOf } from "../src/lib/gold/delivery";
import { capOf, capShort, capWords, limitAt, percentOf, presets, sliderTop } from "../src/lib/gold/limits";
import { inGroup, listings, weights } from "../src/lib/gold/listings";
import { baseKey, baseOf, matches, ounceBase, shownWeights } from "../src/lib/gold/match";
import { anyCap, defaults, matchesPlan, normalizeRules, validRules } from "../src/lib/gold/rules";
import { pricesOf, productAnswer, reading, stockOf } from "../src/lib/gold/signals";

const T = Date.UTC(2027, 0, 10, 15);
const oz = inGroup("oz-bars"),
  small = inGroup("small-bars"),
  large = inGroup("large-bars"),
  coins = inGroup("coins");
const five = small.filter((l) => l.weightSlug === "5-g"),
  quarter = small.filter((l) => l.weightSlug === "25-g");

describe("the gold catalog", () => {
  it("holds gold bars and gold coins only, each once, under Costco's own name and item number", () => {
    expect(listings).toHaveLength(97);
    expect(new Set(listings.map((l) => l.sku)).size).toBe(97);
    expect(new Set(listings.map((l) => l.slug)).size).toBe(97);
    for (const l of listings) {
      expect(l.sku, l.name).toMatch(/^\d{7}$/);
      expect(l.key).toBe("costco:" + l.sku);
      expect(l.name, l.sku).toMatch(/gold/i);
      expect(l.name, l.sku).not.toMatch(/silver|platinum|palladium/i);
      expect(l.grams, l.sku).toBeGreaterThan(2);
      expect(l.mint in mintNames, l.sku).toBe(true);
      expect(l.url).toBe("https://www.costco.com/CatalogSearch?keyword=" + l.sku);
    }
  });
  it("sorts every listing into one of four groups by kind and weight", () => {
    expect([oz.length, small.length, large.length, coins.length]).toEqual([40, 26, 22, 9]);
    for (const l of oz) expect(l.kind === "bar" && l.weightSlug === "1-oz", l.sku).toBe(true);
    for (const l of small) expect(l.kind === "bar" && l.grams < 31.1, l.sku).toBe(true);
    for (const l of large) expect(l.kind === "bar" && l.grams >= 50, l.sku).toBe(true);
    for (const l of coins) expect(l.kind, l.sku).toBe("coin");
    expect(weights).toHaveLength(12);
    expect(weights.map((w) => w.grams)).toEqual([...weights.map((w) => w.grams)].sort((a, b) => a - b));
    for (const g of groups) expect(groupInfo[g].name.length).toBeGreaterThan(5);
  });
  it("has one plan, a five-minute public delay and a shelf life longer than a resting round", () => {
    expect(plans).toEqual([10]);
    expect(publicDelay).toBe(300_000);
    expect(shelfLife(false)).toBeGreaterThan(30 * 60_000 + publicDelay);
    expect(shelfLife(true)).toBeGreaterThan(5 * 60_000 + publicDelay);
    expect(money(456399)).toBe("$4,563.99");
    expect(perOunce(79999, 5)).toBe(497650);
  });
});

describe("a member's gold rules", () => {
  it("are one to four groups, each with a limit of 0 to 50 percent or any price", () => {
    const r = defaults(["oz-bars"]);
    expect(validRules(r)).toBe(true);
    expect(r.caps).toEqual({ "oz-bars": 5, "small-bars": 5, "large-bars": 5, coins: 5 });
    expect(validRules(defaults([]))).toBe(false);
    expect(validRules(defaults(["oz-bars", "oz-bars"]))).toBe(false);
    expect(validRules({ ...r, groups: ["silver"] })).toBe(false);
    expect(validRules({ ...r, caps: { ...r.caps, coins: 51 } })).toBe(false);
    expect(validRules({ ...r, caps: { ...r.caps, coins: -1 } })).toBe(false);
    expect(validRules({ ...r, caps: { ...r.caps, coins: 2.5 } })).toBe(false);
    expect(validRules({ ...r, caps: { ...r.caps, coins: anyCap } })).toBe(true);
    expect(validRules({ groups: ["coins"] })).toBe(false);
    expect(normalizeRules(defaults(["coins", "oz-bars"])).groups).toEqual(["oz-bars", "coins"]);
    expect(matchesPlan(defaults([...groups]), 10)).toBe(true);
    expect(matchesPlan(r, 5 as never)).toBe(false);
  });
  it("shows a limit as a preset, a percent and, once a price is known, dollars for a named weight", () => {
    expect(presets.map((p) => p.label)).toEqual(["Lowest", "+2%", "+5%", "+10%", "Any"]);
    expect(sliderTop).toBe(20);
    expect([capOf(null), capOf(5), capOf(80), capOf(-3)]).toEqual([anyCap, 5, 50, 0]);
    expect([percentOf(anyCap), percentOf(7)]).toEqual([null, 7]);
    expect(limitAt(456399, 5)).toBe(479219);
    expect(capWords(5, 456399, "1 oz")).toBe("1 oz up to $4,792.19");
    expect(capWords(5)).toBe("Lowest price +5%");
    expect(capWords(0)).toBe("Lowest price only");
    expect(capWords(anyCap, 456399)).toBe("Any price");
    expect([capShort(0), capShort(5), capShort(anyCap)]).toEqual(["Lowest", "+5%", "Any price"]);
  });
});

describe("the price limit compares a listing with Costco's lowest price for the same weight", () => {
  const at = (l: (typeof listings)[number], state: "available" | "sold-out", price: number | null, moved = 0) => ({
    ...reading(l, T - 60_000, state, price),
    moved,
  });
  it("takes the lowest price from the listings Costco is pricing now", () => {
    // In stock wins over a sold-out listing's older, lower price.
    const rows = [at(oz[0], "sold-out", 400000), at(oz[1], "available", 460000), at(oz[2], "available", 455000)];
    expect(baseOf(rows, T)[baseKey(oz[0])]).toBe(455000);
    // Nothing in stock: the listings repriced in the last two weeks.
    const moved = [at(oz[0], "sold-out", 400000), at(oz[1], "sold-out", 461000, T - 86400_000)];
    expect(baseOf(moved, T)[baseKey(oz[0])]).toBe(461000);
    // A price that last moved three weeks ago no longer counts as current.
    const seed = oz.find((l) => l.seed)!,
      rest = oz.find((l) => !l.seed)!;
    const stale = [at(rest, "sold-out", 400000, T - 21 * 86400_000), at(seed, "sold-out", 462000)];
    expect(baseOf(stale, T)[baseKey(seed)]).toBe(462000);
    // No price, a listing Costco dropped and an unread listing never set the figure.
    expect(baseOf([at(oz[0], "available", null), { ...at(oz[1], "sold-out", 1), state: "unavailable" as const }], T)).toEqual({});
  });
  it("keeps each weight and each group apart", () => {
    const rows = [at(five[0], "available", 79999), at(quarter[0], "available", 370000), at(oz[0], "available", 455000), at(coins[0], "available", 470000)];
    const base = baseOf(rows, T);
    expect(base).toEqual({ "small-bars:5-g": 79999, "small-bars:25-g": 370000, "oz-bars:1-oz": 455000, "coins:1-oz": 470000 });
    // A 5 gram bar costs more per ounce than a 25 gram one, and still matches: it is compared with 5 gram bars.
    expect(perOunce(79999, 5)).toBeGreaterThan(perOunce(370000, 25) * 1.05);
    const r = defaults(["small-bars", "coins"]);
    expect(matches(r, at(five[0], "available", 79999), base)).toBe(true);
    expect(matches(r, at(five[1], "available", 83998), base)).toBe(true);
    expect(matches(r, at(five[1], "available", 84000), base)).toBe(false);
    expect(matches(r, at(coins[1], "available", 470000), base)).toBe(true);
    // Not picked, not in stock, no price, no price of that weight to compare with.
    expect(matches(r, at(oz[0], "available", 455000), base)).toBe(false);
    expect(matches(r, at(five[0], "sold-out", 79999), base)).toBe(false);
    expect(matches(r, at(five[0], "available", null), base)).toBe(false);
    const ten = small.find((l) => l.weightSlug === "10-g")!;
    expect(matches(r, at(ten, "available", 150000), base)).toBe(false);
    // "Any price" needs neither.
    const any = { ...r, caps: { ...r.caps, "small-bars": anyCap } };
    expect(matches(any, at(ten, "available", null), base)).toBe(true);
    expect(matches({ ...r, caps: { ...r.caps, "small-bars": 0 } }, at(five[1], "available", 80000), base)).toBe(false);
    expect(shownWeights("small-bars", base).map((w) => w.name)).toEqual(["5 g", "25 g"]);
    expect(shownWeights("large-bars", base)).toEqual([]);
    expect(ounceBase("small-bars", base)).toBe(perOunce(370000, 25));
    expect(ounceBase("large-bars", base)).toBeUndefined();
  });
});

describe("Costco's answers", () => {
  const stock = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ itemNumber: "1942925", isAvailable: false, ffmCenter: "10151", errorParam: {}, ...over });
  it("reads a stock answer as in stock, sold out or no longer listed, and anything else as no reading", () => {
    expect(stockOf(stock(), "1942925")).toBe("sold-out");
    expect(stockOf(stock({ isAvailable: true }), "1942925")).toBe("available");
    expect(stockOf(stock({ ffmCenter: "0", errorParam: { Reason: "No Data Found" } }), "1942925")).toBe("unavailable");
    // No fulfilment centre: a wrong client setting that says "false" for every item. Never stock, never sold out.
    expect(stockOf(stock({ ffmCenter: "0" }), "1942925")).toBe("unknown");
    expect(stockOf(stock({ ffmCenter: "0", isAvailable: true }), "1942925")).toBe("unknown");
    expect(stockOf(stock(), "1943308")).toBe("unknown");
    expect(stockOf(stock({ isAvailable: "true" }), "1942925")).toBe("unknown");
    expect(stockOf(stock({ errorParam: { Reason: "Throttled" } }), "1942925")).toBe("unknown");
    expect(stockOf(stock({ errors: [{}] }), "1942925")).toBe("unknown");
    expect(stockOf("<html>Access Denied</html>", "1942925")).toBe("unknown");
    expect(stockOf("", "1942925")).toBe("unknown");
  });
  it("reads prices per item number and leaves out anything that is not a sane price", () => {
    const body = JSON.stringify({
      data: {
        products: {
          catalogData: [
            { itemNumber: "1942925", priceData: { price: "4563.99" } },
            { itemNumber: "1943308", priceData: { price: 799.5 } },
            { itemNumber: "2053302", priceData: { price: "0.00" } },
            { itemNumber: "2052059", priceData: { price: "call" } },
            { itemNumber: "2052058", priceData: {} },
            { itemNumber: "abc", priceData: { price: "10.00" } },
            { itemNumber: "1801206" },
            null,
          ],
        },
      },
    });
    expect([...pricesOf(body)]).toEqual([
      ["1942925", 456399],
      ["1943308", 79950],
    ]);
    expect(productAnswer(body)).toBe(true);
    expect(productAnswer(JSON.stringify({ data: { products: null } }))).toBe(false);
    expect(productAnswer("Access Denied")).toBe(false);
    expect(pricesOf("Access Denied").size).toBe(0);
    expect(pricesOf(JSON.stringify({ errors: [{ message: "x" }] })).size).toBe(0);
  });
});

describe("the setup draft", () => {
  it("starts from the tapped group, and picks a kept draft up only on resume and only for four hours", () => {
    expect(start("")).toEqual({ r: defaults([]), step: 1, focus: undefined });
    expect(start("?setup=start&group=coins")).toEqual({ r: defaults(["coins"]), step: 1, focus: "coins" });
    expect(start("?group=silver").r.groups).toEqual([]);
    const kept = pack({ r: { ...defaults(["oz-bars", "coins"]), caps: { ...defaults().caps, coins: anyCap } }, step: 3 }, T);
    expect(start("?setup=resume", kept, T + 60_000)).toMatchObject({ step: 3, r: { groups: ["oz-bars", "coins"] } });
    expect(start("?setup=resume", kept, T + 60_000).r.caps.coins).toBe(anyCap);
    expect(start("?setup=start", kept, T + 60_000).step).toBe(1);
    expect(start("?setup=resume", kept, T + draftLife + 1).step).toBe(1);
    expect(start("?setup=resume", "{not json", T).step).toBe(1);
    expect(start("?setup=resume", JSON.stringify({ at: T, r: { groups: ["silver"] }, step: 2 }), T).step).toBe(1);
  });
});

describe("the words of a gold alert", () => {
  it("names the group and Costco in the title, Costco's own listing name and price in the body", () => {
    const l = oz[0];
    const n = notice({ ...reading(l, T, "available", 456399) });
    expect(n).toEqual({
      title: "1 oz bars · In stock at Costco",
      body: l.name + " · $4,563.99",
      path: "/api/gold/go?offer=" + encodeURIComponent(l.key),
      cta: "View at Costco",
    });
    expect(notice(reading(l, T, "available", null)).body).toBe(l.name);
    const mail = mailOf(n);
    expect(mail.subject).toBe(n.title);
    expect(mail.text).toContain(n.body);
    expect(mail.text).toContain("https://restockwire.com/api/gold/go?offer=costco%3A" + l.sku);
    expect(mail.text).toContain("Manage alerts at https://restockwire.com/account/gold");
    expect(mail.html).toContain("Costco gold");
    expect(mail.html + mail.text).not.toMatch(/undefined|PickupChecker|fastest|warehouse/i);
    const push = pushOf(n, "abc", T);
    expect(push).toMatchObject({ v: 1, kind: "restock", title: n.title, body: n.body, url: n.path, tag: "gold-abc" });
    expect(push.at).toBe(new Date(T).toISOString());
  });
});
