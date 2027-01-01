import { consoles, type Model, type Seller, type Route } from "./catalog";
export const us = "/ps5/us",
  catalogPath = us + "/consoles",
  retailPath = us + "/retailers",
  localPath = us + "/stores",
  routeRoot = us + "/ways-to-buy",
  historyRoot = us + "/restock-history",
  compareRoot = us + "/compare",
  priceRoot = us + "/prices",
  helpRoot = "/ps5/help",
  pricing = "/ps5/pricing";
export const consolePath = (model: Model) => catalogPath + "/" + consoles[model].slug;
export const retailerPath = (shop: Seller) => retailPath + "/" + shop;
export const listingPath = (model: Model, shop: Seller) => consolePath(model) + "/" + shop;
export const methodPath = (route: Route) => routeRoot + "/" + route;
export const modelMethod = (model: Model, r: Route) => consolePath(model) + "/" + r;
export const compareModels = (first: Model, second: Model) =>
  compareRoot + "/" + consoles[first].slug + "-vs-" + consoles[second].slug;
export const compareShops = (first: Seller, second: Seller) => compareRoot + "/" + first + "-vs-" + second;
export const historyPath = (m?: Model, s?: Seller) =>
  historyRoot + (m ? "/" + consoles[m].slug : "") + (s ? "/" + s : "");
