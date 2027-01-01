import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { discoverDrawings, parseWalmartDrawings } from "../src/lib/pokemon/drawings";
import { listings } from "@/lib/pokemon/catalog";
import { drawingUrl, eventAllowed } from "../src/lib/pokemon/events";
import { Releases, UpcomingStrip } from "@/app/pokemon/[[...parts]]/Releases";

const liveEvents = vi.hoisted(() => vi.fn());
vi.mock("@/lib/pokemon/publicRead", () => ({ liveEvents, recentRetailEvents: async () => [] }));
vi.mock("@/components/ui/PendingLink", () => ({ PendingLink: (props: Record<string, unknown>) => createElement("a", props) }));

const now = Date.parse("2026-12-19T09:08:00Z");
// Reduced to the public fields seen on Walmart's Dec 19 drawing page.
function badges(slaText = "Dec 21, 2:00pm - 3:00pm PST", text = "Drawing entry window ", key = "DRAW_ELIGIBLE") {
  return { groups: [{ name: "draw", members: [{ key, text, slaText }] }] };
}
const etb = {
  id: "15718673510",
  usItemId: "15718673510",
  name: "Pokemon Trading Card Game Scarlet & Violet 10 Destined Rivals Elite Trainer Box",
  canonicalUrl:
    "/ip/Pokemon-Trading-Card-Game-Scarlet-Violet-10-Destined-Rivals-Elite-Trainer-Box/15718673510?conditionGroupCode=4",
  price: 69.97,
  sellerName: "Walmart.com",
  availabilityStatus: "IN_STOCK",
  showDrawCTA: false,
  isDE: true,
  badges: badges(),
};
const html = (products: unknown[], title = "Upcoming drawings") => {
  const modules = [{ type: "PrismItemCarousel", configs: { title, productsConfig: { products } } }];
  const body = { props: { pageProps: { initialData: { contentLayout: { modules } } } } };
  return '<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify(body) + "</script>";
};

describe("United States Walmart public drawing calendar", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  it("keeps the price, SKU and window, never treating IN_STOCK on a draw card as a buyable restock", () => {
    const result = parseWalmartDrawings(html([etb, etb]), now);
    expect(result).toEqual([
      {
        listing: "walmart-15718673510",
        kind: "drawing",
        price: 6997,
        startsAt: Date.parse("2026-12-21T22:00:00Z"),
        endsAt: Date.parse("2026-12-21T23:00:00Z"),
        url: drawingUrl,
      },
    ]);
    expect(eventAllowed(result[0], "calendar", now)).toBe(true);
    expect(parseWalmartDrawings(html([etb]), result[0].endsAt!)).toEqual([]);
  });
  it("matches the Walmart poster typo only on the verified item and rejects multi-box draws", () => {
    const id = "19009204107";
    const name = "Pokemon Trading Card Games Mega Evolution 2.5 Ascended Heroes Premium Poster Collcetion - Randomly Selected";
    const item = { ...etb, id, usItemId: id, name, canonicalUrl: "/ip/" + id, price: 49.99 };
    expect(parseWalmartDrawings(html([item]), now)).toMatchObject([{ listing: "walmart-" + id, price: 4999 }]);
    expect(parseWalmartDrawings(html([{ ...etb, name }]), now)).toEqual([]);
    expect(parseWalmartDrawings(html([{ ...item, name: name + " Multipack" }]), now)).toEqual([]);
  });
  it("reads the two products added on 2026-12-30 under the item numbers the drawing page uses", () => {
    const bundle = {
      ...etb,
      id: "21846565041",
      usItemId: "21846565041",
      canonicalUrl: "/ip/21846565041",
      price: 39.98,
      name: "Pokémon TCG: Scarlet & Violet—Black Bolt Booster Bundle (6 Packs, 60 Cards)",
    };
    const tin = {
      ...etb,
      id: "20497167347",
      usItemId: "20497167347",
      canonicalUrl: "/ip/20497167347",
      price: 29.86,
      name: "Pokémon Trading Card Games Mega Evolution 2.5 Ascended Heroes Mega Tin - 1 at Random",
    };
    expect(parseWalmartDrawings(html([bundle, tin]), now)).toMatchObject([
      { listing: "walmart-16484003729", kind: "drawing", price: 3998, url: drawingUrl + "#item-21846565041" },
      { listing: "walmart-20497167347", kind: "drawing", price: 2986, url: drawingUrl },
    ]);
    // Four packs is this tin's own count. Another count, a Mini Tin or a pair of bundles is another offer.
    expect(parseWalmartDrawings(html([{ ...tin, name: tin.name + " (4 Packs)" }]), now)).toHaveLength(1);
    expect(parseWalmartDrawings(html([{ ...tin, name: tin.name + " (5 Packs)" }]), now)).toEqual([]);
    expect(parseWalmartDrawings(html([{ ...tin, name: tin.name.replace("Mega Tin", "Mini Tin") }]), now)).toEqual([]);
    expect(parseWalmartDrawings(html([{ ...bundle, name: bundle.name.replace("Bundle (", "Bundle 2-Pack (") }]), now)).toEqual([]);
    const party = { ...etb, id: "21107314648", usItemId: "21107314648", canonicalUrl: "/ip/21107314648" };
    expect(parseWalmartDrawings(html([{ ...party, name: "Pokémon Trading Card Game: 30th Celebration Tin" }]), now)).toHaveLength(1);
    expect(parseWalmartDrawings(html([{ ...party, name: "Pokémon Trading Card Game: 30th Celebration Tin (4 Packs)" }]), now)).toEqual([]);
  });
  it("converts eastern daylight time, noon, midnight and the new year", () => {
    const run = (s: string, check: string) => parseWalmartDrawings(html([{ ...etb, badges: badges(s) }]), Date.parse(check))[0];
    expect(run("Jun 20, 12:00pm - 1:00pm EDT", "2026-06-17T16:00:00Z").startsAt).toBe(Date.parse("2026-06-20T16:00:00Z"));
    expect(run("Jan 1, 12:00am - 1:00am PST", "2026-12-30T16:00:00Z").startsAt).toBe(Date.parse("2027-01-01T08:00:00Z"));
  });
  it("requires a current local render date for a relative deadline and a live drawing signal", () => {
    const live = { ...etb, showDrawCTA: true, badges: badges("today, 3:00pm PST", "Drawing ends ") };
    const page = html([live], "Active drawings");
    expect(parseWalmartDrawings(page, now, now - 30_000)).toMatchObject([
      {
        startsAt: null,
        endsAt: Date.parse("2026-12-19T23:00:00Z"),
      },
    ]);
    expect(parseWalmartDrawings(page, now)).toEqual([]);
    expect(parseWalmartDrawings(page, now, Date.parse("2026-12-19T07:55:00Z"))).toEqual([]);
    expect(parseWalmartDrawings(html([live], "Closed drawings"), now, now)).toEqual([]);
    expect(parseWalmartDrawings(html([live]), now, now)).toEqual([]);
  });
  it.each([
    "Dec 21, 2:00pm - 3:00pm",
    "Dec 21, 2:00pm - 3:00pm PDT",
    "Dec 21, 2:00pm - 3:00pm XYZ",
    "Dec 32, 2:00pm - 3:00pm PST",
    "Dec 21, 4:00pm - 3:00pm PST",
    "Dec 21, 2:60pm - 3:00pm PST",
    "today, 2:00pm - 3:00pm PST",
    "Dec 21, 2:00pm PST",
    "Dec 21, 0:00pm - 3:00pm PST",
  ])("skips uncertain, expired or impossible schedules — %s", (label) => {
    expect(parseWalmartDrawings(html([{ ...etb, badges: badges(label) }]), now)).toEqual([]);
  });
  it("rejects ads, different SKUs, unconfirmed prices, other sellers, conflicting editions and closed windows", () => {
    const excluded = [
      { usItemId: "999999999" },
      { id: "1234" },
      { name: "Destined Rivals Booster Bundle" },
      { name: etb.name + " (Pack of 2)" },
      { canonicalUrl: "https://other.example/ip/15718673510" },
      { canonicalUrl: "/ip/Wrong/1234" },
      { sellerName: "Other" },
      { price: 0 },
      { price: "9.99" },
      { price: 41.999 },
      { badges: badges(undefined, "Drawing results by") },
      { badges: badges(undefined, undefined, "OTHER") },
      { isDE: false },
      { isSponsoredFlag: true },
      { badges: null },
    ];
    expect(parseWalmartDrawings(html(excluded.map((x) => ({ ...etb, ...x }))), now)).toEqual([]);
    expect(parseWalmartDrawings(html([etb, { ...etb, price: 54.99 }]), now)).toEqual([]);
    expect(parseWalmartDrawings(html([etb], "Closed drawings"), now)).toEqual([]);
    // Between drawings Walmart shows only this list: a readable page with nothing open, not an unknown one.
    const closed = new Set<string>();
    expect(parseWalmartDrawings(html([etb], "More closed drawings"), now, NaN, { closed })).toEqual([]);
    expect(closed.size).toBe(1);
    expect(() => parseWalmartDrawings(html([etb], "Some other list"), now)).toThrow("Missing Walmart drawing directory");
  });
  it("never treats a block page or malformed document as a valid empty calendar", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(html([etb]), { headers: { "content-type": "text/html; charset=utf-8" } }))
      .mockResolvedValueOnce(new Response("<title>Robot or human?</title>", { headers: { "content-type": "text/html" } }))
      .mockResolvedValueOnce(new Response("Slow down", { status: 429 }));
    vi.stubGlobal("fetch", fetch);
    await expect(discoverDrawings()).resolves.toMatchObject([{ listing: "walmart-15718673510" }]);
    expect(fetch).toHaveBeenCalledWith(drawingUrl, expect.objectContaining({ redirect: "error", cache: "no-store" }));
    await expect(discoverDrawings()).rejects.toThrow("Walmart calendar unavailable");
    await expect(discoverDrawings()).rejects.toThrow("unavailable");
    expect(() => parseWalmartDrawings('<script id="__NEXT_DATA__">{invalid}</script>', now)).toThrow("Invalid Walmart");
    expect(parseWalmartDrawings(html([]), now)).toEqual([]);
  });
  it("renders an Eastern US drawing notice with a separate MSRP and no in-stock schema", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now + 300_000);
    liveEvents.mockResolvedValue(parseWalmartDrawings(html([etb]), now).map((e) => ({ ...e, checkedAt: now })));
    const page = renderToStaticMarkup(await Releases());
    expect(page).toContain("Drawing announced");
    expect(page).toContain('href="' + drawingUrl + '"');
    expect(page).toContain("Destined Rivals Elite Trainer Box");
    expect(page).toContain("$69.97");
    expect(page).toContain("/pokemon/us/msrp#destined-rivals-elite-trainer-box");
    expect(page).toContain("5:00 PM EST");
    expect(page).toContain("6:00 PM EST");
    expect(page).toContain('"@type":"ItemList"');
    expect(page).toContain('"@type":"FAQPage"');
    expect(page).not.toContain("schema.org/InStock");
    expect(renderToStaticMarkup(await UpcomingStrip({ store: "target" }))).not.toContain("Destined Rivals");
    expect(renderToStaticMarkup(await UpcomingStrip({ store: "walmart" }))).toContain("Destined Rivals");
    expect(renderToStaticMarkup(await UpcomingStrip({ productId: "151-booster-bundle" }))).not.toContain("Destined Rivals");
    liveEvents.mockRejectedValue(new Error("Unavailable"));
    expect(renderToStaticMarkup(await Releases())).toContain("No verified notices at the last check.");
  });
  it("shows the sale time and exact random selection, never a queue deadline or a stock claim", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now + 300_000);
    const queue = {
      listing: "walmart-20724308586",
      kind: "queue",
      startsAt: Date.parse("2026-12-19T22:00:00Z"),
      endsAt: Date.parse("2026-12-19T22:45:00Z"),
      checkedAt: now,
      price: 2997,
      url: "https://www.walmart.com/ip/20874702667",
    };
    liveEvents.mockResolvedValue([queue]);
    vi.setSystemTime(now + 299_999);
    expect(await UpcomingStrip({ hideEmpty: true })).toBeNull();
    vi.setSystemTime(now + 300_000);
    const page = renderToStaticMarkup(await Releases());
    const card = page.match(/<article\b[\s\S]*?<\/article>/)?.[0] ?? "";
    expect(card).toContain("Queue");
    expect(card).toContain("Sylveon or Greninja · 1 at random");
    expect(card).toContain("Item 20874702667");
    expect(card).toContain('href="' + queue.url + '"');
    expect(card).toContain("5:00 PM EST");
    expect(card).not.toMatch(/Preorder|Item 20724308586|Queue open/i);
    expect(page).not.toMatch(/5:45 PM|schema.org\/InStock|We do not send waiting room alerts/);
    expect(page).toContain("5 minutes before the scheduled sale");
    expect(page).toContain("We check Walmart through the day");
    expect(page).not.toMatch(/drawing calendar and queue announcements|Target and Costco have stock alerts only/);
    const strip = renderToStaticMarkup(await UpcomingStrip({ store: "walmart" }));
    expect(strip).toContain("Sylveon or Greninja · 1 at random");
    expect(strip).toContain("5:00 PM EST");
    expect(strip).not.toMatch(/5:45 PM|Preorder/);
    vi.setSystemTime(queue.startsAt + 299_999);
    expect(await UpcomingStrip({ hideEmpty: true })).not.toBeNull();
    vi.setSystemTime(queue.startsAt + 300_000);
    expect(await UpcomingStrip({ hideEmpty: true })).toBeNull();
  });
  it("shows Costco queue observations on the delayed timeline without claiming entry is open", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const item = listings.find(l => l.store === "costco")!;
    liveEvents.mockResolvedValue([{
      listing: item.key, url: item.url, kind: "queue", checkedAt: now, startsAt: now, endsAt: null, price: null,
    }]);
    const queue = () => UpcomingStrip({ store: "costco", hideEmpty: true });
    vi.setSystemTime(now + 299_999);
    expect(await queue()).toBeNull();
    for (const age of [300_000, 359_999]) {
      vi.setSystemTime(now + age);
      const content = renderToStaticMarkup(await queue());
      expect(content).toContain("Waiting room observed");
      expect(content).toContain(new Date(now).toISOString());
      expect(content).not.toMatch(/Queue open|Join now/i);
    }
    vi.setSystemTime(now + 360_000);
    expect(await queue()).toBeNull();
  });
  it("directs a random-design drawing to the official calendar without an internal item fragment", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now + 300_000);
    liveEvents.mockResolvedValue([{
      listing: "walmart-20754568004",
      kind: "drawing",
      startsAt: now + 3600000,
      endsAt: now + 7200000,
      checkedAt: now,
      price: 14997,
      url: drawingUrl + "#item-20887353294",
    }]);
    const page = renderToStaticMarkup(await Releases());
    expect(page).toContain("Day or Night · 1 at random");
    expect(page).toContain("Item 20887353294");
    expect(page).toContain('href="' + drawingUrl + '"');
    expect(page).not.toContain("#item-20887353294");
  });
});
