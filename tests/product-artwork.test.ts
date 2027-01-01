import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { LogoMark } from "@/components/site/Logo";
import { ProductThumb } from "@/components/pokemon/ProductThumb";
import { products } from "@/lib/pokemon/catalog";
import sharp from "sharp";

it("every product has a distinct local package photo", async () => {
  const photos = new Set<string>();
  for (const { id } of products) {
    const path = "/img/pokemon/" + id + ".jpg";
    expect(renderToStaticMarkup(createElement(ProductThumb, { id }))).toContain('src="' + path + '"');
    const buf = readFileSync("public" + path);
    const meta = await sharp(buf).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBeGreaterThanOrEqual(192);
    expect(meta.height).toEqual(meta.width);
    photos.add(buf.toString("base64"));
  }
  expect(photos.size).toBe(products.length);
});

it("keeps web, notification, installed and tab artwork synchronized with the new mark", async () => {
  const art = (size: number, variant: "tile" | "maskable" | "badge" | "apple" = "tile") =>
    renderToStaticMarkup(createElement(LogoMark, { size, variant }));
  for (const file of ["public/icon.svg", "src/app/icon.svg"]) {
    expect(readFileSync(file, "utf8").trim()).toBe(art(64));
  }
  const ico = readFileSync("src/app/favicon.ico");
  const count = ico.readUInt16LE(4);
  expect(count).toBeGreaterThanOrEqual(3);
  for (let i = 0; i < count; i++) {
    const entry = 6 + 16 * i;
    const start = ico.readUInt32LE(entry + 12);
    const size = ico[entry];
    const bitmap = ico.subarray(start, start + ico.readUInt32LE(entry + 8));
    expect((await sharp(bitmap).metadata()).width).toBe(size);
    const color = await sharp(bitmap).extract({ left: Math.floor(size / 2), top: Math.floor(size / 8), width: 1, height: 1 }).raw().toBuffer();
    expect(color[2]).toBeGreaterThan(color[0]);
  }
  for (const [filename, size] of [["icon-192", 192], ["icon-512", 512], ["maskable-512", 512], ["apple-touch-icon", 180], ["badge-96", 96]] as const) {
    const file = sharp("public/icons/" + filename + ".png");
    expect((await file.metadata()).width).toBe(size);
    const sample = await file.extract({ left: size / 2, top: Math.floor(size / 8), width: 1, height: 1 }).ensureAlpha().raw().toBuffer();
    if (filename === "badge-96") expect(sample[3]).toBe(0);
    else expect(sample[2]).toBeGreaterThan(sample[0]);
  }
});
