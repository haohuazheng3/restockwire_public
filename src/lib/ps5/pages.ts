import {
  type Model,
  type Seller,
  type Route,
  models,
  consoles,
  label,
  sellers,
  shopNames,
  routes,
  routeLabel,
  item,
} from "./catalog";
import { type Location, geoIndex, regions, restockPath, scopedPath } from "./directory";
import {
  catalogPath,
  retailPath,
  us,
  localPath,
  routeRoot,
  historyRoot,
  compareRoot,
  priceRoot,
  helpRoot,
  pricing,
  consolePath,
  retailerPath,
  listingPath,
  methodPath,
  modelMethod,
  historyPath,
  compareModels,
  compareShops,
} from "./paths";

export const topics = {
  "how-alerts-work": "How do PS5 stock alerts work?",
  "price-limits": "How do I track a PS5 at retail price?",
  "phone-push": "How do I set up PS5 Phone Push?",
  "stock-checks": "How often does RestockWire check PS5 stock?",
  "pickup-vs-in-store": "Does PS5 pickup mean I can buy it in the store?",
  "third-party-sellers": "Who actually sells the PS5 in a marketplace offer?",
  "disc-drive": "Which PS5 includes a disc drive?",
  bundles: "How much extra does a Costco PS5 bundle cost?",
  membership: "How do I change or cancel PS5 alerts?",
};
export type Topic = keyof typeof topics;
export type Kind =
  | "live"
  | "country"
  | "catalog"
  | "retailers"
  | "route-index"
  | "model"
  | "seller"
  | "method"
  | "offer"
  | "stores"
  | "geo"
  | "history"
  | "prices"
  | "compare"
  | "guides"
  | "guide"
  | "pricing";
export type PageSpec = {
  path: string;
  kind: Kind;
  title: string;
  heading: string;
  model?: Model;
  seller?: Seller;
  route?: Route;
  geo?: Location;
  otherModel?: Model;
  otherSeller?: Seller;
  topic?: Topic;
};
type PageOptions = Partial<Omit<PageSpec, "path" | "kind" | "title" | "heading">>;
const core = new Map<string, PageSpec>();
function add(kind: Kind, path: string, title: string, heading: string, opts: PageOptions = {}) {
  if (core.has(path)) throw new Error("Duplicate PS5 page " + path);
  core.set(path, { path, kind, title, heading, ...opts });
}
add("live", "/ps5", "PS5 stock tracker & restock alerts in the US", "PS5 Live");
add("country", us, "Where to buy a PS5 in the US", "Where can I buy a PS5 in the US?");
add("catalog", catalogPath, "PS5 consoles by model, storage and disc drive", "Which PS5 should I look for?");
add("retailers", retailPath, "PS5 retailers in the US by purchase option", "Which stores sell PS5 consoles?");
add("route-index", routeRoot, "PS5 shipping, pickup, in-store stock and queues", "How can I buy a PS5?");
add("stores", localPath, "PS5 stock near me at Target and Costco", "Where can I find a PS5 near me?");
add("history", historyRoot, "PS5 restock history by store and model", "When did PS5 consoles last come back?");
add("prices", priceRoot, "US PS5 retail prices and price history", "How much should a PS5 cost?");
add("compare", compareRoot, "Compare PS5 models and retailers", "Compare PS5 consoles and stores");
add("guides", helpRoot, "PS5 buyer guides & alert help", "PS5 buying guides");
add("pricing", pricing, "PS5 alert pricing | Standard $5, Plus $8 monthly", "PS5 alert plans");
for (const topic of Object.keys(topics) as Topic[])
  add("guide", helpRoot + "/" + topic, topics[topic], topics[topic], { topic });
for (const route of routes) {
  const name = routeLabel[route].toLowerCase();
  const question = {
    shipping: "Which retailers can ship a PS5?",
    pickup: "Can I order a PS5 for pickup today?",
    queue: "Is there a PS5 checkout queue?",
    "in-store": "Can I buy a PS5 in person today?",
  }[route];
  add("method", methodPath(route), "PS5 " + name + " availability", question, { route });
}
for (const model of models) {
  const l = label(model),
    m = consoles[model];
  add("model", consolePath(model), l + " stock & restock alerts", "Where is the " + l + " in stock?", { model });
  add(
    "stores",
    scopedPath(localPath, model),
    l + " near me | Pickup and warehouse stock",
    "Where can I find the " + l + " near me?",
    { model },
  );
  add("history", historyPath(model), l + " restock history", "When was the " + l + " last available?", { model });
  add(
    "prices",
    priceRoot + "/" + m.slug,
    l + " retail price & observed offers",
    "What’s a fair price for the " + l + "?",
    { model },
  );
  // A model × one-store method belongs on the actual listing, not a duplicate national page.
  add("method", modelMethod(model, "shipping"), l + " shipping availability", "Who can ship the " + l + "?", {
    route: "shipping",
    model,
  });
  for (const seller of sellers) {
    const shop = shopNames[seller],
      base = listingPath(model, seller);
    const n = l + (seller === "costco" ? " bundle" : "");
    add("offer", base, n + " at " + shop + " | Stock and price", "Is the " + n + " in stock at " + shop + "?", {
      model,
      seller,
    });
    // The dated record of one console at one retailer.
    add(
      "history",
      historyPath(model, seller),
      n + " restock history at " + shop,
      "When did " + shop + " last have the " + n + "?",
      {
        model,
        seller,
      },
    );
    const options = item(seller, model).paths;
    if (options.length > 1)
      for (const route of options) {
        const method = routeLabel[route].toLowerCase();
        add(
          "method",
          base + "/" + route,
          shop + " " + n + " " + method,
          route === "queue"
            ? "Is the " + shop + " queue open for the " + n + "?"
            : route === "pickup"
              ? "Can I pick up the " + n + " at Target?"
              : "Can " + shop + " ship the " + n + "?",
          { model, seller, route },
        );
      }
  }
  for (const otherModel of models.slice(models.indexOf(model) + 1)) {
    add(
      "compare",
      compareModels(model, otherModel),
      m.name + " vs " + consoles[otherModel].name + " | Price and stock",
      m.name + " or " + consoles[otherModel].name + "?",
      { model, otherModel },
    );
  }
}
for (const seller of sellers) {
  const s = shopNames[seller];
  add(
    "seller",
    retailerPath(seller),
    s + " PS5 stock and restock alerts",
    "Which PS5 consoles are available at " + s + "?",
    { seller },
  );
  add(
    "history",
    historyPath(undefined, seller),
    s + " PS5 restock history",
    "When did " + s + " last show PS5 stock?",
    { seller },
  );
  const options = item(seller, "disc").paths;
  if (options.length > 1)
    for (const route of options) {
      const method = routeLabel[route].toLowerCase();
      add(
        "method",
        retailerPath(seller) + "/" + route,
        s + " PS5 " + method + " checks",
        "Which PS5 models does " + s + " show for " + method + "?",
        { seller, route },
      );
    }
  for (const otherSeller of sellers.slice(sellers.indexOf(seller) + 1)) {
    const b = shopNames[otherSeller];
    add(
      "compare",
      compareShops(seller, otherSeller),
      s + " vs " + b + " for PS5 consoles",
      "Should I check " + s + " or " + b + " for a PS5?",
      { seller, otherSeller },
    );
  }
}
// The local restock record of one state: which stores restocked and in which part of the day.
for (const geo of regions)
  add(
    "history",
    restockPath(geo),
    "PS5 restocks in " + geo.name + " | Stores and times",
    "When do stores in " + geo.name + " restock the PS5?",
    { geo },
  );
export function areaPage(geo: Location, model?: Model): PageSpec {
  const path = scopedPath(geo.path, model);
  const name = model ? label(model) : "PS5";
  if (geo.retailer) {
    const target = geo.retailer === "target",
      method = target ? "pickup" : "bundle stock";
    const title = shopNames[geo.retailer] + " " + name + " " + method + " in " + geo.name;
    return {
      path,
      kind: "geo",
      geo,
      model,
      seller: geo.retailer,
      route: target ? "pickup" : "in-store",
      title,
      heading: target
        ? "Which Target stores in " + geo.name + " offer " + name + " pickup?"
        : "Which Costco warehouses in " + geo.name + " have " + name + " bundles?",
    };
  }
  if (geo.store) {
    const p = geo.store;
    const mode = p.shop === "target" ? "pickup" : "bundle stock";
    const where =
      geo.name +
      (p.name.toLowerCase().includes(p.city.toLowerCase()) ? ", " + p.state : " in " + p.city + ", " + p.state);
    return {
      path,
      kind: "geo",
      geo,
      model,
      seller: p.shop,
      route: p.shop === "target" ? "pickup" : "in-store",
      title: name + " " + mode + " at " + where,
      heading:
        p.shop === "target"
          ? "Can I pick up " + (model ? "the " : "a ") + name + " at " + where + "?"
          : "Does " + where + " have " + (model ? "the " + name + " bundle" : "PS5 bundles") + "?",
    };
  }
  const msg = geo.level === "state" ? "Where can I find " : "Which stores near " + geo.name + " have ";
  return {
    path,
    kind: "geo",
    model,
    geo,
    title: name + " stock in " + geo.name + " | Local stores",
    heading: msg + (model ? "the " : "a ") + name + (geo.level === "state" ? " in " + geo.name : "") + "?",
  };
}
export const corePages = [...core.values()];
const bySlug = new Map<string, Model>(models.map((m) => [consoles[m].slug, m]));
export function pageFor(path: string): PageSpec | undefined {
  const page = core.get(path);
  if (page) return page;
  if (!path.startsWith(localPath + "/")) return;
  const last = path.lastIndexOf("/"),
    model = bySlug.get(path.slice(last + 1));
  const geo = geoIndex.get(model ? path.slice(0, last) : path);
  return geo ? areaPage(geo, model) : undefined;
}
export function* allPages() {
  yield* corePages;
  for (const g of geoIndex.values()) {
    yield areaPage(g);
    for (const m of models) yield areaPage(g, m);
  }
}
export function crumbs(page: PageSpec) {
  const list = [{ href: "/", name: "RestockWire" }];
  const segments = page.path.split("/").slice(1);
  let path = "";
  for (const s of segments) {
    path += "/" + s;
    const node = pageFor(path);
    if (!node) continue;
    if (node.geo?.parentDistrict && !node.model && !node.geo.retailer) {
      const branch = [];
      let parent = geoIndex.get(node.geo.parentDistrict);
      while (parent) {
        branch.unshift({ href: parent.path, name: parent.city });
        parent = parent.parentDistrict ? geoIndex.get(parent.parentDistrict) : undefined;
      }
      list.push(...branch);
    }
    const name =
      (
        {
          "/ps5": "PS5",
          [us]: "United States",
          [localPath]: "Stores",
          [catalogPath]: "Consoles",
          [retailPath]: "Retailers",
          [historyRoot]: "Restock history",
          [priceRoot]: "Prices",
          [routeRoot]: "Buying options",
          [compareRoot]: "Compare",
          [helpRoot]: "Help",
          [pricing]: "Pricing",
        } as Record<string, string>
      )[path] ??
      (node.model && s === consoles[node.model].slug
        ? consoles[node.model].name
        : node.geo?.retailer
          ? shopNames[node.geo.retailer]
          : (node.geo?.name ??
            (node.seller && node.seller === s
              ? shopNames[node.seller]
              : node.route
                ? routeLabel[node.route]
                : node.title)));
    list.push({ href: path, name });
  }
  return list;
}
