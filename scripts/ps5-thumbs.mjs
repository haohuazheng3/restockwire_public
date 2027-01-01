/**
 * The square console picture for small tiles, cut from the product photo of each console:
 *   node scripts/ps5-thumbs.mjs            → public/ps5/<model>-thumb.webp
 *   node scripts/ps5-thumbs.mjs <folder>   → the same files as PNG in <folder>, to look at first
 * The photo shows the retail box on the left and the console with its controller on the right. At 40 px the
 * whole photo is too small to read, so the tile shows the console and controller only.
 */
import sharp from "sharp";

const models = ["disc", "digital", "pro"];
const size = 256;
const margin = 8;

// Runs of rows or columns that hold anything but the white background.
function runs(counts) {
  const out = [];
  let start = -1;
  counts.forEach((n, i) => {
    if (n > 0 && start < 0) start = i;
    if (start >= 0 && (n === 0 || i === counts.length - 1)) {
      out.push([start, n === 0 ? i - 1 : i]);
      start = -1;
    }
  });
  return out;
}

for (const model of models) {
  const source = "public/ps5/" + model + ".webp";
  const { data, info } = await sharp(source)
    .flatten({ background: "#ffffff" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const ink = (x, y) => {
    const i = (y * width + x) * channels;
    return data[i] < 242 || data[i + 1] < 242 || data[i + 2] < 242;
  };
  const cols = Array.from(
    { length: width },
    (_, x) => Array.from({ length: height }, (_, y) => ink(x, y)).filter(Boolean).length,
  );
  const groups = runs(cols);
  // The first group is the box; the console and controller are everything after it.
  if (groups.length < 2)
    throw new Error(source + ": expected the box and the console apart, found " + groups.length + " group(s)");
  const left = groups[1][0];
  const right = groups[groups.length - 1][1];
  const rows = Array.from(
    { length: height },
    (_, y) => Array.from({ length: right - left + 1 }, (_, k) => ink(left + k, y)).filter(Boolean).length,
  );
  const band = runs(rows);
  const top = band[0][0];
  const bottom = band[band.length - 1][1];
  const box = {
    left: Math.max(0, left - margin),
    top: Math.max(0, top - margin),
    width: Math.min(width, right + margin + 1) - Math.max(0, left - margin),
    height: Math.min(height, bottom + margin + 1) - Math.max(0, top - margin),
  };
  const image = sharp(source)
    .flatten({ background: "#ffffff" })
    .extract(box)
    .resize(size, size, { fit: "contain", background: "#ffffff" });
  const preview = process.argv[2];
  const file = (preview ?? "public/ps5") + "/" + model + "-thumb";
  const made = preview
    ? await image.png().toFile(file + ".png")
    : await image.webp({ quality: 90, effort: 6 }).toFile(file + ".webp");
  console.log(file, made.width + "x" + made.height, made.size + " B", "from", JSON.stringify(box));
}
