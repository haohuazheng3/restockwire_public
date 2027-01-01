import { type Group, type Mint, mintNames } from "./catalog";
import catalog from "./listings.json";

// Every row comes from Costco's own product answer (scripts/ops/gold-catalog.mjs): item number, Costco's name,
// bar or coin, grams of gold, the weight as Costco words it, the mint, "new in assay", and whether Costco was
// repricing it when the catalog was built.
type Row = [string, string, "bar" | "coin", number, string, string, number, number];
export type Listing = {
  sku: string;
  key: string;
  name: string;
  kind: "bar" | "coin";
  grams: number;
  weight: string;
  weightSlug: string;
  mint: Mint;
  group: Group;
  assay: boolean;
  /** Costco was repricing it with the gold price when the catalog was built. */
  seed: boolean;
  url: string;
  slug: string;
};
const slugOf = (s: string) =>
  s
    .toLowerCase()
    .replace(/1\/2/g, "half")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const groupOf = (kind: string, grams: number): Group =>
  kind === "coin" ? "coins" : grams < 31.1 ? "small-bars" : grams < 31.2 ? "oz-bars" : "large-bars";
export const listings: Listing[] = (catalog.rows as Row[]).map(([sku, name, kind, grams, weight, mint, assay, seed]) => ({
  sku,
  key: "costco:" + sku,
  name,
  kind,
  grams,
  weight,
  weightSlug: slugOf(weight),
  mint: (mint in mintNames ? mint : "other") as Mint,
  group: groupOf(kind, grams),
  assay: !!assay,
  seed: !!seed,
  // Costco's own search opens the product page of an item number.
  url: "https://www.costco.com/CatalogSearch?keyword=" + sku,
  slug: slugOf(name) + "-" + sku,
}));
export const byKey = new Map(listings.map((l) => [l.key, l]));
export const bySlug = new Map(listings.map((l) => [l.slug, l]));
export const inGroup = (g: Group) => listings.filter((l) => l.group === g);

/** The weights Costco lists, lightest first, with the listings of each. */
export type Weight = { slug: string; name: string; grams: number; items: Listing[] };
export const weights: Weight[] = [];
for (const l of listings) {
  let w = weights.find((x) => x.slug === l.weightSlug);
  if (!w) weights.push((w = { slug: l.weightSlug, name: l.weight, grams: l.grams, items: [] }));
  w.items.push(l);
}
weights.sort((a, b) => a.grams - b.grams);
export const weightBySlug = new Map(weights.map((w) => [w.slug, w]));
