// Earlier dated reports on PS5 and graphics card pages (src/lib/earlierReports.ts, the two reportArchive.ts files
// and scripts/ops/restock-reports-import.ts). They come from outside RestockWire's own checks: a page shows them in
// their own section, labeled as reports, and no count of the record includes one.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Reports as GpuReports } from "../src/components/gpu/Reports";
import { Reports as Ps5Reports } from "../src/components/ps5/Reports";
import {
  type Packed,
  groupBy,
  kindLabel,
  reportSentence,
  reportSpan,
  reportTime,
  storeLabel,
  summarize,
  unpack,
} from "../src/lib/earlierReports";
import { byKey as gpuByKey, offers as gpuOffers } from "../src/lib/gpu/listings";
import { corePages as gpuPages, pageFor as gpuPage } from "../src/lib/gpu/pages";
import { offerSlug, skuPath } from "../src/lib/gpu/paths";
import * as gpu from "../src/lib/gpu/reportArchive";
import gpuData from "../src/lib/gpu/reports.json";
import { byKey as ps5ByKey } from "../src/lib/ps5/catalog";
import { allPages as ps5Pages, pageFor as ps5Page } from "../src/lib/ps5/pages";
import * as ps5 from "../src/lib/ps5/reportArchive";
import ps5Data from "../src/lib/ps5/reports.json";

const at = (iso: string) => Date.parse(iso) / 1000;
const sample: Packed = {
  from: "2026-11-01",
  to: "2026-11-03",
  keys: ["shop-a:1", "shop-b:2"],
  online: [
    [1, at("2026-11-03T15:15:00Z"), 0, null, 3],
    [0, at("2026-11-02T14:00:00Z"), 0, 49999, 3],
    [0, at("2026-11-02T13:00:00Z"), 1, 54999, 3],
    [0, at("2026-11-02T03:30:00Z"), 0, null, 3],
    [0, at("2026-11-01T18:00:00Z"), 2, null, 0],
    [1, at("2026-11-01T17:00:00Z"), 3, null, 1],
  ],
  stores: { "shop-b-7": ["Riverside", "Springfield", "IL"], "shop-b-9": ["Lakeside", "Madison", "WI"] },
  local: [
    [1, "2026-11-03", "shop-b-7", 1, 4],
    [1, "2026-11-02", "shop-b-9", 0, 0],
    [1, "2026-11-02", "shop-b-7", 1, 0],
  ],
};

describe("earlier reports: the shared figures", () => {
  const a = unpack(sample);
  it("unpacks a row into its listing, Eastern day, kind, price and part of the day", () => {
    expect(a.online).toHaveLength(6);
    expect(a.online[0]).toMatchObject({
      key: "shop-b:2",
      shop: "shop-b",
      day: "2026-11-03",
      kind: "alert",
      cents: null,
    });
    // 15:15 UTC is 10:15 AM Eastern in November: the third part of the day.
    expect(a.online[0].block).toBe(2);
    // 03:30 UTC is 10:30 PM Eastern the day before.
    expect(a.online[3]).toMatchObject({ day: "2026-11-01", block: 5, timed: true });
    // An estimated time is a day, never a time of day.
    expect(a.online[4]).toMatchObject({ kind: "preorder", timed: false, block: null });
    expect(reportTime(a.online[4])).toBe("Nov 1");
    expect(reportTime(a.online[0])).toBe("Nov 3, 10:15 AM ET");
    expect(a.local[0]).toMatchObject({
      store: "shop-b-7",
      name: "Riverside",
      city: "Springfield",
      state: "IL",
      units: 4,
    });
    expect(a.local[0].pickup).toBe(false);
    expect(a.local[1].pickup).toBe(true);
  });
  it("counts stock reports apart from preorders and queues, and prices only where one was recorded", () => {
    const s = summarize(a.online, a.local);
    expect(s).toMatchObject({ n: 9, online: 6, stock: 4, preorders: 1, queues: 1, local: 3, stores: 2, states: 2 });
    expect(s).toMatchObject({ days: 3, first: "2026-11-01", last: "2026-11-03", low: 49999, high: 54999 });
    expect(s.byBlock).toEqual([0, 0, 3, 0, 0, 1]);
    // Fewer than five timed stock reports: no busiest part of the day.
    expect(s.peak).toBeNull();
    expect(summarize([], []).n).toBe(0);
    expect(reportSentence(summarize([], []), "anything")).toBe("");
  });
  it("groups by a label of the page, most reports first", () => {
    const g = groupBy([...a.online, ...a.local], (x) => x.shop);
    expect(g).toEqual([
      { id: "shop-b", n: 5, days: 3, last: "2026-11-03" },
      { id: "shop-a", n: 4, days: 2, last: "2026-11-02" },
    ]);
    expect(groupBy(a.local, () => undefined)).toEqual([]);
  });
  it("writes one sentence that says what the reports are and that none is on the record", () => {
    const text = reportSentence(summarize(a.online, a.local), "the sample");
    expect(text).toBe(
      "Earlier reports for the sample, Nov 1 – Nov 3, 2026: 4 online stock reports, 1 preorder report, 1 queue report and 3 store reports at 2 stores on 3 days. They were gathered outside RestockWire’s own checks and none counts as a restock on its record.",
    );
    expect(reportSpan("2026-12-24", "2026-12-24")).toBe("Dec 24, 2026");
    // A row never reads like a current state.
    for (const label of [...Object.values(kindLabel), ...a.local.map(storeLabel)])
      expect(label).not.toMatch(/^In stock$|available|Low stock|Queue open/);
    expect(a.local.map(storeLabel)).toEqual(["4 units reported", "Pickup reported", "Stock reported"]);
  });
});

const before = (day: string) => Date.parse(day + "T05:00:00Z");
describe("earlier PS5 reports", () => {
  const a = ps5.archive;
  it("keeps only catalog listings, and stops where RestockWire's own record of the lane begins", () => {
    expect(a.online.length).toBeGreaterThan(1000);
    expect(a.local.length).toBeGreaterThan(300);
    for (const key of ps5Data.keys) expect(ps5ByKey.has(key), key).toBe(true);
    // Online: the own record of every retailer began on Dec 25.
    for (const o of a.online) expect(o.at, o.key).toBeLessThan(before("2026-12-25"));
    // In stores: Target pickup and Costco warehouses are on the own record from that day.
    for (const l of a.local)
      if ((l.shop === "target" && l.pickup) || l.shop === "costco") expect(l.day < "2026-12-25", l.store).toBe(true);
    for (const o of a.online)
      expect(o.cents === null || (Number.isInteger(o.cents) && o.cents > 30000), o.key).toBe(true);
    expect(a.from <= a.to && a.from >= "2026-10-31" && a.to <= "2026-12-31").toBe(true);
    // Newest first, so a page can take the first rows as the latest.
    for (let i = 1; i < a.online.length; i++) expect(a.online[i - 1].at).toBeGreaterThanOrEqual(a.online[i].at);
    for (let i = 1; i < a.local.length; i++) expect(a.local[i - 1].day >= a.local[i].day).toBe(true);
  });
  it("gives a page the reports of its consoles, retailers, buying option and place only", () => {
    const offer = ps5Page("/ps5/us/consoles/ps5-pro/target")!;
    const own = ps5.reportsFor(offer);
    expect(own.online.length).toBeGreaterThan(0);
    for (const o of own.online) expect(ps5ByKey.get(o.key)).toMatchObject({ shop: "target", model: "pro" });
    const state = ps5Page("/ps5/us/stores/minnesota")!;
    const there = ps5.reportsFor(state);
    expect(there.online).toEqual([]);
    expect(there.local.length).toBeGreaterThan(0);
    for (const l of there.local) expect(l.state).toBe("MN");
    // A guide, the pricing page and the queue of a retailer with no queue report carry none.
    expect(ps5.reportsFor(ps5Page("/ps5/pricing")!)).toEqual({ online: [], local: [] });
    const shipping = ps5.reportsFor(ps5Page("/ps5/us/ways-to-buy/shipping")!);
    expect(shipping.local).toEqual([]);
    for (const o of shipping.online) expect(o.kind).not.toBe("queue");
    const pickup = ps5.reportsFor(ps5Page("/ps5/us/ways-to-buy/pickup")!);
    expect(pickup.online).toEqual([]);
    for (const l of pickup.local) expect(l.pickup).toBe(true);
    // Every page: nothing outside its scope, and a question only where it has a report.
    let withReports = 0;
    for (const p of ps5Pages()) {
      if (p.geo && p.geo.level === "store") continue;
      const r = ps5.reportsFor(p);
      const asked = ps5.reportQuestion(p);
      expect(asked.length, p.path).toBe(r.online.length + r.local.length ? 1 : 0);
      if (asked.length) {
        withReports++;
        expect(asked[0][0], p.path).toMatch(/^What do earlier reports show for PS5[^?]*\?$/);
        expect(asked[0][1], p.path).toMatch(/none counts as a restock on its record\./);
        expect(asked[0][1], p.path).not.toMatch(
          /undefined|NaN|null| {2}|fastest|every \d+ (?:minute|hour)|\d+ ?(?:min|minutes|hours)\b/,
        );
      }
    }
    expect(withReports).toBeGreaterThan(600);
  });
  it("draws the section on a page with reports and nothing on a page without", () => {
    const html = renderToStaticMarkup(createElement(Ps5Reports, { p: ps5Page("/ps5/us/consoles/ps5-pro/target")! }));
    expect(html).toContain('<section class="ps-panel ps-reports" id="reports">');
    expect(html).toContain("Earlier reports · PS5 Pro 2 TB at Target");
    expect(html).toContain("Latest online reports");
    expect(html).toContain("RestockWire did not confirm them, so none counts as a restock on its record.");
    // No state a visitor could read as stock now.
    expect(html).not.toMatch(/>In stock<|data-tone="(?:ok|alert)"|>\d+ in stock<|Low stock|Queue open</);
    const state = renderToStaticMarkup(createElement(Ps5Reports, { p: ps5Page("/ps5/us/stores/minnesota")! }));
    expect(state).toContain("Earlier reports · PS5 in stores in Minnesota");
    expect(state).toContain("Latest store reports");
    expect(state).not.toContain("Latest online reports");
    expect(renderToStaticMarkup(createElement(Ps5Reports, { p: ps5Page("/ps5/pricing")! }))).toBe("");
    expect(ps5.reportNote()).toMatch(
      /^Earlier reports for PS5 consoles in the United States, Oct 31 – Dec \d+, 2026: /,
    );
  });
});

describe("earlier graphics card reports and the pages of one exact listing", () => {
  const a = gpu.archive;
  it("keeps only catalog listings, and stops where RestockWire's own record of the retailer begins", () => {
    expect(a.online.length).toBeGreaterThan(4000);
    for (const key of gpuData.keys) expect(gpuByKey.has(key), key).toBe(true);
    for (const o of a.online)
      if (o.shop === "asus-store" || o.shop === "zotac-store") expect(o.at, o.key).toBeLessThan(before("2026-12-30"));
    for (const o of a.online)
      expect(o.cents === null || (Number.isInteger(o.cents) && o.cents > 40000), o.key).toBe(true);
    for (let i = 1; i < a.online.length; i++) expect(a.online[i - 1].at).toBeGreaterThanOrEqual(a.online[i].at);
  });
  it("registers a page for each listing of a product line with two or more at one retailer", () => {
    const exact = gpuPages.filter((p) => p.sku);
    expect(exact.length).toBe(203);
    const groups = new Map<string, number>();
    for (const o of gpuOffers) {
      const k = [o.model, o.line, o.shop].join("|");
      groups.set(k, (groups.get(k) ?? 0) + 1);
    }
    for (const o of gpuOffers) {
      const page = gpuPage(skuPath(o.model, o.line, o.shop, o.sku));
      const many = groups.get([o.model, o.line, o.shop].join("|"))! > 1;
      expect(!!page, o.key).toBe(many);
      if (!page) continue;
      expect(page).toMatchObject({ kind: "line", model: o.model, line: o.line, seller: o.shop, sku: o.sku });
      expect(page.path.endsWith("/" + offerSlug(o.sku))).toBe(true);
      expect(page.title).toContain(o.sku);
      expect(page.heading).toContain(o.name + " (" + o.sku + ")");
      // Its reports are its own listing's, and no other's.
      for (const r of [...gpu.reportsFor(page).online, ...gpu.reportsFor(page).local]) expect(r.key).toBe(o.key);
    }
    expect(offerSlug("B0H34LVGFR")).toBe("b0h34lvgfr");
    expect(offerSlug("90YV0P00-MVAA00")).toBe("90yv0p00-mvaa00");
  });
  it("gives a page the reports of its cards, retailers, maker and line only", () => {
    const card = gpuPage("/gpu/us/cards/rtx-5090/newegg")!;
    const own = gpu.reportsFor(card);
    expect(own.online.length).toBeGreaterThan(100);
    for (const o of own.online) expect(gpuByKey.get(o.key)).toMatchObject({ shop: "newegg", model: "5090" });
    expect(gpu.reportsFor(gpuPage("/gpu/pricing")!)).toEqual({ online: [], local: [] });
    // The queue page has no queue report: nothing, and no question.
    const queue = gpuPage("/gpu/us/ways-to-buy/queue")!;
    expect(gpu.reportsFor(queue)).toEqual({ online: [], local: [] });
    expect(gpu.reportQuestion(queue)).toEqual([]);
    let withReports = 0;
    for (const p of gpuPages) {
      const r = gpu.reportsFor(p);
      const asked = gpu.reportQuestion(p);
      expect(asked.length, p.path).toBe(r.online.length + r.local.length ? 1 : 0);
      if (!asked.length) continue;
      withReports++;
      expect(asked[0][1], p.path).toMatch(/none counts as a restock on its record\./);
      expect(asked[0][1], p.path).not.toMatch(
        /undefined|NaN|null| {2}|fastest|every \d+ (?:minute|hour)|\d+ ?(?:min|minutes|hours)\b/,
      );
    }
    expect(withReports).toBeGreaterThan(250);
  });
  it("draws the section, and links a listing row to the page of that listing", () => {
    // A product line at one retailer where two or more listings have reports.
    const page = gpuPages.find(
      (p) => p.kind === "line" && p.seller && !p.sku && new Set(gpu.reportsFor(p).online.map((o) => o.key)).size > 1,
    )!;
    const html = renderToStaticMarkup(createElement(GpuReports, { p: page }));
    expect(html).toContain('<section class="ps-panel ps-reports" id="reports">');
    expect(html).toContain("Reports by listing");
    const o = gpuByKey.get(gpu.reportsFor(page).online[0].key)!;
    expect(html).toContain('href="' + skuPath(o.model, o.line, o.shop, o.sku) + '"');
    // One listing with reports: no table of one row, and the latest rows still link its page.
    const single = renderToStaticMarkup(
      createElement(GpuReports, { p: gpuPage("/gpu/us/cards/rtx-5090/models/asus-rog-astral/best-buy")! }),
    );
    expect(single).not.toContain("Reports by listing");
    expect(single).toContain('href="/gpu/us/cards/rtx-5090/models/asus-rog-astral/best-buy/6614120"');
    expect(html).not.toMatch(/>In stock<|data-tone="(?:ok|alert)"|>\d+ in stock<|Low stock|Queue open</);
    expect(renderToStaticMarkup(createElement(GpuReports, { p: gpuPage("/gpu/pricing")! }))).toBe("");
    expect(gpu.reportNote()).toMatch(
      /^Earlier reports for graphics cards in the United States, Oct 31 – Dec 31, 2026: /,
    );
  });
});
