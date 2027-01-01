import { describe, it, expect } from "vitest";
import { searchIndex } from "@/lib/search";
import { GET } from "@/app/api/search-index/route";

const index = await GET().json();
describe("site search", () => {
  it("contains only reachable public Pokémon destinations with no phone catalogue", () => {
    expect(index.length).toBeGreaterThan(200);
    const urls = index.map((e: { h: string }) => e.h);
    expect(new Set(urls).size).toBe(index.length);
    expect(urls.every((h: string) => h === "/pokemon" || h.startsWith("/pokemon/"))).toBe(true);
    expect(JSON.stringify(index)).not.toMatch(/iphone|apple-stores|18[- ]pro/i);
  });
  it("does not resolve old model, store and ZIP searches", () => {
    for (const query of ["iPhone Duo", "18 Pro", "18 Pro Max", "Apple Fifth Avenue", "10001", "00000", "", "zzzz-nothing"]) {
      expect(searchIndex(index, query), query).toEqual([]);
    }
  });
  it("keeps the card search useful on a partial name, retail channel or item number", () => {
    expect(searchIndex(index, "Prismatic ETB").some(e => e.h.includes("prismatic-evolutions"))).toBe(true);
    expect(searchIndex(index, "walmart").some(e => e.h.includes("walmart"))).toBe(true);
    expect(searchIndex(index, "2007495")[0].h).toContain("costco");
    expect(searchIndex(index, "Pokémon", 4)).toHaveLength(4);
  });
});
