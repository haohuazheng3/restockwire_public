import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GpuArt, shapes } from "@/components/gpu/GpuArt";
import { thumb } from "@/lib/gpu/art";
import { models, photo, type Model } from "@/lib/gpu/catalog";

const svg = (model: Model, view: "wide" | "thumb" = "wide") =>
  renderToStaticMarkup(createElement(GpuArt, { model, view }));
const count = (text: string, part: string) => text.split(part).length - 1;

describe("graphics card pictures", () => {
  it("draws each card with what tells it apart", () => {
    // RTX 5090 and 5080: three fans. RTX 5070: two. The 5090 is the longest and the thickest.
    expect(count(svg("5090"), 'data-name="fan"')).toBe(3);
    expect(count(svg("5080"), 'data-name="fan"')).toBe(3);
    expect(count(svg("5070"), 'data-name="fan"')).toBe(2);
    expect(shapes["5090"].length).toBeGreaterThan(shapes["5080"].length);
    expect(shapes["5080"].length).toBeGreaterThan(shapes["5070"].length);
    expect(shapes["5090"].depth).toBeGreaterThan(shapes["5080"].depth);
    expect(shapes["5080"].depth).toBeGreaterThan(shapes["5070"].depth);
    expect(new Set(models.map((m) => svg(m))).size).toBe(models.length);
  });

  it("carries no words, no logo and no outside picture", () => {
    for (const model of models)
      for (const view of ["wide", "thumb"] as const) {
        const text = svg(model, view);
        expect(text).not.toMatch(/<text|<image|<use|href=|nvidia|geforce|rtx|asus|msi|gigabyte|zotac|pny/i);
      }
  });

  it("keeps ids apart so two pictures can share a page", () => {
    const ids = (text: string) => [...text.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    const all = models.flatMap((m) => [...ids(svg(m, "wide")), ...ids(svg(m, "thumb"))]);
    expect(all.length).toBeGreaterThan(0);
    expect(new Set(all).size).toBe(all.length);
  });

  it("stays inside its square", () => {
    for (const model of models)
      for (const [view, size, scale] of [
        ["wide", 600, 0.86],
        ["thumb", 256, 0.43],
      ] as const) {
        const { length, depth } = shapes[model];
        expect(scale * (length + depth * 0.78), model + " " + view).toBeLessThan(size - 4);
      }
  });

  it("has both rendered files for every card, as WebP", () => {
    for (const model of models)
      for (const path of [photo(model), thumb(model)]) {
        const file = "public" + path;
        expect(existsSync(file), file).toBe(true);
        const head = readFileSync(file).subarray(0, 12);
        expect(head.subarray(0, 4).toString("latin1"), file).toBe("RIFF");
        expect(head.subarray(8, 12).toString("latin1"), file).toBe("WEBP");
      }
    for (const model of models) expect(readFileSync("public" + photo(model)).length).toBeGreaterThan(4000);
  });
});
