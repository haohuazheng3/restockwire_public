// The Costco gold board: gold bars and gold coins Costco sells online in the US. One retailer, one way to buy
// (online, shipped), and a catalog of listings taken from Costco's own product answers (listings.json).
export const goldBase = "https://restockwire.com";
export const goldRoot = "/gold";
export const goldAccount = "/account/gold";
export const shop = "Costco";

/** What a member picks: a group of listings, never one of the hundred listings. */
export const groups = ["oz-bars", "small-bars", "large-bars", "coins"] as const;
export type Group = (typeof groups)[number];
export const groupInfo: Record<Group, { name: string; short: string; one: string; sizes: string; blurb: string }> = {
  "oz-bars": {
    name: "1 oz gold bars",
    short: "1 oz bars",
    one: "1 oz gold bar",
    sizes: "1 troy ounce",
    blurb: "The size most buyers want: one troy ounce, every refiner Costco lists.",
  },
  "small-bars": {
    name: "Small gold bars",
    short: "Small bars",
    one: "small gold bar",
    sizes: "2.5 g to 25 g",
    blurb: "Bars under one ounce, from 2.5 grams to multigram packs of 25 grams.",
  },
  "large-bars": {
    name: "Large gold bars",
    short: "Large bars",
    one: "large gold bar",
    sizes: "50 g to 10 oz",
    blurb: "Bars of 50 grams and up, through 100 grams to 10 ounces.",
  },
  coins: {
    name: "Gold coins",
    short: "Gold coins",
    one: "gold coin",
    sizes: "1 oz coins",
    blurb: "One-ounce gold coins from government mints.",
  },
};
export const isGroup = (x: unknown): x is Group => groups.includes(x as Group);

export const mintNames = {
  pamp: "PAMP Suisse",
  "argor-heraeus": "Argor-Heraeus",
  "perth-mint": "The Perth Mint",
  "royal-canadian-mint": "Royal Canadian Mint",
  "royal-mint": "The Royal Mint",
  "rand-refinery": "Rand Refinery",
  valcambi: "Valcambi",
  "sunshine-minting": "Sunshine Minting",
  "us-mint": "United States Mint",
  other: "Other",
} as const;
export type Mint = keyof typeof mintNames;
export const mints = Object.keys(mintNames).filter((m) => m !== "other") as Mint[];

/** Grams in a troy ounce, the unit gold is priced in. */
export const ounce = 31.1035;
/** The price of one troy ounce of a listing, in cents. */
export const perOunce = (cents: number, grams: number) => Math.round((cents * ounce) / grams);

export const prices = [10] as const;
export type Plan = (typeof prices)[number];
export const isPlan = (x: unknown): x is Plan => prices.includes(x as Plan);
const planNames: Record<Plan, string> = { 10: "Standard" };
export const planName = (usd: Plan) => planNames[usd];

export const money = (cents: number) =>
  "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const label = (g: Group) => groupInfo[g].name;
export const photo = (g: Group) => "/gold/" + g + ".webp";

// The one way this site states speed, the same on every board.
export const fastSeconds = 5;
export const fastChecksTag = "Checks as fast as 5s";
export const fastChecks = "as fast as every 5 seconds";

/**
 * How long a public reading counts as current. A listing in the continuous rotation is read again within a couple
 * of minutes, and the rest within the half hour. The public pages add their five minutes on top.
 */
export const shelfLife = (hot: boolean) => (hot ? 15 : 55) * 60_000;
/** Public pages show a reading once it is five minutes old, like the other boards. */
export const publicDelay = 5 * 60_000;
