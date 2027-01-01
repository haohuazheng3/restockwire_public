/**
 * Render the console pictures from the vectors in src/components/ps5/ConsoleArt.tsx:
 *   npx tsx scripts/ps5-art.tsx            → public/ps5/<model>.webp and <model>-thumb.webp
 *   npx tsx scripts/ps5-art.tsx <folder>   → the same files as PNG in <folder>, to look at before replacing anything
 */
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { ConsoleArt } from "../src/components/ps5/ConsoleArt";
import { models } from "../src/lib/ps5/catalog";

const views = [
  ["wide", 600, ""],
  ["thumb", 256, "-thumb"],
] as const;

async function main() {
  const preview = process.argv[2];
  for (const model of models)
    for (const [view, size, suffix] of views) {
      const svg = Buffer.from(renderToStaticMarkup(<ConsoleArt model={model} view={view} />));
      // Drawn at three times the size, then reduced: thin seams keep clean edges.
      const image = sharp(svg, { density: 216 }).resize(size, size).flatten({ background: "#ffffff" });
      const file = (preview ?? "public/ps5") + "/" + model + suffix;
      const info = preview
        ? await image.png().toFile(file + ".png")
        : await image.webp({ quality: 92, effort: 6 }).toFile(file + ".webp");
      console.log(file, info.width + "x" + info.height, info.size + " B");
    }
}
void main();
