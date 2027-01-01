import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { RestockInsights } from "@/components/account/RestockInsights";
import { gpuInsightsFrom } from "@/lib/gpu/memberRestocks";
import { defaults as gpuDefaults } from "@/lib/gpu/rules";
import { LASTS, PATTERN, easternOf, restocksFrom, shapes, spanOf, type Change, type Mark } from "@/lib/memberRestocks";
import { pokemonInsightsFrom } from "@/lib/pokemon/memberRestocks";
import { listings } from "@/lib/pokemon/catalog";
import { ps5InsightsFrom, ready as ps5Ready } from "@/lib/ps5/memberRestocks";
import { sellers as ps5Sellers } from "@/lib/ps5/catalog";
import { defaults as ps5Defaults } from "@/lib/ps5/rules";
import type { Reading } from "@/lib/ps5/signals";

// The guide link needs the app router; a plain anchor stands in for it here.
vi.mock("@/components/ui/PendingLink", () => ({
  PendingLink: (p: { href: string; className?: string; children?: unknown }) =>
    createElement("a", { href: p.href, className: p.className }, p.children as never),
}));

const T0 = Date.UTC(2026, 11, 29, 12, 0, 0); // 7 AM Eastern, a Tuesday
const min = 60_000;
const row = (observed: number, state: string, price: number | null = 64999, key = "a"): Change => ({
  key,
  route: "shipping",
  store: "",
  observed,
  state,
  price,
});
const positive = (s: string) => s === "available" || s === "low";
const marksOf = (rows: Change[]) => restocksFrom(rows, positive, () => true, () => "shop");

describe("restocks from a change history", () => {
  it("never counts a listing's first reading", () => {
    expect(marksOf([row(T0, "available"), row(T0 + min, "sold-out")])).toEqual([]);
  });
  it("counts sold out then in stock, and gives it no length: two change rows only say how far apart two readings were", () => {
    const marks = marksOf([row(T0, "sold-out"), row(T0 + min, "available"), row(T0 + 2 * min, "sold-out")]);
    expect(marks).toEqual([{ shop: "shop", at: T0 + min }]);
  });
  it("counts one restock while stock stays through a price or state change", () => {
    const marks = marksOf([
      row(T0, "sold-out"),
      row(T0 + min, "available"),
      row(T0 + 2 * min, "low"),
      row(T0 + 3 * min, "low", 59999),
      row(T0 + 5 * min, "sold-out"),
    ]);
    expect(marks).toEqual([{ shop: "shop", at: T0 + min }]);
  });
  it("does not count the same reading written a second time as another restock", () => {
    const marks = marksOf([
      row(T0, "sold-out"),
      row(T0 + min, "available"),
      row(T0 + 40 * min, "available"),
      row(T0 + 41 * min, "sold-out"),
    ]);
    expect(marks).toEqual([{ shop: "shop", at: T0 + min }]);
  });
  it("counts a restock while stock is still there", () => {
    expect(marksOf([row(T0, "sold-out"), row(T0 + min, "available")])).toEqual([{ shop: "shop", at: T0 + min }]);
  });
  it("keeps listings, routes and stores apart and drops what the member is not alerted for", () => {
    const rows = [row(T0, "sold-out", 64999, "a"), row(T0 + min, "sold-out", 64999, "b"), row(T0 + 2 * min, "available", 99999, "a")];
    expect(restocksFrom(rows, positive, (r) => (r.price ?? 0) <= 64999, () => "shop")).toEqual([]);
    expect(restocksFrom(rows, positive, () => true, () => undefined)).toEqual([]);
    expect(marksOf(rows)).toHaveLength(1);
  });
});

describe("a retailer's shape", () => {
  const names = { target: "Target", amazon: "Amazon" };
  const at = (n: number, shop = "target", extra: Partial<Mark> = {}): Mark => ({ shop, at: T0 + n * min, ...extra });
  it("reads hours and weekdays in Eastern time", () => {
    expect(easternOf(T0)).toEqual({ hour: 7, day: 2 });
    expect(easternOf(Date.UTC(2026, 11, 28, 4, 30))).toEqual({ hour: 23, day: 0 });
  });
  it("gives no row to a retailer with nothing on record and ignores unknown rows", () => {
    expect(shapes([], names)).toEqual([]);
    expect(shapes([at(0, "elsewhere")], names)).toEqual([]);
  });
  it("names a busiest hour only with enough restocks", () => {
    const few = shapes(Array.from({ length: PATTERN - 1 }, (_, i) => at(i)), names)[0];
    expect(few.own).toBe(PATTERN - 1);
    expect(few.peak).toBeNull();
    const enough = shapes(Array.from({ length: PATTERN }, (_, i) => at(i)), names)[0];
    expect(enough.peak).toBe(7);
    expect(enough.peakDay).toBeNull(); // one morning of record says nothing about weekdays
    const weeks = shapes(Array.from({ length: PATTERN }, (_, i) => at(i * 7 * 24 * 60)), names)[0];
    expect(weeks.peakDay).toBe(2);
    expect(enough.byHour[7]).toBe(PATTERN);
  });
  it("gives a typical length only with enough timed restocks, as the median, in bands", () => {
    const timed = (sec: number, i: number) => at(i * 10, "target", { end: T0 + i * 10 * min + sec * 1000 });
    expect(shapes([timed(30, 0), timed(40, 1)], names)[0].lasts).toBeNull();
    const s = shapes([timed(30, 0), timed(58, 1), timed(200, 2), timed(4000, 3), at(50)], names)[0];
    expect(LASTS).toBe(3);
    expect(s.lasts).toEqual({ n: 4, medianSec: 129, bands: [2, 1, 0, 1] });
  });
  it("draws reports apart: never counted as ours, never timed, and ours alone set the peak once there are enough", () => {
    const reports = Array.from({ length: 20 }, (_, i) => at(i + 600, "amazon", { reported: true, end: T0 }));
    const s = shapes([...reports, at(0, "amazon")], names)[0];
    expect([s.own, s.reported]).toEqual([1, 20]);
    expect(s.lasts).toBeNull();
    expect(s.peak).toBe(17); // 10 hours after 7 AM: the reports decide while ours are few
    expect(s.last).toBe(T0);
    const ours = Array.from({ length: PATTERN }, (_, i) => at(i, "amazon"));
    expect(shapes([...reports, ...ours], names)[0].peak).toBe(7);
  });
  it("says a length in the unit a person would", () => {
    expect([spanOf(58), spanOf(240), spanOf(9 * 3600), spanOf(3 * 86400)]).toEqual([
      { value: "<1", unit: "min" },
      { value: 4, unit: "min" },
      { value: 9, unit: "h" },
      { value: 3, unit: "d" },
    ]);
  });
});

describe("the member modules", () => {
  const reading = (key: string, observed: number, state: Reading["state"], price: number | null, route: Reading["route"] = "shipping", store = ""): Reading =>
    ({ key, route, store, state, price, seller: null, observed }) as Reading;
  const target = (n: number, state: Reading["state"], price = 89999) => reading("target:93620188", T0 + n * 1000, state, price);
  const burst = Array.from({ length: 6 }, (_, i) => [target(i * 600, "sold-out"), target(i * 600 + 60, "available"), target(i * 600 + 118, "sold-out")]).flat();

  it("PS5: only what the member's rules cover, one row per retailer, and a guide per watched retailer", () => {
    const data = ps5InsightsFrom(ps5Defaults(["pro"]), 5, burst, T0);
    expect(data.shapes.map((s) => [s.shop, s.own, s.lasts])).toEqual([["target", 6, null]]);
    expect(data.guides.map((g) => g.shop)).toEqual(ps5Sellers.filter((s) => s !== "costco"));
    expect(ps5InsightsFrom(ps5Defaults(["disc"]), 5, burst, T0).shapes).toEqual([]);
    expect(ps5InsightsFrom({ ...ps5Defaults(["pro"]), caps: { ...ps5Defaults().caps, pro: 80000 } }, 5, burst, T0).shapes).toEqual([]);
  });
  it("PS5: every retailer has three short steps", () => {
    for (const s of ps5Sellers) {
      expect(ps5Ready[s]).toHaveLength(3);
      for (const step of ps5Ready[s]) expect(step.title.length).toBeLessThanOrEqual(34);
    }
  });
  it("graphics cards: a first reading in stock is not a restock", () => {
    const rules = gpuDefaults(["5090"]);
    expect(gpuInsightsFrom(rules, 5, [], T0).shapes).toEqual([]);
    expect(gpuInsightsFrom(rules, 5, [], T0).guides).toHaveLength(6);
  });
  it("Pokemon: own restocks and earlier reports side by side, inside the member's products, retailers and price limit", () => {
    const l = listings.find((x) => x.store === "amazon")!;
    const other = listings.find((x) => x.store === "target" && x.product.id !== l.product.id)!;
    const archive = {
      from: "2026-09-27",
      to: "2026-12-21",
      online: [
        { listing: l.key, at: T0 - 86400000, kind: "alert" as const, cents: 5000, timed: true },
        { listing: l.key, at: T0 - 2 * 86400000, kind: "alert" as const, cents: 9000, timed: true },
        { listing: l.key, at: T0 - 3 * 86400000, kind: "preorder" as const, cents: null, timed: true },
        { listing: l.key, at: T0 - 4 * 86400000, kind: "direct" as const, cents: null, timed: false },
        { listing: other.key, at: T0, kind: "alert" as const, cents: null, timed: true },
      ],
      access: [],
      local: [],
      quotes: [],
    };
    const snap = {
      asOf: T0 + 1,
      since: T0 - 5 * 86400000,
      local: [],
      events: [
        { l, time: T0, price: 5000, msrp: null, window: null, prior: false },
        { l, time: T0 - 1000, price: 5000, msrp: null, window: null, prior: true },
      ],
    };
    const member = { ids: [l.product.id], caps: { [l.product.id]: 6000 }, excludedRetailers: [], nearby: null };
    const data = pokemonInsightsFrom(member, snap, T0, archive);
    const amazon = data.shapes.find((s) => s.shop === "amazon")!;
    expect([amazon.own, amazon.reported, amazon.lasts]).toEqual([1, 1, null]);
    expect(data.shapes.some((s) => s.shop === "target")).toBe(false);
    expect(data.reports).toBe("Sep 27 \u2013 Dec 21");
    expect(data.guides.map((g) => g.shop)).toEqual(l.product.stores.filter((s) => ["target", "walmart", "amazon", "costco"].includes(s)).sort((a, b) => ["target", "walmart", "amazon", "costco"].indexOf(a) - ["target", "walmart", "amazon", "costco"].indexOf(b)));
    expect(pokemonInsightsFrom({ ...member, excludedRetailers: ["amazon"] }, snap, T0, archive).shapes.some((s) => s.shop === "amazon")).toBe(false);
    expect(pokemonInsightsFrom(member, null, T0, archive).since).toBeNull();
  });
});

describe("the modules on the page", () => {
  const names = { target: "Target" };
  const marks: Mark[] = Array.from({ length: 6 }, (_, i) => ({ shop: "target", at: T0 + i * 600_000, end: T0 + i * 600_000 + 58_000 }));
  const guides = [{ shop: "target", name: "Target", steps: ps5Ready.target, href: "/ps5/us/retailers/target" }];
  const html = (data: Parameters<typeof RestockInsights>[0]["data"]) => renderToStaticMarkup(createElement(RestockInsights, { data }));

  it("draws three folded rows that carry the one number each", () => {
    const out = html({ at: T0, shapes: shapes(marks, names), guides, since: T0 });
    expect(out).toContain("Buy it in time");
    expect(out).toContain("When it restocks");
    expect(out).toContain("How long it lasts");
    expect(out).toContain("Target \u00b7 7 AM ET");
    expect(out).toContain("Target \u00b7 &lt;1 min");
    expect(out).not.toMatch(/\d s\b/);
    expect(out.match(/aria-expanded="false"/g)?.length).toBe(3);
  });
  it("draws no row for what the record does not hold, and nothing at all for an empty member", () => {
    const out = html({ at: T0, shapes: [], guides, since: null });
    expect(out).toContain("Buy it in time");
    expect(out).not.toContain("When it restocks");
    expect(out).not.toContain("How long it lasts");
    expect(html({ at: T0, shapes: [], guides: [], since: null })).toBe("");
  });
  it("says nothing about checks, intervals, gaps or failures", () => {
    const out = html({ at: T0, shapes: shapes(marks, names), guides, since: T0 }).toLowerCase();
    for (const word of ["gap", "outage", "delay", "unavailable", "failed", "every 3", "every 15", "interval", "!"])
      expect(out.includes(">" + word) || out.includes(" " + word + " ") || (word === "!" && />[^<]*!/.test(out))).toBe(false);
  });
});
