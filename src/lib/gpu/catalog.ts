/** US catalog for the RTX 50-series board. Light on purpose: client screens import it. Listings live in listings.ts. */
export const gpuBase = "https://restockwire.com";
export const gpuRoot = "/gpu";
export const gpuAccount = "/account/gpu";
export const msrpSource = "https://www.nvidia.com/en-us/geforce/graphics-cards/50-series/";
export const models = ["5090", "5080", "5070"] as const;
export type Model = (typeof models)[number];
export const cards = {
  "5090": {
    name: "RTX 5090",
    full: "NVIDIA GeForce RTX 5090",
    slug: "rtx-5090",
    memory: "32 GB GDDR7",
    power: "575 W, 1000 W supply",
    msrp: 199900,
    capPercent: 200,
    launched: "January 30, 2025",
    purpose: "For 4K at high refresh rates and local AI work that needs 32 GB.",
    check:
      "Match RTX 5090 and 32 GB in the title. Skip prebuilt PCs, laptops, water blocks and the China-only RTX 5090 D.",
  },
  "5080": {
    name: "RTX 5080",
    full: "NVIDIA GeForce RTX 5080",
    slug: "rtx-5080",
    memory: "16 GB GDDR7",
    power: "360 W, 850 W supply",
    msrp: 99900,
    capPercent: 100,
    launched: "January 30, 2025",
    purpose: "4K gaming at about half the price of an RTX 5090, with 16 GB of memory.",
    check: "Match RTX 5080 and 16 GB in the title. An RTX 5070 Ti also has 16 GB and is a different card.",
  },
  "5070": {
    name: "RTX 5070",
    full: "NVIDIA GeForce RTX 5070",
    slug: "rtx-5070",
    memory: "12 GB GDDR7",
    power: "250 W, 650 W supply",
    msrp: 54900,
    capPercent: 75,
    launched: "March 5, 2025",
    purpose: "1440p gaming at the lowest price of the three, with 12 GB of memory.",
    check: "Match RTX 5070 and 12 GB in the title. The RTX 5070 Ti has 16 GB and is tracked nowhere on this board.",
  },
} as const;
export const sellers = ["best-buy", "newegg", "amazon", "walmart", "asus-store", "zotac-store"] as const;
export type Seller = (typeof sellers)[number];
export const shopNames: Record<Seller, string> = {
  "best-buy": "Best Buy",
  newegg: "Newegg",
  amazon: "Amazon",
  walmart: "Walmart",
  "asus-store": "ASUS Store",
  "zotac-store": "Zotac Store",
};
export const brands = ["asus", "msi", "gigabyte", "pny", "zotac", "nvidia"] as const;
export type Brand = (typeof brands)[number];
export const brandNames: Record<Brand, string> = {
  asus: "ASUS",
  msi: "MSI",
  gigabyte: "Gigabyte",
  pny: "PNY",
  zotac: "Zotac",
  nvidia: "NVIDIA",
};
export const routes = ["shipping", "queue"] as const;
export type Route = (typeof routes)[number];
export const routeLabel: Record<Route, string> = { shipping: "Shipping", queue: "Online queue" };
// One plan: every card, every retailer. The array stays so a second plan is one entry away.
export const prices = [5] as const;
export type Plan = (typeof prices)[number];
const planNames: Record<Plan, string> = { 5: "Standard" };
export const planName = (usd: Plan) => planNames[usd];
export const isPlan = (p: unknown): p is Plan => p === 5;
export const money = (cents: number) =>
  "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const label = (id: Model) => cards[id].name;
export const photo = (id: Model) => "/gpu/" + cards[id].slug + ".webp";
// Seconds between checks. `regular` feeds the public board, `paid` runs for the cards a member picked.
export const cadence: Record<Seller, { regular: number; paid: number }> = {
  "best-buy": { regular: 120, paid: 30 },
  newegg: { regular: 120, paid: 30 },
  amazon: { regular: 300, paid: 60 },
  walmart: { regular: 300, paid: 60 },
  "asus-store": { regular: 120, paid: 30 },
  "zotac-store": { regular: 120, paid: 30 },
};
// Founders Edition cards are the only ones sold at NVIDIA's price and sell out in minutes: their own lane.
export const foundersCadence = { regular: 60, paid: 5 };
// One statement of speed on every page and screen (the owner, 2026-12-30): the fastest member lane. No page
// prints the interval of one retailer.
export const fastSeconds = Math.min(foundersCadence.paid, ...Object.values(cadence).map((c) => c.paid));
export const fastChecksTag = "Checks as fast as " + fastSeconds + "s";
export const fastChecks = "as fast as every " + fastSeconds + " seconds";
export const shelfLife = (shop: Seller) => Math.max(90_000, cadence[shop].regular * 3000);
export const modelBySlug = (slug: string) => models.find((m) => cards[m].slug === slug);
