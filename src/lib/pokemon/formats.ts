import type { products } from "./catalog";

type Card = (typeof products)[number];
export const formats = [
  {
    id: "elite-trainer-boxes",
    label: "ETB",
    name: "Elite Trainer Boxes (ETBs)",
    match: (p: Card) => p.name === "Elite Trainer Box",
    hint: "Compare standard boxes across sets. Check the promo card and pack count to distinguish a regular ETB from an exclusive edition.",
  },
  {
    id: "booster-bundles",
    label: "Booster Bundle",
    name: "Booster Bundles",
    match: (p: Card) => p.name === "Booster Bundle",
    hint: "Compare standalone six-pack boxes. A bundle packed with an ETB is sold as a separate product.",
  },
  {
    id: "booster-display-boxes",
    label: "Booster Box",
    name: "Booster Display Boxes",
    match: (p: Card) => p.name === "Booster Display Box",
    hint: "Compare sealed 36-pack displays, which stores also call booster boxes. A case of several displays is a different offer.",
  },
  {
    id: "tins",
    label: "Tin",
    name: "Tins and Mini Tins",
    match: (p: Card) => p.name.endsWith("Tin"),
    hint: "Compare the two tin sizes. Retailers may assign artwork at random, so review both the tin size and the style selector.",
  },
  {
    id: "collections",
    label: "Collection",
    name: "Collections and ex Boxes",
    match: (p: Card) => /Collection|ex Box/.test(p.name) && !p.stores.includes("costco"),
    hint: "Look at the featured character, promo and box contents. A figure, poster and premium collection can belong to the same series.",
  },
  {
    id: "multipacks",
    label: "Multipack",
    name: "Costco multipacks",
    match: (p: Card) => p.stores.includes("costco"),
    hint: "Compare the contents of each Costco item. Each price applies to the whole pack and each pack uses one watch.",
  },
] as const;

export type ProductFormat = (typeof formats)[number]["id"] | "";

export function productFormat(value: unknown): ProductFormat {
  return formats.find((f) => f.id === value)?.id ?? "";
}
