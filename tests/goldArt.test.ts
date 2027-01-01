import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GoldArt } from "@/components/gold/GoldArt";
import { thumb } from "@/lib/gold/art";
import { groups, photo, type Group } from "@/lib/gold/catalog";

const svg = (group: Group) => renderToStaticMarkup(createElement(GoldArt, { group }));

describe("gold pictures", () => {
  it("draws each group apart, on white, in a square", () => {
    expect(new Set(groups.map(svg)).size).toBe(groups.length);
    for (const g of groups) {
      expect(svg(g)).toContain('viewBox="0 0 600 600"');
      expect(svg(g)).toContain('<rect width="600" height="600" fill="#ffffff"');
    }
  });

  it("stamps a weight and a fineness only: no mint, no refiner, no retailer and no outside picture", () => {
    for (const g of groups) {
      const text = svg(g).replace('xmlns="http://www.w3.org/2000/svg"', "");
      expect(text).not.toMatch(/<image|<use|href=|https?:/i);
      expect(text).not.toMatch(
        /pamp|suisse|valcambi|argor|heraeus|perth|rand|royal|canadian|maple|eagle|buffalo|britannia|krugerrand|sunshine|costco|kirkland|fortuna/i,
      );
      const words = [...text.matchAll(/<text[^>]*>([^<]*)</g)].map((m) => m[1].trim()).filter(Boolean);
      for (const w of words) expect(w, g).toMatch(/^(?:FINE GOLD|999\.9|\d+(?:\.\d)? ?(?:g|oz)|ASSAY CERTIFICATE|GOLD|No\. 0+)$/);
    }
  });

  it("has both rendered files for every group, as WebP", () => {
    for (const g of groups)
      for (const path of [photo(g), thumb(g)]) {
        const file = "public" + path;
        expect(existsSync(file), file).toBe(true);
        const head = readFileSync(file).subarray(0, 12);
        expect(head.subarray(0, 4).toString("latin1"), file).toBe("RIFF");
        expect(head.subarray(8, 12).toString("latin1"), file).toBe("WEBP");
      }
    for (const g of groups) expect(readFileSync("public" + photo(g)).length).toBeGreaterThan(4000);
  });
});
