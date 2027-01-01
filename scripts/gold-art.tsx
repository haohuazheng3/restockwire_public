/**
 * Render the gold pictures from the vectors in src/components/gold/GoldArt.tsx:
 *   npx tsx scripts/gold-art.tsx            → public/gold/<group>.webp and <group>-thumb.webp
 *   npx tsx scripts/gold-art.tsx <folder>   → the same files as PNG in <folder>, to look at before replacing anything
 */
import { mkdirSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { GoldArt } from "../src/components/gold/GoldArt";
import { groups } from "../src/lib/gold/catalog";

const views = [
  ["wide", 600, ""],
  ["thumb", 256, "-thumb"],
] as const;

async function main() {
  const preview = process.argv[2];
  mkdirSync(preview ?? "public/gold", { recursive: true });
  for (const group of groups)
    for (const [, size, suffix] of views) {
      const svg = Buffer.from(renderToStaticMarkup(<GoldArt group={group} />));
      // Drawn at three times the size, then reduced: thin lines keep clean edges.
      const image = sharp(svg, { density: 216 }).resize(size, size).flatten({ background: "#ffffff" });
      const file = (preview ?? "public/gold") + "/" + group + suffix;
      const info = preview
        ? await image.png().toFile(file + ".png")
        : await image.webp({ quality: 92, effort: 6 }).toFile(file + ".webp");
      console.log(file, info.width + "x" + info.height, info.size + " B");
    }
}
void main();
