import type { Group, Mint } from "./catalog";
import type { Listing } from "./listings";

// Every address of the gold section. The live board is /gold, the pages for search and AI readers sit under
// /gold/us, help under /gold/help.
export const us = "/gold/us";
export const listingsRoot = us + "/listings";
export const typeRoot = us + "/types";
export const weightRoot = us + "/weights";
export const mintRoot = us + "/mints";
export const priceRoot = us + "/prices";
export const priceHistoryRoot = us + "/price-history";
export const restockRoot = us + "/restocks";
export const selloutRoot = us + "/sell-outs";
export const helpRoot = "/gold/help";
export const pricing = "/gold/pricing";
export const typePath = (g: Group) => typeRoot + "/" + g;
export const weightPath = (slug: string) => weightRoot + "/" + slug;
export const mintPath = (m: Mint) => mintRoot + "/" + m;
export const mintWeightPath = (m: Mint, slug: string) => mintRoot + "/" + m + "/" + slug;
export const itemPath = (l: Listing) => us + "/item/" + l.slug;
export const pricePath = (g: Group) => priceRoot + "/" + g;
/** A scope is a group, a weight or a mint, by its slug. */
export const priceHistoryPath = (scope: string) => priceHistoryRoot + "/" + scope;
export const restockPath = (scope: string) => restockRoot + "/" + scope;
export const selloutPath = (g: Group) => selloutRoot + "/" + g;
