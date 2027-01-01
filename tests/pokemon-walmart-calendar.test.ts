import { afterEach, describe, expect, it, vi } from "vitest";
import { listings } from "@/lib/pokemon/catalog";
import { discoverQueues, parseWalmartQueue, parseWalmartDrawings, queueStart } from "@/lib/pokemon/drawings";
import { drawingUrl, eventAllowed, eventMessage, queueUrl, walmartEventSku, walmartVariant } from "@/lib/pokemon/events";
import { checkCatalogEvents, walmartCalendar } from "../poller/pokemonEvents";

const observe = vi.hoisted(() => vi.fn());
vi.mock("@/lib/pokemon/eventStore", () => ({ observeEvents: observe, previousCalendar: async () => [] }));

const start = Date.parse("2026-12-22T02:00:00Z");
const published = Date.parse("Tue, 22 Dec 2026 00:45:20 GMT");
const banner = "Available online only – starting on Monday at 9:00 PM ET";
const aliases = [
  ["18710966734", "19629303589", "Pokemon Trading Card Game: Mega Evolution Ascended Heroes Elite Trainer Box"],
  ["20671207153", "21000300041", "Pokemon TCG: 30th Celebration Poster Collection"],
  ["20623912227", "20843972501", "Pokémon TCG: 30th Celebration Mini Tin (1 of 10 at Random)"],
  ["20887353294", "20754568004", "Pokémon TCG: 30th Celebration Ultra-Premium Collection-Day and Night - Receive 1 at Random!"],
  ["20874702667", "20724308586", "Pokémon Trading Card Game: 30th Celebration Sylveon ex or Greninja ex Box, 1 Box at Random"],
];
function card(id = "15718673510", name = "Pokemon TCG: Destined Rivals Elite Trainer Box") {
  return { id, usItemId: id, name, canonicalUrl: "/ip/product/" + id + "?conditionGroupCode=4", isDE: true,
    sellerName: "Walmart.com", sellerId: "F55CDC31AB754BB68FE0B39041159D63", price: 69.97,
    availabilityStatus: "IN_STOCK", isSponsoredFlag: false, showDrawCTA: false };
}
const page = (...modules: unknown[]) => '<script id="__NEXT_DATA__">' +
  JSON.stringify({ props: { pageProps: { initialData: { contentLayout: { modules } } } } }) + "</script>";
const strip = (products: unknown[], title = "Upcoming drops") =>
  ({ type: "PrismItemCarousel", configs: { productsConfig: { products }, title } });
const heading = (text = banner) => ({ type: "SkinnyBanner", configs: { campaignsV1: {
  heading: { title: "Check out our upcoming drops" }, subHeading: { title: text },
} } });
const makeQueue = (products: unknown[]) => page(heading(), strip(products));
const drawCard = (item: ReturnType<typeof card>, active = false) => ({
  ...item, showDrawCTA: active, badges: { groups: [{ name: "draw", members: [
    { key: "DRAW_ELIGIBLE", text: "Drawing entry window", slaText: "Dec 21, 9:00pm - 10:00pm EST" },
  ] }] },
});
const response = (html: string) => new Response(html, { headers: {
  "content-type": "text/html", "last-modified": new Date(published).toUTCString(),
} });

describe("Walmart US public calendars", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    observe.mockReset();
  });

  it("samples preorders only on the regular Walmart 30s and Amazon 60s reads", async () => {
    const walmart = listings.find((l) => l.store === "walmart")!;
    const amazon = listings.find((l) => l.store === "amazon")!;
    const group = [walmart, amazon];
    const offers = group.map((l) => ({ listing: l.key, kind: "preorder" as const, url: l.url,
      startsAt: null, endsAt: null, price: 4999 }));
    for (const delta of [0, 5_000, 15_000, 20_000, 29_999, 30_000, 59_999, 60_000]) {
      await checkCatalogEvents(group, offers, start + delta);
    }
    expect(observe.mock.calls.map((c) => c[1])).toEqual([[walmart.key, amazon.key], [walmart.key], [walmart.key, amazon.key]]);
  });

  it.each(aliases)("verifies alternate %s against watch %s in both calendars", (id, regular, title) => {
    const c = card(id, title);
    const queue = parseWalmartQueue(makeQueue([c, c]), published, published);
    const draw = parseWalmartDrawings(page(strip([drawCard(c)], "Upcoming drawings")), published);
    for (const events of [queue, draw]) {
      expect(events).toHaveLength(1);
      const [e] = events;
      expect(e).toMatchObject({ listing: "walmart-" + regular, price: 6997, startsAt: start });
      expect(eventAllowed(e, "calendar", published)).toBe(true);
      expect(walmartEventSku(e)).toBe(id);
      expect(eventAllowed({ ...e, listing: "walmart-15718673510" }, "calendar", published)).toBe(false);
      expect(eventAllowed({ ...e, url: e.url + "?redir=https://bad.example" }, "calendar", published)).toBe(false);
      if (title.includes("Random")) expect(walmartVariant(e)).toContain("random");
    }
    expect(eventMessage(queue[0], "open").link).toBe("https://www.walmart.com/ip/" + id);
    expect(eventMessage(draw[0], "scheduled").link).toBe(drawingUrl);
  });
  it("preserves regular catalog item links and requires the right SKU, price, retailer and packaging", () => {
    const watches = listings.filter((l) => l.store === "walmart");
    const cards = watches.map((l) => card(l.sku, "Pokémon TCG: " + l.product.title));
    const all = parseWalmartQueue(makeQueue(cards), published, published);
    expect(all.map((e) => e.url)).toEqual(watches.map((l) => l.url));
    const misleading = [
      ...["21029102792", "21466008977", "20677267349", "21077661804", "21009455186"].map((id) =>
        card(id, "Pokémon TCG: 30th Celebration Mini Tin")),
      card("21107314648", "Pokémon TCG: 30th Celebration 4-Pack Tin"),
      card("20874702667", "Pokémon TCG: 30th Celebration Sylveon ex Box"),
      card("20887353294", "Pokémon TCG: 30th Celebration Ultra-Premium Collection Night"),
      card("20671207153", "Pokémon TCG: Ascended Heroes Poster Collection"),
      card("20623912227", "Pokémon TCG: 30th Celebration Mini Tin 10-count display"),
      ...[{ sellerName: "GT Collectibles" }, { sellerId: "another" }, { isSponsoredFlag: true },
        { showDrawCTA: true }, { price: null }, { price: 4.888 }, { isDE: false }, { name: "Pokémon" },
        { usItemId: "18710966734" }, { id: "123" }, { canonicalUrl: "https://other.test/ip/15718673510" },
        { canonicalUrl: "/ip/18710966734" }].map((p) => ({ ...card(), ...p })),
      drawCard(card()),
    ];
    expect(parseWalmartQueue(makeQueue(misleading), published, published)).toEqual([]);
    expect(parseWalmartQueue(makeQueue([card(), { ...card(), price: 49 }]), published, published)).toEqual([]);
  });
  it("does not turn last Monday's cached queue into next Monday, even on a different UTC day", () => {
    const live = Date.parse("2026-12-23T12:00:00Z");
    expect(queueStart(banner, live, published)).toBe(start);
    expect(parseWalmartQueue(makeQueue([card()]), live, published)).toEqual([]);
    expect(parseWalmartQueue(makeQueue([card()]), start, published)).toEqual([]);
    expect(parseWalmartQueue(makeQueue([card()]), live, live)).toEqual([]);
    expect(parseWalmartQueue(makeQueue([card()]), published)).toEqual([]);
    expect(parseWalmartQueue(makeQueue([card()]), published, published + 86400000)).toEqual([]);
    expect(parseWalmartQueue(makeQueue([]), published, published)).toEqual([]);
    expect(() => parseWalmartQueue(page(heading(), heading(), strip([card()])), published)).toThrow();
    expect(() => parseWalmartQueue(page(heading(), strip([card()], "Closed drawings")), published)).toThrow();
  });
  it("requires an explicit Eastern time, coherent weekday, year and DST offset", () => {
    const july = Date.parse("2027-07-01T09:00Z");
    expect(queueStart("Starts July 4, 2027 at 9 PM ET", july, NaN)).toBe(Date.parse("2027-07-05T01:00Z"));
    expect(queueStart("Starting on Thursday, Dec 24 at 12:30 PM EST", published, NaN)).toBe(Date.parse("2026-12-24T17:30Z"));
    for (const text of ["Starts July 4 at 9 PM EST", "Starts July 4 at 9 PM", "Starts Monday, July 4 at 9 PM ET",
      "Starts July 4, 2025 at 9 PM ET", "Starts July 4 at 9:60 PM ET", "Closed on July 4 at 9 AM ET"])
      expect(queueStart(text, july, NaN)).toBeUndefined();
    expect(queueStart("Starts Nov 1 at 1:30 AM ET", Date.parse("2026-10-31T14:00Z"), NaN)).toBeUndefined();
  });
  it("does not promote a cached drawing to an open entry on the clock alone", () => {
    for (const [title, c] of [["Upcoming drawings", drawCard(card())], ["Active drawings", drawCard(card())],
      ["Closed drawings", drawCard(card(), true)]] as const)
      expect(parseWalmartDrawings(page(strip([c], title)), start)).toEqual([]);
    expect(parseWalmartDrawings(page(strip([drawCard(card(), true)], "Active drawings")), start)).toHaveLength(1);
  });
  it.each([
    ["15718673510", "Pokemon Trading Card Game Scarlet & Violet 10 Destined Rivals Elite Trainer Box", 69.97],
    ["20693210409", "Pokemon TCG: 30th Celebration Binder Collection", 39.97],
  ] as const)("matches the Dec 21 public deadline to its absolute slot for SKU %s without a signed-in button", (sku, title, price) => {
    const time = Date.parse("2026-12-21T22:04:56.669Z");
    const modified = Date.parse("2026-12-18T22:17:13Z");
    const item = { ...card(sku, title), price };
    const draw = (text: string, slaText: string) => ({ ...item, badges: { groups: [
      { name: "draw", members: [{ key: "DRAW_ELIGIBLE", text, slaText }] },
    ] } });
    const previous = parseWalmartDrawings(page(strip([draw("Drawing entry window", "Dec 21, 2:00pm - 3:00pm PST")],
      "Upcoming drawings")), time - 300000, modified);
    expect(previous).toHaveLength(1);
    const active = draw("Drawing ends", "today, 3:00pm PST");
    const html = page(strip([active], "Active drawings"));
    expect(parseWalmartDrawings(html, time, modified)).toEqual([]);
    for (const header of ["Active drawings", "Enter more current drawings"]) {
      const diagnostics: string[] = [];
      expect(parseWalmartDrawings(page(strip([active], header)), time, modified, { previous, diagnostics })).toEqual(previous);
      expect(diagnostics).toContain(sku + ":active-matched-schedule:no-cta");
    }
    expect(parseWalmartDrawings(html, time, NaN, { previous })).toEqual(previous);
    const split = page(strip([draw("Drawing ends today,", "3:00pm PST")], "Active drawings"));
    expect(parseWalmartDrawings(split, time, modified, { previous })).toEqual(previous);
    for (const bad of [{ ...active, price: price + 2 }, { ...active, sellerName: "Reseller" },
      { ...active, id: "1234" }, draw("Drawing ends", "today, 3:30pm PST"), draw("Drawing ends", "today, 3:00pm PDT"),
      draw("Drawing results by", "today, 3:00pm PST")])
      expect(parseWalmartDrawings(page(strip([bad], "Active drawings")), time, modified, { previous })).toEqual([]);
    expect(parseWalmartDrawings(html, time - 300000, modified, { previous })).toEqual([]);
    expect(parseWalmartDrawings(html, time + 86400000, modified, { previous })).toEqual([]);
    const closed = new Set<string>();
    expect(parseWalmartDrawings(page(strip([active], "Closed drawings")), time, modified, { previous, closed })).toEqual([]);
    expect(closed.has(sku)).toBe(true);
  });
  it("captures raw empty, rejected, unknown-SKU and error responses, including the queue boundary for an untracked item", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(published);
    const other = makeQueue([card("20768900374", "Perfect Order Elite Trainer Box")]);
    const raw = [other, page(strip([])), "<title>Robot or human?</title>", "Limited"];
    const capture = vi.fn();
    const fetch = vi.fn();
    raw.forEach((s, i) => fetch.mockResolvedValueOnce(i < 3 ? response(s) : new Response(s, { status: 429 })));
    vi.stubGlobal("fetch", fetch);
    await expect(discoverQueues({ capture })).resolves.toEqual([]);
    await expect(discoverQueues({ capture })).resolves.toEqual([]);
    await expect(discoverQueues({ capture })).rejects.toThrow();
    await expect(discoverQueues({ capture })).rejects.toThrow();
    expect(capture.mock.calls.map(([snapshot]) => new TextDecoder().decode(snapshot.body))).toEqual(raw);
    expect(capture.mock.calls[0][0]).toMatchObject({ boundaries: [start], matched: [], status: 200 });
    expect(capture.mock.calls[3][0]).toMatchObject({ status: 429, error: "blocked" });
  });
  it("uses direct calendars independently and only makes extra reads near sale and entry times", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(published);
    const fetch = vi.fn(async (url: string) => response(url === queueUrl ? makeQueue([card()]) :
      page(strip([drawCard(card(), Date.now() >= start)], Date.now() >= start ? "Active drawings" : "Upcoming drawings"))));
    vi.stubGlobal("fetch", fetch);
    const queue = walmartCalendar("queue"), draw = walmartCalendar("drawing");
    const tick = async (time: number) => { vi.setSystemTime(time); await draw(); await queue(); };
    await tick(published);
    await tick(published + 899999);
    expect(fetch.mock.calls.map(([u]) => u)).toEqual([drawingUrl, queueUrl]);
    await tick(published + 900000);
    await tick(published + 1800000);
    expect(fetch.mock.calls.map(([u]) => u)).toEqual([drawingUrl, queueUrl, queueUrl, drawingUrl, queueUrl]);
    await tick(start - 301000);
    fetch.mockClear();
    await tick(start - 300000);
    expect(fetch.mock.calls.map(([u]) => u)).toEqual([queueUrl]);
    await tick(start - 60000);
    await tick(start);
    expect(fetch.mock.calls.map(([u]) => u)).toEqual([queueUrl, drawingUrl, queueUrl, drawingUrl, queueUrl]);
    expect(observe.mock.calls.slice(-2).map((args) => [args[4], args[2].length])).toEqual([["drawing", 1], ["queue", 0]]);
    fetch.mockClear();
    await tick(start + 60000);
    await tick(start + 180000);
    await tick(start + 300000);
    expect(fetch.mock.calls.map(([u]) => u)).toEqual([drawingUrl, queueUrl, drawingUrl, queueUrl]);
  });
  it("does not clear any calendar on throttling or challenge and respects Retry-After", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(published);
    const fetch = vi.fn().mockResolvedValueOnce(new Response("Limited", { status: 429, headers: { "retry-after": "7200" } }))
      .mockResolvedValueOnce(response("<title>Robot or human?</title>"));
    vi.stubGlobal("fetch", fetch);
    const queue = walmartCalendar("queue");
    await queue();
    vi.setSystemTime(published + 7199000);
    await queue();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(queueUrl, expect.objectContaining({ redirect: "error", cache: "no-store" }));
    expect(observe).not.toHaveBeenCalled();
    await expect(discoverQueues()).rejects.toThrow("unavailable");
  });
});
