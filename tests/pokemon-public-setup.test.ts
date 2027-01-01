import { publicNow } from "@/lib/pokemon/publicCycle";
import { createElement, type ReactElement } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { products, plans, slug, listings } from "@/lib/pokemon/catalog";
import { deliveryFaq, timing } from "@/lib/pokemon/guides";
import type { Stock } from "@/lib/pokemon/signals";
import { drawingUrl, easternTime, type RetailEvent } from "@/lib/pokemon/events";
import { pages, pageMap, pokemonLinks, pokemonSearch, type PageInfo } from "@/lib/pokemon/pages";
import { selectedPlan, setupFromQuery, setupPath, setupState, setupUrl, togglePick } from "@/lib/pokemon/setup";
import { PokemonSetup } from "@/components/pokemon/PokemonSetup";
import { afterSignInPath } from "@/lib/signInRoute";
import { opensLightbox } from "@/components/alerts/AlertLinkHost";
import { AuthNav } from "@/components/site/AuthNav";
import { HeaderNav } from "@/components/site/HeaderNav";
import { PokemonSetupLink } from "@/components/site/PokemonSetupLink";
import { SiteSearch } from "@/components/site/SiteSearch";
import Home, { metadata as homeMeta } from "@/app/page";
import { buyerGuides, buyingPath, buyerUrl } from "@/lib/pokemon/buying";
import { productMsrp } from "@/lib/pokemon/prices";
import { localListing } from "@/lib/pokemon/local";
import { setupEntry } from "@/lib/pokemon/entry";
import About from "@/app/about/page";
import Setup from "@/app/pokemon/setup/page";
import PokemonPage, { generateMetadata } from "@/app/pokemon/[[...parts]]/page";
import { StockView } from "@/app/pokemon/[[...parts]]/Stock";
import { Releases } from "@/app/pokemon/[[...parts]]/Releases";
import { HistoryView } from "@/app/pokemon/[[...parts]]/History";
import { Help, Plans } from "@/app/pokemon/[[...parts]]/Membership";

const location = vi.hoisted(() => ({ path: "/pokemon", query: "", signedIn: false }));
vi.mock("next/navigation", () => ({
  usePathname: () => location.path,
  useSearchParams: () => new URLSearchParams(location.query),
  useRouter: () => ({}),
}));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: null }) }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => ({ isLoaded: true, isSignedIn: location.signedIn }), useSignIn: () => ({}), useSignUp: () => ({}) }));
const inventory = vi.hoisted(() => new Map<string, Stock>());
const readInventory = vi.hoisted(() => vi.fn(async () => inventory));
const events = vi.hoisted(() => ({ liveEvents: vi.fn(), recentRetailEvents: vi.fn() }));
vi.mock(import("@/lib/pokemon/publicRead"), async original => ({
  ...(await original()), ...events, inventory: readInventory,
}));
vi.mock("@/lib/pokemon/store", () => ({ inventory: readInventory }));
vi.mock("@/components/ui/PendingLink", () => ({ PendingLink: (props: Record<string, unknown>) => createElement("a", props) }));

async function renderAt(path: string, element: ReactElement) {
  location.path = path;
  const stream = await renderToReadableStream(element);
  await stream.allReady;
  return new Response(stream).text();
}
const nav = (path: string) => renderAt(path, createElement(HeaderNav));
const stock = async (page: PageInfo) => renderToStaticMarkup(await StockView({ page }));
const setupLinks = (html: string) => Array.from(html.matchAll(/href="(\/pokemon\/setup[^"]*)"/g), (m) => m[1].replaceAll("&amp;", "&"));

function confirmCostcoSoldOut() {
  for (const item of listings.filter((l) => l.store === "costco")) {
    inventory.set(item.key, {
      listing: item.key, state: "unavailable", candidate: "unavailable", price: null, checked_at: new Date(publicNow()),
      last_restock: null, streak: 2,
    });
  }
}

async function checkNavigation(path: string, expected: string[]) {
  expect(setupLinks(await nav(path)), path).toEqual([]);
  expect(setupLinks(await renderAt(path, createElement(SiteSearch))), path).toEqual(expected);
  expect(setupLinks(await renderAt(path, createElement(PokemonSetupLink, { footer: true }))), path).toEqual(expected);
}

describe("public Pokémon alert setup entry points", () => {
  beforeEach(() => {
    inventory.clear();
    events.liveEvents.mockResolvedValue([]);
    events.recentRetailEvents.mockResolvedValue([]);
    Object.assign(location, { path: "/pokemon", query: "", signedIn: false });
  });

  it("renders the alert service, free tracker, prices and buying routes directly on the home page", async () => {
    const html = await renderAt("/", await Home());
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toContain("Pokémon card restock alerts");
    expect(html).toContain("Phone Push and email");
    expect(html).toContain("Free stock tracker");
    expect(html).toContain("data-pokemon-delay");
    expect(html).toContain("5+ min delay");
    expect(html).toContain("Service");
    expect(html).toContain("UnitPriceSpecification");
    expect(html).toContain("Filter by retailer");
    expect(html).toContain(buyerUrl("at-msrp"));
    expect(html).toContain("/pokemon/us/restock-history");
    expect(html).toContain("/pokemon/help/timing");
    expect(setupLinks(html)).toContain(setupPath);
    expect(homeMeta.description).toContain("for free");
    expect(homeMeta.alternates?.canonical).toBe("/");
  });

  it("opens guides at the exact advertised product, reference and nearby setting", async () => {
    confirmCostcoSoldOut();
    const render = async (path: string) => renderAt(path, await PokemonPage({
      params: Promise.resolve({ parts:path.split("/").slice(2) }),
    }));
    const directory = await render(buyingPath);
    for (const g of buyerGuides) {
      const href = buyerUrl(g.id);
      expect(directory).toContain(href);
      const html = await render(href);
      expect(html).toContain("data-pokemon-verdict");
      expect(html).toContain("FAQPage");
      expect(html).toContain("Article");
      const links=setupLinks(html);
      expect(html).not.toMatch(/null&amp;|undefined&amp;/);
      if (["at-msrp","under-60","30th-celebration-upc-price"].includes(g.id)) {
        const limits=links.filter(url=>url.includes("msrp=1"));
        expect(limits.length).toBeGreaterThan(0);
        for (const url of limits) {
          const query = Object.fromEntries(new URL(url,"https://restockwire.com").searchParams);
          const selection=setupState(query);
          expect(selection.ids).toEqual([query.add]);
          expect(productMsrp(query.add)).toBeGreaterThan(0);
          expect(selection.caps[query.add]).toBe(productMsrp(query.add));
        }
      }
      if(g.id==="costco-restock-alerts") {
        const url = links.find(url=>url.includes("near=1"))!;
        const query = Object.fromEntries(new URL(url,"https://restockwire.com").searchParams);
        expect(setupState(query)).toMatchObject({ids:[localListing.product.id],step:2,focus:"costco",local:true});
        expect(setupEntry(href)).toBe(setupPath+"?focus=costco");
      }
      if(g.id==="walmart-drawings") expect(setupEntry(href)).toBe(setupPath+"?focus=walmart");
    }
  });

  it("keeps a retailer history and setup context scoped to the same store", async () => {
    for (const page of pages.filter(p=>p.kind==="retailerHistory")) {
      const path=page.path;
      const html=await renderAt(path,await PokemonPage({params:Promise.resolve({parts:path.split("/").slice(2)})}));
      expect(setupEntry(path)).toBe(setupPath+"?focus="+page.store);
      expect(html).toContain("Search restock history");
      expect(html).toContain("ItemList");
      const section = html.split('id="offer-history"')[1].split("</section>")[0];
      for(const l of listings) expect(section.includes(l.path+"#offer-history"),l.key).toBe(l.store===page.store);
    }
  });

  it("keeps collection failures out of public banners without claiming stock or hiding the retailer link", async () => {
    const diagnostic = "poller offline: private upstream HTTP 429";
    for (const store of new Set(listings.map(l => l.store))) {
      const item = listings.find(l => l.store === store)!;
      readInventory.mockRejectedValueOnce(new Error(diagnostic));
      const html = await stock(pageMap.get(item.path)!);
      expect(html, store).not.toMatch(/poller offline|HTTP 429|checks are temporarily unavailable|alerts (are temporarily unavailable|paused)|Retrying/i);
      expect(html, store).toContain("Tracking");
      expect(html, store).not.toMatch(/not confirmed|unconfirmed|waiting for a check/i);
      expect(html, store).toContain('href="' + item.url + '"');
      expect(html, store).not.toContain("https://schema.org/InStock");
      expect(html, store).not.toContain("https://schema.org/OutOfStock");
    }
    readInventory.mockRejectedValueOnce(new Error(diagnostic));
    const home = await stock(pageMap.get("/pokemon")!);
    expect(home).not.toMatch(/HTTP 429|checks are temporarily unavailable|alerts are temporarily unavailable/i);
    expect(home).toContain("No online offer is on record for these listings");
  });

  it("renders exact retailer checks and rejects stale, mismatched and unconfirmed offers in server HTML", async () => {
    const walmart = listings.find((l) => l.key === "walmart-19629303589")!;
    const checked_at = new Date(publicNow() - 4000);
    const sample: Stock = {
      listing: walmart.key, candidate: "available", state: "available", checked_at, streak: 2, price: 6273, last_restock: null,
    };
    inventory.set(walmart.key, sample);
    for (const path of [
      walmart.path, walmart.product.path, "/pokemon/us/ascended-heroes", "/pokemon/us/ascended-heroes/walmart",
      "/pokemon/us/retailers/walmart", "/pokemon/us/coverage", "/pokemon/us/compare/target-vs-walmart",
      "/pokemon/us/in-stock", "/pokemon/us/retailers", "/pokemon/us/compare",
    ]) {
      const result = await stock(pageMap.get(path)!);
      expect(result, path).toContain("$62.73");
      expect(result, path).toContain(checked_at.toISOString());
    }
    for (const patch of [
      { listing: "walmart-15718673510" }, { candidate: "unavailable" }, { streak: 1 },
      { checked_at: new Date(publicNow() - 94000) }, { checked_at: new Date(publicNow() + 60000) },
      { checked_at: new Date(NaN) }, { candidate: "marketplace", state: "marketplace" },
      { candidate: "unavailable", state: "unavailable" }, { price: null }, { price: 0 },
    ] satisfies Partial<Stock>[]) {
      inventory.set(walmart.key, { ...sample, ...patch });
      const result = await stock(pageMap.get(walmart.path)!);
      expect(result).not.toMatch(/\$62\.73|schema.org\/InStock/);
    }
  });

  it("shows each monitored SKU’s own timestamp and price across all relevant catalog pages", async () => {
    const now = publicNow();
    for (const [i, l] of listings.entries()) {
      inventory.set(l.key, {
        listing: l.key, state: "available", candidate: "available", checked_at: new Date(now - 5000 - i),
        price: l.store === "costco" ? null : 38000 + i, streak: 2, last_restock: null,
      });
    }
    for (const page of pages) {
      if (!["series", "seriesShop", "shop", "format", "pair", "product", "retailer", "us", "coverage"].includes(page.kind)) continue;
      const relevant = listings.filter((l) =>
        (!page.product || l.product.id === page.product.id) && (!page.store || l.store === page.store) &&
        (!page.series || l.product.series === page.series) && (!page.format || page.format.match(l.product)) &&
        (!page.pair || page.pair.a === l.store || page.pair.b === l.store),
      );
      if (!relevant.length) continue;
      const result = (await stock(page)).replace(/<script[\s\S]*?<\/script>/g, "");
      for (const l of relevant) {
        const sample = inventory.get(l.key)!;
        expect(result, page.path + " " + l.key).toContain(sample.checked_at.toISOString());
        if (sample.price) expect(result, page.path + " " + l.key).toContain("$" + (sample.price / 100).toFixed(2));
      }
    }
  });

  it("keeps Walmart scheduled windows and past announcements separate from current stock on each matching page", async () => {
    const walmart = listings.find((l) => l.key === "walmart-19629303589")!;
    const now = publicNow();
    inventory.set(walmart.key, {
      listing: walmart.key, candidate: "available", state: "available", checked_at: new Date(now - 4000),
      streak: 2, price: 6273, last_restock: null,
    });
    const live: RetailEvent & { checkedAt: number } = {
      listing: walmart.key, kind: "drawing", scheduledOnly: true, startsAt: now - 60_000, endsAt: now + 3600_000,
      checkedAt: now - 90_000, url: drawingUrl, price: 5478,
    };
    const past = {
      listing: walmart.key, kind: "queue", startsAt: now - 4 * 86400_000, endsAt: now - 4 * 86400_000 + 2700_000,
      checkedAt: now - 4 * 86400_000 - 60_000, url: "https://www.walmart.com/ip/18710966734", price: 5397,
    };
    events.liveEvents.mockResolvedValue([live]);
    events.recentRetailEvents.mockResolvedValue([past, { ...past, url: "https://www.walmart.com/ip/15718673510", price: 8741 }]);
    for (const path of [
      walmart.path, walmart.product.path, "/pokemon/us/ascended-heroes", "/pokemon/us/ascended-heroes/walmart",
      "/pokemon/us/retailers/walmart", "/pokemon/us/coverage", "/pokemon/us/compare/target-vs-walmart",
      "/pokemon/us/restock-history", "/pokemon/us/releases",
    ]) {
      const page = pageMap.get(path)!;
      const result = page.kind === "releases" ? renderToStaticMarkup(await Releases())
        : page.kind === "history" ? renderToStaticMarkup(await HistoryView({ page })) : await stock(page);
      expect(result, path).toContain("Scheduled drawing · Verify at Walmart");
      expect(result, path).toContain("$54.78");
      expect(result, path).toContain("Queue announcement");
      expect(result, path).toContain("Advertised · Drop " + easternTime(past.startsAt));
      expect(result, path).toContain("$53.97");
      expect(result, path).toContain("Item 18710966734 · Last seen");
      expect(result, path).toContain(new Date(past.checkedAt).toISOString());
      expect(result, path).not.toContain(easternTime(past.endsAt));
      expect(result, path).not.toMatch(/\$62\.73|\$87\.41|schema.org\/InStock|drawing open|queue open/i);
    }
    for (const path of [
      "/pokemon/us/ascended-heroes/target", "/pokemon/us/prismatic-evolutions/walmart",
      "/pokemon/us/ascended-heroes/booster-bundle", "/pokemon/us/retailers/target",
    ]) {
      const result = await stock(pageMap.get(path)!);
      expect(result, path).not.toMatch(/\$54\.78|\$53\.97|Item 18710966734|Past retailer notices/);
    }
    events.liveEvents.mockResolvedValue([{ ...live, scheduledOnly: undefined }]);
    expect(renderToStaticMarkup(await Releases())).toContain("Scheduled drawing · Verify at Walmart");
  });

  it("keeps prior invitation, preorder and drawing notices with their original listings and dates", async () => {
    const now = publicNow();
    const etb = listings.filter((l) => l.product.id === "ascended-heroes-elite-trainer-box");
    const walmart = etb.find(l => l.store === "walmart")!;
    const amazon = etb.find(l => l.store === "amazon")!;
    const archive = [
      { listing: amazon.key, checkedAt: now - 3 * 86400_000, price: null, kind: "invitation", url: amazon.url, startsAt: null, endsAt: null },
      { listing: walmart.key, checkedAt: now - 3 * 86400_000, price: 5371, kind: "drawing", url: drawingUrl,
        startsAt: now - 2 * 86400_000, endsAt: now - 2 * 86400_000 + 3600_000 },
      { listing: walmart.key, checkedAt: now - 4 * 86400_000, price: 5371, kind: "preorder", url: walmart.url, startsAt: null, endsAt: null },
    ];
    events.recentRetailEvents.mockResolvedValue(archive);
    const html = await stock(pageMap.get(etb[0].product.path)!);
    expect(html).toContain("Invitation request");
    expect(html).toContain("Preorder listing");
    expect(html).toContain("Drawing announcement");
    expect(html).toContain("Advertised · " + easternTime(now - 2 * 86400_000));
    expect(html).not.toContain("schema.org/InStock");
    const amazonPage = await stock(pageMap.get(etb[0].product.path + "/amazon")!);
    expect(amazonPage).toContain("Invitation request");
    expect(amazonPage).not.toMatch(/Preorder listing|Drawing announcement|\$53\.71/);
  });

  it("keeps polling quality reports out of public stock, metadata, JSON-LD, search and AI directories", async () => {
    // Exercise a mix of confirmed and unknown stock so partial results cannot expose a success percentage.
    for (const [i, item] of listings.entries()) {
      const state = i % 2 ? "unknown" : "available";
      inventory.set(item.key, {
        listing: item.key, state, candidate: state, price: i % 2 ? null : 4999,
        checked_at: new Date(publicNow()), last_restock: null, streak: 2,
      });
    }
    const assertPublic = (text: string, path: string) => {
      expect(text, path).not.toMatch(/\b(?:success|valid|failure|error|timeout|on[- ]time)[_ -]?rate\b|\b(?:uptime|downtime|p50|p95|p99|percentile)\b/i);
      expect(text, path).not.toMatch(/\b(?:failed|successful|valid|missed) (?:checks|reads|polls|requests)\b/i);
      expect(text, path).not.toMatch(/\d\s*%\s*(?:of )?(?:all )?(?:checks|reads|polls|requests|successful|valid)\b/i);
    };
    for (const page of pages) {
      const props = { params: Promise.resolve({ parts: page.path.split("/").slice(2) }) };
      const stream = await renderToReadableStream(await PokemonPage(props));
      await stream.allReady;
      const markup = await new Response(stream).text();
      const text = markup.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
      assertPublic(JSON.stringify(await generateMetadata(props)) + " " + text, page.path);
    }
    assertPublic(pokemonLinks(false), "llms.txt");
    assertPublic(pokemonLinks(true), "llms-full.txt");
    assertPublic(JSON.stringify(pokemonSearch()), "site search");
  });

  it("exposes polling, confirmation and delivery as readable text with matching structured answers", async () => {
    const path = "/pokemon/help/timing";
    const props = { params: Promise.resolve({ parts: ["help", "timing"] }) };
    const meta = await generateMetadata(props);
    expect(meta.title).toContain("stock check intervals");
    expect(meta.description).toMatch(/saved Pokémon products as fast as every 5 seconds.*public stock pages.*every 30 seconds/i);
    const html = await renderAt(path, await PokemonPage(props));
    const visible = html.replace(/<script[^>]*>[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(visible).toContain("5+ min delay");
    expect(visible).toContain("Amazon’s featured offer and other sellers");
    expect(visible).not.toMatch(/every (15|60|120) seconds/);
    expect(visible).toContain("recheck a qualifying offer before alerting");
    expect(visible).toContain("delayed by at least 5 minutes. Member alerts skip this delay.");
    expect(visible).toContain(deliveryFaq.a);
    expect(visible).toContain(timing);
    expect(visible).toContain("separate schedules");
    expect(visible).toContain("Costco keeps its schedule even without subscribers.");
    expect(visible).toContain("on a fixed schedule for each online item and for each warehouse for item 2007495");
    expect(visible).toContain("We also check for queue signals.");
    const schema = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const service = schema.find((s) => s["@type"] === "Service");
    expect(service.description).toBe(timing);
    expect(service.subjectOf.url).toBe(meta.alternates?.canonical);
    const faq = schema.filter((s) => s["@type"] === "FAQPage");
    expect(faq).toHaveLength(1);
    expect(faq[0].mainEntity[0].acceptedAnswer.text).toBe(deliveryFaq.a);
    const home = await stock(pageMap.get("/pokemon")!);
    expect(home).toContain("Paid plans · Stock checks as fast as every 5 seconds");
    expect(home).toContain("Page refresh · 30s");
    const about = renderToStaticMarkup(createElement(About));
    expect(about).toContain("saved products are checked as fast as every 5 seconds");
    expect(about).not.toMatch(/<td>\d+s<\/td>/);
    expect(about).not.toContain("GameStop");
    expect(home).not.toContain("5-second target for paid alerts");
  });

  it("keeps Walmart queue notifications opt-in and explains the separate schedule to search readers", async () => {
    const initial = setupState({ picks: "destined-rivals-elite-trainer-box", step: "2" });
    const html = renderToStaticMarkup(createElement(PokemonSetup, { initial }));
    expect(html).not.toMatch(/Release alerts|Walmart drawings and queues|Phone Push|Email alerts/);
    const meta = await generateMetadata({ params: Promise.resolve({ parts: ["us", "releases"] }) });
    expect(meta.title).toContain("queues");
    for (const full of [false, true]) {
      const text = pokemonLinks(full);
      expect(text).toContain("We check for preorders around the clock.");
      expect(text).not.toContain("preorders at Walmart");
      expect(text).not.toMatch(/game\s*stop/i);
      expect(text).toContain("We check Walmart through the day");
      expect(text).toContain("5 minutes before a scheduled sale");
    }
  });

  it("names the relevant retailer and excludes manual guides from paid polling claims", async () => {
    for (const page of pages.filter((p) => p.kind === "retailer")) {
      const html = await stock(page);
      // A tracked Walmart listing asks about the product, so no figure is tied to one retailer.
      const named = "How often does RestockWire check " + page.product!.title + " at " + page.short + "?";
      const plain = page.store === "walmart" && Boolean(page.listing);
      const q = plain ? "How often does RestockWire check " + page.product!.title + "?" : named;
      expect(html, page.path).toContain(q);
      if (plain) expect(html, page.path).not.toContain(named);
      if (page.listing) {
        if (page.store === "costco") {
          expect(html).toContain("each Costco item online on a fixed schedule, with or without subscribers");
          expect(html).toContain("Pokémon Live refresh every 30 seconds");
          expect(html).not.toContain("Paid stock checks");
          expect(html).not.toContain("every 5 seconds");
        } else if (page.store === "amazon") {
          expect(html).toContain("Amazon · Featured offer and other sellers");
          expect(html).toContain("recheck a qualifying offer before alerting");
          expect(html).not.toMatch(/once a minute|Paid stock checks · 5s/);
        } else if (page.store === "walmart") {
          expect(html).toContain("RestockWire checks saved products as fast as every 5 seconds");
          expect(html).toContain("Pokémon Live refresh every 30 seconds");
          expect(html).toContain("Paid plans · Stock checks as fast as every 5 seconds");
          expect(html).not.toContain("15s target");
          expect(html).toContain("Page refresh · 30s");
          expect(html).not.toMatch(/(?<!as fast as )every 5 seconds|every 20 seconds/);
        } else {
          expect(page.store).toBe("target");
          expect(html).toContain("RestockWire checks saved products as fast as every 5 seconds");
          expect(html).toContain("Pokémon Live refresh every 30 seconds");
        }
        expect(html).toContain('href="/pokemon/help/timing"');
      } else {
        expect(html).toContain("requires a manual check");
        expect(html).not.toContain("every 5 seconds");
      }
    }
  });

  it("links both Target UPC designs to one watch and publishes only the available edition as an offer", async () => {
    const page = pageMap.get("/pokemon/us/30th-celebration/ultra-premium-collection/target")!;
    const [day, night] = page.items!;
    for (const item of [day, night]) {
      const state = item === night ? "available" : "unavailable";
      inventory.set(item.key, {
        listing: item.key, state, candidate: state, price: 24999, checked_at: new Date(publicNow()), last_restock: null, streak: 2,
      });
    }
    const html = await stock(page);
    expect(setupLinks(html)).toEqual(["/pokemon/setup?add=30th-celebration-ultra-premium-collection&focus=target"]);
    expect(html).toContain("Target listed Night for shipping at $249.99. Day was sold out online.");
    for (const item of [day, night]) {
      expect(html).toContain('href="' + item.url + '"');
      expect(pokemonLinks(true)).toContain(item.variant + " " + item.sku);
    }
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    expect(blocks.find((b) => b["@type"] === "Product")).not.toHaveProperty("offers");
    expect(html).not.toContain("schema.org/InStock");
    expect(blocks.filter((b) => b["@type"] === "Observation")).toMatchObject([{
      name: expect.stringContaining("Target"), observationDate: inventory.get(night.key)!.checked_at.toISOString(),
      observationAbout: { sku: night.sku, name: expect.stringContaining("Night"), url: night.url },
      unitText: "USD", value: 249.99,
    }]);
    expect(JSON.stringify(blocks.find((b) => b["@type"] === "FAQPage"))).toContain("Umbreon ex");
    expect(html).not.toContain("1014811357");
    const record = inventory.get(night.key)!;
    inventory.set(night.key, { ...record, state: "unavailable", candidate: "unavailable" });
    const sold = await stock(page);
    expect(sold).toContain("Day and Night were both sold out for shipping at Target.");
    expect(sold).not.toContain("schema.org/InStock");
    inventory.delete(night.key);
    expect(await stock(page)).not.toContain("both sold out");
  });

  it("distinguishes two Target posters on one page with independent purchase links and one slot", async () => {
    const url = "/pokemon/us/ascended-heroes/premium-poster-collection/target";
    const page = pageMap.get(url)!;
    const [lucario, gardevoir] = page.items!;
    for (const item of [lucario, gardevoir]) {
      const state = item === gardevoir ? "available" : "unavailable";
      inventory.set(item.key, {
        listing: item.key, state, candidate: state, price: 5499, checked_at: new Date(publicNow()), last_restock: null, streak: 2,
      });
    }
    const html = await stock(page);
    expect(setupLinks(html)).toEqual(["/pokemon/setup?add=ascended-heroes-premium-poster-collection&focus=target"]);
    expect(html).toContain('href="' + lucario.url + '"');
    expect(html).toContain('href="' + gardevoir.url + '"');
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    expect(blocks.find((b) => b["@type"] === "Product")).not.toHaveProperty("offers");
    expect(html).not.toContain("schema.org/InStock");
    expect(blocks.filter((b) => b["@type"] === "Observation")).toMatchObject([{
      name: expect.stringContaining("Target"), observationDate: inventory.get(gardevoir.key)!.checked_at.toISOString(),
      observationAbout: { sku: gardevoir.sku, name: expect.stringContaining("Mega Gardevoir"), url: gardevoir.url },
      unitText: "USD", value: 54.99,
    }]);
    expect(JSON.stringify(blocks.find((b) => b["@type"] === "FAQPage"))).toContain("Can I choose the poster design at Target?");
    expect(pokemonLinks(true)).toContain("Mega Gardevoir 95093982");
    expect(html).toContain("Offer was $5.00 above MSRP");
    inventory.clear();
    const unknown = await stock(page);
    expect(unknown).not.toContain('schema.org/InStock');
    expect(unknown).not.toContain("above MSRP");
  });

  it("explains each new edition without offering manual products for sale", async () => {
    for (const [path, term] of [
      ["30th-celebration/binder-collection", "196214158672"],
      ["phantasmal-flames/booster-bundle", "196214143371"],
      ["white-flare/elite-trainer-box", "Tornadus"],
      ["ascended-heroes/premium-poster-collection", "Mega Lucario"],
    ]) {
      const root = "/pokemon/us/" + path;
      for (const suffix of ["", "/target", "/amazon", "/walmart", "/costco"]) {
        const page = pageMap.get(root + suffix)!;
        const html = await stock(page);
        const metadata = await generateMetadata({ params: Promise.resolve({ parts: page.path.split("/").slice(2) }) });
        expect(metadata.alternates?.canonical).toBe("https://restockwire.com" + page.path);
        expect(html).toContain(term);
        expect(html).toContain('href="/pokemon/us/formats/');
        expect(html).toContain('"@type":"FAQPage"');
        expect(html).not.toContain('"@type":"Offer"');
        if (suffix === "/costco") expect(html).toContain("Manual check only at Costco");
      }
    }
  });

  it.each([
    ["2007493", "Which Perfect Order price"],
    ["2007495", "one five-tin set"],
    ["2007498", "waiting room confirm"],
  ])("publishes distinct Costco bundle guidance without claiming live stock for %s", async (sku, question) => {
    const listing = listings.find((l) => l.key === "costco-" + sku)!;
    const page = pageMap.get(listing.path)!;
    const html = await stock(page);
    expect(html).toContain("Costco bundle reference");
    expect(html).toContain('href="/pokemon/us/formats/multipacks"');
    expect(html).toContain('href="' + listing.url + '"');
    expect(html).not.toContain('"@type":"Offer"');
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    expect(JSON.stringify(blocks.find((b) => b["@type"] === "FAQPage"))).toContain(question);
    const guide = await stock(pageMap.get(listing.product.path + "/target")!);
    expect(guide).toContain("Manual check only at Target");
    expect(setupLinks(guide)).toEqual([]);
  });

  it("preselects the product on each listing and omits automatic alerts on manual guides", async () => {
    confirmCostcoSoldOut();
    for (const page of pages.filter((p) => p.product)) {
      const eligible = page.kind === "product" || Boolean(page.listing);
      const expected = eligible ? [setupPath + "?add=" + page.product!.id + (page.store ? "&focus=" + page.store : "")] : [];
      const html = await stock(page);
      expect(setupLinks(html), page.path).toEqual(expected);
      await checkNavigation(page.path, expected);
      expect(html.includes("Track this product"), page.path).toBe(eligible);
      if (!eligible) expect(html).toContain("No automatic alerts for this retailer and edition");
    }
  });

  it("keeps the edition and its active offers when a retailer closes", async () => {
    const active = listings.find((l) => l.key === "target-1012850570")!;
    for (const key of [active.key, "macys-29029624", "macys-29029625"]) {
      inventory.set(key, {
        listing: key, state: "available", candidate: "available", price: key === active.key ? 13999 : 34999,
        checked_at: new Date(publicNow()), last_restock: null, streak: 2,
      });
    }
    const html = await stock(pageMap.get(active.product.path)!);
    expect(html).toContain(active.url);
    expect(html).toContain("$139.99");
    expect(html).toContain('"sku":"' + active.sku + '"');
    expect(html).not.toMatch(/game\s*stop|422620|macy[’']?s|2902962[45]|349[.]99/i);
    expect(setupLinks(html)).toEqual([setupPath + "?add=" + active.product.id]);
    expect(setupState({ add: active.product.id, focus: "macys" }).focus).toBeUndefined();
  });

  it("shows all four retailers without restoring a retired listing from prior inventory", async () => {
    for (const key of ["samsclub-19170800669", "macys-22985031", "gamestop-422620"]) {
      inventory.set(key, {
        listing: key, state: "available", candidate: "available", price: 6998,
        checked_at: new Date(publicNow()), last_restock: null, streak: 2,
      });
    }
    for (const path of ["/pokemon", "/pokemon/us/coverage", "/pokemon/us/retailers", "/pokemon/us/prismatic-evolutions/super-premium-collection"]) {
      const html = await stock(pageMap.get(path)!);
      expect(html, path).not.toMatch(/game\s*stop|422620|macy[’']?s|22985031|sam[’']?s\s*club|19170800669|pending check|verification pending|\$69\.98/i);
    }
    const coverage = await stock(pageMap.get("/pokemon/us/coverage")!);
    expect(coverage).toContain("4 US retailers");
    expect(coverage).toContain(listings.length + " retailer listings");
  });

  it("prioritizes eligible series without promising alerts for an unmonitored store", async () => {
    confirmCostcoSoldOut();
    for (const page of pages.filter((p) => p.kind === "series" || p.kind === "seriesShop")) {
      const eligible = !page.store || products.some((p) => p.series === page.series && p.stores.includes(page.store!));
      const focus = slug(page.series!) + (page.store ? "%2F" + page.store : "");
      const expected = eligible ? [setupPath + "?focus=" + focus] : [];
      expect(setupLinks(await stock(page)), page.path).toEqual(expected);
      await checkNavigation(page.path, expected);
    }
  });

  it("keeps the same context on every retailer, format and comparison page", async () => {
    confirmCostcoSoldOut();
    const shops = pages.filter((p) => p.kind === "shop");
    expect(shops).toHaveLength(4);
    for (const page of [...shops, ...pages.filter((p) => p.kind === "format" || p.kind === "pair")]) {
      const expected = [setupPath + "?focus=" + page.path.split("/").at(-1)];
      if (page.kind !== "shop" || page.store !== "costco") {
        expect(setupLinks(await stock(page)), page.path).toEqual(expected);
      }
      await checkNavigation(page.path, expected);
    }
  });

  it("keeps every Costco tracking link when no stock check has answered, next to the manual check", async () => {
    const costco = listings.filter((l) => l.store === "costco");
    const shop = pageMap.get("/pokemon/us/retailers/costco")!;
    // No Costco reading at all. The alert links stay; only stock facts are withheld.
    const paused = await stock(shop);
    expect(paused).toContain(`Track all ${costco.length} Costco products`);
    expect(paused).not.toMatch(/>View product<\/a>|Reference \$/);
    const pausedPages = new Map<string, string>();
    for (const item of costco) {
      for (const path of [item.path, item.product.path]) {
        const page = await stock(pageMap.get(path)!);
        pausedPages.set(path, page);
        expect(page, path).toContain("Track this product");
        expect(page, path).toContain("Check Costco");
        expect(page, path).not.toContain("Price sources");
      }
    }
    confirmCostcoSoldOut();
    const normal = await stock(shop);
    expect(setupLinks(paused)).toEqual(setupLinks(normal));
    expect(setupLinks(normal).length).toBeGreaterThan(costco.length);
    for (const [path, page] of pausedPages) expect(setupLinks(page), path).toEqual(setupLinks(await stock(pageMap.get(path)!)));
    // One listing silent for longer than a reading stays current: its links stay too.
    const stale = costco[0];
    inventory.get(stale.key)!.checked_at = new Date(publicNow() - 100000);
    expect(setupLinks(await stock(shop))).toEqual(setupLinks(normal));
    expect(await stock(pageMap.get(stale.path)!)).toContain("Track this product");
  });

  it("opens the plans in setup whatever Costco last answered and shows only the stock result on the public product page", async () => {
    const item = listings.find((l) => l.store === "costco")!;
    const params = { picks: item.product.id, step: "3" };
    const setup = async () => renderToStaticMarkup(await Setup({ searchParams: Promise.resolve(params) }));
    // Costco silent for eleven minutes. The setup page does not read stock, so nothing there changes.
    inventory.set(item.key, {
      listing: item.key, state: "available", candidate: "available", price: null, checked_at: new Date(Date.now() - 11 * 60_000),
      last_restock: null, streak: 2,
    });
    const reads = readInventory.mock.calls.length;
    const ready = await setup();
    expect(readInventory.mock.calls.length).toBe(reads);
    expect(ready).not.toMatch(/unavailable for this selection|Check again/);
    // A visitor confirms the picks and gives an email. The plans follow the code.
    expect(ready).toContain("5 products · $5/mo");
    expect(ready).toContain('type="email"');
    expect(ready).not.toMatch(/Checkout ·|Choose ·/);
    const itemPage = await stock(pageMap.get(item.path)!);
    expect(itemPage).toContain("Tracking");
    expect(itemPage).toContain("Check Costco");
    expect(itemPage).toContain("Track this product");
    expect(itemPage).not.toContain("Costco online alerts are temporarily unavailable");
    inventory.set(item.key, {
      listing: item.key, state: "unavailable", candidate: "unavailable", price: null, checked_at: new Date(publicNow()),
      last_restock: null, streak: 2,
    });
    const picked = renderToStaticMarkup(await Setup({ searchParams: Promise.resolve({ ...params, plan: "5" }) }));
    expect(picked).toContain('type="email"');
    expect(picked).not.toMatch(/Checkout ·|Choose ·/);
    expect(await stock(pageMap.get(item.path)!)).toContain("Out of stock online");
  });

  it("shows confirmed Costco stock without a priced offer or a price limit", async () => {
    for (const item of listings.filter((l) => l.store === "costco")) {
      inventory.set(item.key, {
        listing: item.key, state: "available", candidate: "available", price: null, checked_at: new Date(publicNow()), last_restock: null, streak: 2,
      });
      const html = await stock(pageMap.get(item.product.path)!);
      expect(html).toContain("Confirmed online at Costco (check price at retailer)");
      expect(html).not.toContain('"@type":"Offer"');
      expect(html).not.toContain("You can select this limit");
      expect(html).not.toContain("every 5 seconds");
      const initial = setupState({ picks: item.product.id, step: "2" });
      const step = renderToStaticMarkup(createElement(PokemonSetup, { initial }));
      expect(step).toContain("Costco doesn’t report live prices");
      // Every Costco pick gets the ZIP box, without a switch. Only item 2007495
      // has warehouse reports, so another pick's box names that item.
      expect(step).toContain('aria-label="ZIP code"');
      expect(step).toContain('data-name="in-store"');
      expect(step).toContain("Near me");
      expect(step).not.toMatch(/Adds |In-store stock near me|type="checkbox"/);
      expect(step.includes("Costco in-store stock<span")).toBe(item.sku !== "2007495");
      if (item.sku !== "2007495") expect(step).toContain(" · " + localListing.product.title + "</span>");
      if (item.sku === "2007495") {
        expect(step).not.toMatch(/>Enter ZIP<|>Edit ZIP<|Enter a ZIP or use Near me|Enter your ZIP again/);
        // A link that asked for in-store alerts cannot carry the ZIP, so the box asks for it once more.
        const nearby = renderToStaticMarkup(createElement(PokemonSetup, { initial: { ...initial, local: true } }));
        expect(nearby).toContain("Enter your ZIP again for in-store alerts.");
        expect(nearby).not.toContain(" mi</button>");
      }
      expect(step).not.toContain("Maximum price in USD");
      const pricing = renderToStaticMarkup(createElement(PokemonSetup, { initial: { ...initial, step: 3 }, signed: true }));
      expect(pricing).toContain("Checks as fast as 5s</span>");
      expect(pricing).not.toContain("Your checks");
      expect(pricing).not.toContain("Fixed 15s stock checks");
      expect(pricing).not.toContain("6× faster");
      expect(pricing).not.toContain("Costco checks every");
      expect(pricing).toContain("In-store checks cover Costco item 2007495.");
    }
  });

  it("lets Costco shoppers review the full monitored set or a single bundle without starting checkout", async () => {
    confirmCostcoSoldOut();
    const bundles = products.filter((p) => p.stores.includes("costco"));
    const ids = bundles.map((p) => p.id);
    const html = await stock(pageMap.get("/pokemon/us/retailers/costco")!);
    const [all, ...singles] = setupLinks(html);
    const query = (path: string) => Object.fromEntries(new URL(path, "https://restockwire.com").searchParams);
    const draft = setupState(query(all));
    const plan = plans.find((p) => p.limit >= bundles.length)!;
    expect(html).toContain(`Track all ${bundles.length} Costco products`);
    expect(html).toContain(`$${plan.usd}/mo · up to ${plan.limit} products`);
    expect(html).toContain("Fixed checks · Page refresh 30s");
    expect(html).not.toContain("every 5 seconds");
    expect(html).not.toContain("schema.org/InStock");
    expect(draft).toMatchObject({ step: 1, focus: "costco", ids, usd: 0, caps: {}, emailEnabled: false, eventsEnabled: false });
    expect(selectedPlan(draft)).toEqual(plan);
    expect(query(all)).not.toHaveProperty("checkout");
    expect(setupState(query(setupFromQuery(query(all), "/account/pokemon")))).toEqual(draft);
    const step = renderToStaticMarkup(createElement(PokemonSetup, { initial: draft }));
    expect(step).toContain('aria-label="Step 1 of 3"');
    expect(step.match(/checked=""/g)).toHaveLength(ids.length);
    expect(togglePick(draft, ids[0]).ids).toEqual(ids.slice(1));
    const fromHeader = renderToStaticMarkup(createElement(PokemonSetup, { initial: setupState({ focus: "costco" }) }));
    expect(fromHeader).toContain(`Select all ${ids.length} Costco products for $${plan.usd}/mo`);
    expect(fromHeader).not.toContain('checked=""');
    const filtered = renderToStaticMarkup(createElement(PokemonSetup, { initial: setupState({ focus: "costco", format: "tins" }) }));
    expect(filtered).not.toContain(`Select all ${ids.length} Costco products`);
    expect(singles).toEqual(ids.map((id) => setupPath + "?add=" + id + "&focus=costco"));
    for (const [i, path] of singles.entries()) {
      expect(setupState(query(path))).toMatchObject({ step: 1, focus: "costco", ids: [ids[i]] });
      expect(html).toContain(`aria-label="Track ${bundles[i].title} at Costco"`);
    }
    for (const p of products) expect(html).toContain('href="' + p.path + '/costco"');
  });

  it("links every paid tier, the public catalog and help to the same setup while retaining pricing", async () => {
    const pricing = renderToStaticMarkup(createElement(Plans));
    const benefits = pricing.match(/<ul aria-label="Included in every plan"[^>]*>(.*?)<\/ul>/)?.[1] ?? "";
    const titles = Array.from(benefits.matchAll(/<li[^>]*>(.*?)<\/li>/g), (m) => m[1].replace(/<[^>]*>/g, ""));
    expect(titles).toEqual(["Checks as fast as 5s", "Instant phone alerts", "All retailers included"]);
    expect(pricing).toContain('href="/pokemon/help/timing"');
    expect(pricing).toContain(deliveryFaq.a);
    expect(pricing).not.toContain("$30");
    expect(pricing).not.toContain('href="/pokemon/pricing/12-products"');
    expect(setupLinks(pricing)).toEqual(plans.map((p) => setupPath + "?plan=" + p.usd));
    for (const plan of plans) {
      const target = setupPath + "?plan=" + plan.usd;
      const details = renderToStaticMarkup(createElement(Plans, { plan }));
      expect(details).toContain("Checks as fast as 5s");
      expect(details).not.toMatch(/Walmart &amp; Costco 15s|Other sellers 120s/);
      expect(details).toContain("All retailers included");
      expect(setupLinks(details)[0]).toBe(target);
      expect(setupLinks(await renderAt("/pokemon/pricing/" + plan.limit + "-products", createElement(PokemonSetupLink, { footer: true })))).toEqual([target]);
    }
    for (const path of ["/pokemon", "/pokemon/us", "/pokemon/us/coverage"]) {
      const html = await stock(pageMap.get(path)!);
      expect(setupLinks(html)).toContain(setupPath);
      expect(html).toContain('href="/pokemon/pricing"');
    }
    expect(setupLinks(renderToStaticMarkup(createElement(Help)))).toContain(setupPath);
  });

  it("keeps each board's Explore and Pricing links separate and setup in the page, search and footer", async () => {
    for (const path of ["/", "/pokemon", "/pokemon/us"]) {
      const html = await nav(path);
      expect(html.match(/<a /g)).toHaveLength(6);
      expect(html).toMatch(/Pokémon Live.*PS5 Live.*GPU Live.*Gold Live.*Explore.*Pricing/);
      expect(html).toContain('href="/gold"');
      expect(html).not.toContain('href="/gold/pricing"');
      expect(html).toContain('href="/ps5"');
      expect(html).toContain('href="/gpu"');
      expect(html).not.toContain('href="/gpu/pricing"');
      expect(html).not.toContain('href="/ps5/pricing"');
      expect(html).toContain('href="/pokemon/pricing"');
      expect(html).not.toMatch(/Stock map|Store finder|RestockWire|Duo Live/);
    }
    const ps = await nav("/ps5");
    expect(ps).toContain('href="/ps5/pricing"');
    expect(ps).toContain('href="/ps5/us"');
    expect(ps).not.toContain('href="/pokemon/pricing"');
    const gpu = await nav("/gpu/us/cards/rtx-5090");
    expect(gpu).toContain('href="/gpu/pricing"');
    expect(gpu).toContain('href="/gpu/us"');
    expect(gpu).not.toContain('href="/pokemon/pricing"');
    expect(gpu).not.toContain('href="/ps5/pricing"');
    const gold = await nav("/gold/us/types/oz-bars");
    expect(gold).toContain('href="/gold/pricing"');
    expect(gold).toContain('href="/gold/us"');
    expect(gold).not.toContain('href="/pokemon/pricing"');
    expect(gold).not.toContain('href="/gpu/pricing"');
    expect(await nav("/account/pokemon")).not.toContain("Duo Live");
    expect(await nav("/account")).not.toContain("Pokémon Live");
    await checkNavigation("/pokemon", [setupPath]);
    for (const path of ["/account/pokemon", "/pokemon/setup", "/pokemon/sso-callback"]) await checkNavigation(path, []);
    expect(setupLinks(await nav("/"))).toEqual([]);
    expect(setupLinks(await renderAt("/", createElement(SiteSearch)))).toEqual([setupPath]);
    expect(setupLinks(await renderAt("/", createElement(PokemonSetupLink, { footer: true })))).toEqual([setupPath]);
  });

  it("round-trips all twenty choices and plan through the header sign-in lightbox", () => {
    const state = setupState({ step: "3", plan: "20", picks: products.slice(0, 20).map((p) => p.id).join(",") });
    const url = setupUrl(state);
    location.path = setupPath;
    location.query = url.split("?")[1];
    const html = renderToStaticMarkup(createElement(AuthNav));
    const href = /href="([^"]+)"/.exec(html)![1].replaceAll("&amp;", "&");
    const signIn = new URL(href, "https://restockwire.com");
    expect(opensLightbox(signIn)).toBe(true);
    const next = signIn.searchParams.get("next");
    expect(afterSignInPath({ next, home: "/", paid: false })).toBe(url);
    location.signedIn = true;
    expect(renderToStaticMarkup(createElement(AuthNav))).toContain('href="/account/pokemon"');
  });
});
