// The 404 page offers the page the address was after (lib/notFound.ts). The addresses are the ones visitors
// really landed on in the three days to 2027-01-02.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { closestPages } from "../src/lib/notFound";

const hrefs = (path: string) => closestPages(path).map((p) => p.href);

describe("closest pages for an address that does not exist", () => {
  it("reads Costco and Pokémon out of made-up addresses", () => {
    for (const path of ["/costco", "/pokemon-costco", "/store/costco", "/store/costco/pokemon", "/retailers/costco/pokemon", "/restock/costco"])
      expect(hrefs(path)[0], path).toBe("/pokemon/us/retailers/costco");
    expect(hrefs("/costco")).toEqual(["/pokemon/us/retailers/costco", "/gold"]);
    expect(hrefs("/drops/pokemon-30th-celebration-costco")).toEqual(["/pokemon/us/retailers/costco", "/pokemon/us/30th-celebration"]);
    expect(hrefs("/products/pokemon-30th-celebration-ultra-premium-collection-day-and-night")[0]).toBe("/pokemon/us/30th-celebration");
    expect(hrefs("/pokemon-30th-celebration")[0]).toBe("/pokemon/us/30th-celebration");
    expect(hrefs("/trackers/pokemon")).toEqual(["/"]);
    expect(hrefs("/in-stock/pokemon")).toEqual(["/pokemon/us/in-stock", "/"]);
    expect(hrefs("/history")).toEqual(["/pokemon/us/restock-history"]);
  });

  it("sends the other sections' words to their boards", () => {
    expect(hrefs("/playstation/ps5-pro-restock")[0]).toBe("/ps5");
    expect(hrefs("/rtx-5090-stock")[0]).toBe("/gpu");
    expect(hrefs("/costco-gold-bars")).toEqual(["/gold"]);
    expect(hrefs("/walmart/pokemon")[0]).toBe("/pokemon/us/retailers/walmart");
    expect(hrefs("/walmart/ps5")).toEqual(["/ps5"]);
  });

  it("offers nothing special for an address that says nothing, and never more than two", () => {
    expect(hrefs("/search")).toEqual([]);
    expect(hrefs("/")).toEqual([]);
    expect(hrefs("/costco-target-walmart-amazon-pokemon-gold-ps5-rtx").length).toBe(2);
  });

  it("is what the 404 page renders, with every live board beside it", () => {
    expect(readFileSync("src/app/not-found.tsx", "utf8")).toContain("<NotFoundLinks />");
    const links = readFileSync("src/components/site/NotFoundLinks.tsx", "utf8");
    expect(links).toContain("closestPages(usePathname()");
    expect(links).toContain("[boards.pokemon, boards.ps5, boards.gpu, boards.gold]");
  });
});
