import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ConsoleArt } from "@/components/ps5/ConsoleArt";
import { thumb } from "@/lib/ps5/art";
import { models, photo, type Model } from "@/lib/ps5/catalog";

const svg = (model: Model, view: "wide" | "thumb" = "wide") =>
  renderToStaticMarkup(createElement(ConsoleArt, { model, view }));
const count = (text: string, part: string) => text.split(part).length - 1;

describe("PS5 console pictures", () => {
  it("draws each console with the feature that tells it apart", () => {
    // Slim: one seam across the cover. Disc edition: the drive on the side. Pro: three stripes, no drive.
    expect(count(svg("digital"), 'data-name="seam"')).toBe(1);
    expect(count(svg("digital"), 'data-name="drive"')).toBe(0);
    expect(count(svg("disc"), 'data-name="seam"')).toBe(1);
    expect(count(svg("disc"), 'data-name="drive"')).toBe(1);
    expect(count(svg("pro"), 'data-name="stripe"')).toBe(3);
    expect(count(svg("pro"), 'data-name="seam"')).toBe(0);
    expect(count(svg("pro"), 'data-name="drive"')).toBe(0);
    expect(new Set(models.map((m) => svg(m))).size).toBe(models.length);
  });

  it("draws the Pro taller than the Slim", () => {
    expect(svg("pro")).toMatch(/scale\(1 1\.0\d+\)/);
    expect(svg("disc")).not.toMatch(/scale\(1 1\.0\d+\)/);
  });

  it("carries no words, no logo and no outside picture", () => {
    for (const model of models)
      for (const view of ["wide", "thumb"] as const) {
        const text = svg(model, view);
        expect(text).not.toMatch(/<text|<image|<use|href=|playstation|sony|ps5/i);
      }
  });

  it("keeps ids apart so two pictures can share a page", () => {
    const ids = (text: string) => [...text.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    const all = models.flatMap((m) => [...ids(svg(m, "wide")), ...ids(svg(m, "thumb"))]);
    expect(all.length).toBeGreaterThan(0);
    expect(new Set(all).size).toBe(all.length);
  });

  it("has both rendered files for every console, as WebP", () => {
    for (const model of models)
      for (const path of [photo(model), thumb(model)]) {
        const file = "public" + path;
        expect(existsSync(file), file).toBe(true);
        const head = readFileSync(file).subarray(0, 12);
        expect(head.subarray(0, 4).toString("latin1"), file).toBe("RIFF");
        expect(head.subarray(8, 12).toString("latin1"), file).toBe("WEBP");
      }
    // scripts/ops/ps5-aeo-live.ts refuses a full picture of 4,000 bytes or less.
    for (const model of models) expect(readFileSync("public" + photo(model)).length).toBeGreaterThan(4000);
  });
});
