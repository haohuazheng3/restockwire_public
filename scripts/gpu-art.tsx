/**
 * Render the card pictures from the vectors in src/components/gpu/GpuArt.tsx:
 *   npx tsx scripts/gpu-art.tsx            → public/gpu/<card>.webp and <card>-thumb.webp
 *   npx tsx scripts/gpu-art.tsx <folder>   → the same files as PNG in <folder>, to look at before replacing anything
 */
import { mkdirSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { GpuArt } from "../src/components/gpu/GpuArt";
import { cards, models } from "../src/lib/gpu/catalog";

const views = [
  ["wide", 600, ""],
  ["thumb", 256, "-thumb"],
] as const;

async function main() {
  const preview = process.argv[2];
  mkdirSync(preview ?? "public/gpu", { recursive: true });
  for (const model of models)
    for (const [view, size, suffix] of views) {
      const svg = Buffer.from(renderToStaticMarkup(<GpuArt model={model} view={view} />));
      // Drawn at three times the size, then reduced: thin lines keep clean edges.
      const image = sharp(svg, { density: 216 }).resize(size, size).flatten({ background: "#ffffff" });
      const file = (preview ?? "public/gpu") + "/" + cards[model].slug + suffix;
      const info = preview
        ? await image.png().toFile(file + ".png")
        : await image.webp({ quality: 92, effort: 6 }).toFile(file + ".webp");
      console.log(file, info.width + "x" + info.height, info.size + " B");
    }
}
void main();
