import { cards, type Brand, type Model, type Route, type Seller } from "./catalog";
export const us = "/gpu/us",
  catalogPath = us + "/cards",
  retailPath = us + "/retailers",
  brandRoot = us + "/brands",
  routeRoot = us + "/ways-to-buy",
  historyRoot = us + "/restock-history",
  compareRoot = us + "/compare",
  priceRoot = us + "/prices",
  helpRoot = "/gpu/help",
  pricing = "/gpu/pricing";
export const cardPath = (model: Model) => catalogPath + "/" + cards[model].slug;
export const retailerPath = (shop: Seller) => retailPath + "/" + shop;
/** One card at one retailer. */
export const listingPath = (model: Model, shop: Seller) => cardPath(model) + "/" + shop;
export const brandPath = (brand: Brand) => brandRoot + "/" + brand;
/** One card from one board maker. */
export const cardBrandPath = (model: Model, brand: Brand) => cardPath(model) + "/brands/" + brand;
/** One card in one product line. `line` is a slug from listings.ts, for example asus-rog-astral. */
export const linePath = (model: Model, line: string) => cardPath(model) + "/models/" + line;
/** The same three selections at one retailer: a product line, a maker’s cards of one model, a maker. */
export const lineShopPath = (model: Model, line: string, shop: Seller) => linePath(model, line) + "/" + shop;
/** A listing's retailer number as a path segment: 14-126-751, b0h34lvgfr. */
export const offerSlug = (sku: string) =>
  sku
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
/** One exact listing: one product at one retailer, by the retailer's own number. */
export const skuPath = (model: Model, line: string, shop: Seller, sku: string) =>
  lineShopPath(model, line, shop) + "/" + offerSlug(sku);
export const cardBrandShopPath = (model: Model, brand: Brand, shop: Seller) => cardBrandPath(model, brand) + "/" + shop;
export const brandShopPath = (brand: Brand, shop: Seller) => brandPath(brand) + "/" + shop;
export const methodPath = (route: Route) => routeRoot + "/" + route;
export const compareModels = (first: Model, second: Model) =>
  compareRoot + "/" + cards[first].slug + "-vs-" + cards[second].slug;
export const compareShops = (first: Seller, second: Seller) => compareRoot + "/" + first + "-vs-" + second;
export const historyPath = (m?: Model, s?: Seller) => historyRoot + (m ? "/" + cards[m].slug : "") + (s ? "/" + s : "");
export const pricePath = (m: Model) => priceRoot + "/" + cards[m].slug;
