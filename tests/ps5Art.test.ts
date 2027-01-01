import { existsSync, readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { thumb } from "@/lib/ps5/art";
import { models, photo } from "@/lib/ps5/catalog";

describe("PS5 console pictures", () => {
  it("has the product photo and its small square cut for every console, as WebP", async () => {
    for (const model of models)
      for (const [path, size] of [
        [photo(model), 600],
        [thumb(model), 256],
      ] as const) {
        const file = "public" + path;
        expect(existsSync(file), file).toBe(true);
        const head = readFileSync(file).subarray(0, 12);
        expect(head.subarray(0, 4).toString("latin1"), file).toBe("RIFF");
        expect(head.subarray(8, 12).toString("latin1"), file).toBe("WEBP");
        const meta = await sharp(file).metadata();
        expect([meta.width, meta.height], file).toEqual([size, size]);
      }
  });

  it("keeps the full photo above the size the live check asks for", () => {
    // scripts/ops/ps5-aeo-live.ts refuses a full picture of 4,000 bytes or less.
    for (const model of models) expect(readFileSync("public" + photo(model)).length).toBeGreaterThan(4000);
  });

  it("shows a different picture for each console", () => {
    for (const path of [photo, thumb]) {
      const files = models.map((m) => readFileSync("public" + path(m)).toString("base64"));
      expect(new Set(files).size).toBe(models.length);
    }
  });

  it("no longer ships the drawn pictures", () => {
    expect(existsSync("src/components/ps5/ConsoleArt.tsx")).toBe(false);
    expect(existsSync("scripts/ps5-art.tsx")).toBe(false);
  });
});
