import {
  byKey,
  models,
  consoles,
  label,
  item,
  offers,
  routeLabel,
  sellers,
  shopNames,
  targetKey,
  money,
  type Model,
  type Offer,
} from "./catalog";
import { type Place, locationName, closest, placeByKey, places } from "./places";
import { type Reading, type State, positive } from "./signals";
import { type PageSpec } from "./pages";
import { type Cell, type Snapshot } from "./snapshot";
import { guides, pathChecks, sellerGuide, modelsCompared, type Pair } from "./buyer";
import { areaOf, hitsOf, restockLines, sinceOf } from "./restocks";

export type Report = ReturnType<typeof report>;
const times = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
export function time(at: number) {
  return times.format(at) + " ET";
}
const localTimeFormats = new Map<string, Intl.DateTimeFormat>();
const zoneNames = new Map<string, string>();
export function zoneName(place: Place) {
  if (!zoneNames.has(place.zone)) {
    const zone = new Intl.DateTimeFormat("en-US", { timeZone: place.zone, timeZoneName: "longGeneric" })
      .formatToParts(0)
      .find((part) => part.type === "timeZoneName");
    zoneNames.set(place.zone, zone?.value ?? place.zone);
  }
  return zoneNames.get(place.zone);
}
export function storeTime(place: Place, at: number) {
  let formatter = localTimeFormats.get(place.zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: place.zone,
      timeZoneName: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    localTimeFormats.set(place.zone, formatter);
  }
  return formatter.format(at);
}
export function shownPrice(o: Offer, cents: number | null) {
  if (!cents) return "—";
  return o.shop === "playstation-direct" && cents % 100 === 0 ? "≈ $" + cents / 100 : money(cents);
}
const states: Record<State, string> = {
  available: "In stock",
  low: "Low stock",
  unknown: "Tracking",
  unavailable: "Not offered",
  "sold-out": "Out of stock",
  marketplace: "Third-party offer",
  open: "Queue open",
  closed: "No queue",
};
export function status(r?: Reading, at = Date.now()) {
  if (!r) return "Tracking";
  if (r.route === "pickup" && positive(r.state) && at - r.observed > 300000) return "Pickup seen earlier";
  if (r.state === "unavailable") return r.route === "pickup" ? "Pickup unavailable" : "Not orderable";
  if (r.state === "available")
    return r.route === "pickup"
      ? "Pickup available"
      : r.route === "in-store"
        ? "Reported in stock"
        : "Shipping available";
  return states[r.state];
}
export function openNow(d: Reading | undefined, at: number) {
  return !!d && positive(d.state) && (d.route !== "pickup" || at - d.observed <= 300000);
}
export function currentAt(s: Snapshot, p: Place, m: Model): Cell {
  const offer = item(p.shop, m),
    route = p.shop === "target" ? "pickup" : "in-store";
  return { offer, route, place: p, data: s.current.get(targetKey(offer, route, p.id)) };
}
export function siteFacts(s: Snapshot, site: Place, ms: readonly Model[]) {
  const slots = ms.map((m) => currentAt(s, site, m));
  return { site, slots, open: slots.filter((x) => openNow(x.data, s.at)), checked: slots.filter((x) => x.data) };
}
export type SiteFacts = ReturnType<typeof siteFacts>;
export function report(p: PageSpec, s: Snapshot) {
  const ms = p.model ? (p.otherModel ? [p.model, p.otherModel] : [p.model]) : [...models];
  const shops = p.seller ? (p.otherSeller ? [p.seller, p.otherSeller] : [p.seller]) : [...sellers];
  const goods = offers.filter(
    (o) => ms.includes(o.model) && shops.includes(o.shop) && (!p.route || o.paths.includes(p.route)),
  );
  const ids = new Set(goods.map((o) => o.key));
  const online: Cell[] = goods.flatMap((offer) =>
    offer.paths
      .filter((route) => (!p.route || p.route === route) && (route === "shipping" || route === "queue"))
      .map((route) => ({
        offer,
        route,
        data: s.current.get(targetKey(offer, route)),
      })),
  );
  const inScope = p.geo?.sites ?? places;
  const includeLocal =
    p.kind === "geo" ||
    p.kind === "stores" ||
    ((!p.route || p.route === "pickup" || p.route === "in-store") &&
      goods.some((o) => o.shop === "costco" || o.shop === "target"));
  const sites = includeLocal
    ? inScope
        .filter((t) => shops.includes(t.shop) && goods.some((o) => o.shop === t.shop))
        .map((site) => siteFacts(s, site, ms))
    : [];
  const siteKeys = new Set(sites.map((t) => t.site.key));
  const local = sites.flatMap((a) => a.slots),
    onShelf = sites.filter((a) => a.open.length),
    read = sites.filter((a) => a.checked.length);
  const nearby =
    p.geo && p.geo.level !== "state"
      ? closest(...p.geo.center, 25, p.geo.store?.key)
          .filter((x) => !siteKeys.has(x.place.key) && (!p.geo?.retailer || x.place.shop === p.geo.retailer))
          .map(({ place, distance }) => ({ ...siteFacts(s, place, ms), distance }))
          .sort((a, b) => Number(!!b.open.length) - Number(!!a.open.length) || a.distance - b.distance)
          .slice(0, 8)
      : [];
  const shipment = online.filter((cell) => cell.route === "shipping"),
    queue = online.filter((cell) => cell.route === "queue");
  const available = shipment.filter((c) => openNow(c.data, s.at)),
    inLine = queue.filter((c) => openNow(c.data, s.at));
  const good = shipment.filter((d) => d.data);
  const out = good.filter((d) => d.data?.state === "sold-out");
  const other = good.filter((d) => d.data?.state === "marketplace");
  const localOnly = !!p.geo || p.kind === "stores";
  const selectedSites = localOnly ? local : [...online, ...local];
  const known = selectedSites.flatMap(({ data }) => (data ? [data] : []));
  const latest = known.reduce((n, x) => Math.max(x.observed, n), 0);
  const archive = s.past.filter((r) => {
    if (!ids.has(r.key) || (p.route && p.route !== r.route)) return false;
    return !r.store ? !localOnly : p.geo?.store?.id === r.store && byKey.get(r.key)?.shop === p.geo?.store?.shop;
  });
  const localPast = s.localFinds.filter((r) => {
    const o = byKey.get(r.key);
    return !!o && ids.has(r.key) && siteKeys.has(o.shop + "-" + r.store) && (!p.route || p.route === r.route);
  });
  const history = (!p.geo?.store ? [...archive, ...localPast] : archive).sort((a, b) => b.observed - a.observed);
  // Local restocks of the place: its stores, the consoles and the retailer of the page.
  const area = p.geo
    ? areaOf(
        p.geo,
        sites.map((x) => x.site),
        p.model,
      )
    : undefined;
  const restocks = p.geo ? hitsOf(s.restocks, (o, site) => ids.has(o.key) && siteKeys.has(site.key)) : [];
  const lines = area ? restockLines(restocks, sinceOf(s.restocks), area) : undefined;
  const firstParty = history.filter(
    (r) =>
      r.route === "shipping" &&
      r.state !== "marketplace" &&
      r.price &&
      !(r.key.startsWith("playstation-direct:") && r.price % 100 === 0),
  );
  const prices = firstParty.map((r) => r.price!);
  const latestHit = history.find((r) => positive(r.state));
  const lowest = prices.length ? Math.min(...prices) : 0;
  const mean = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : 0;
  return {
    p,
    ms,
    shops,
    goods,
    s,
    online,
    sites,
    local,
    onShelf,
    read,
    nearby,
    shipment,
    queue,
    available,
    inLine,
    good,
    out,
    other,
    known,
    latest,
    history,
    latestHit,
    lowest,
    mean,
    prices,
    firstParty,
    area,
    restocks,
    lines,
  };
}
export const retailList = (price: Model) => money(consoles[price].msrp);
export const plural = (n: number, one: string, many = one + "s") => n + " " + (n === 1 ? one : many);
const list = (a: string[]) => new Intl.ListFormat("en-US", { style: "long", type: "conjunction" }).format(a);
export function sellingPlace(r: Reading) {
  const o = byKey.get(r.key)!;
  const site = r.store ? placeByKey.get(o.shop + "-" + r.store) : undefined;
  return site ? locationName(site) : shopNames[o.shop];
}
function localAnswer(r: Report) {
  const { p, onShelf, read, sites, nearby, s } = r,
    g = p.geo!,
    store = g.store;
  const product = p.model ? label(p.model) : "PS5 consoles";
  if (store) {
    const result = sites[0],
      method = store.shop === "target" ? "pickup" : "walk-in purchase";
    const found = result.open.map((x) => consoles[x.offer.model].name);
    const last = result.checked.map((x) => consoles[x.offer.model].name);
    const prefix = locationName(store);
    const single = result.checked[0]?.data;
    const reading = p.model && single?.observed ? storeTime(store, single.observed) : "";
    const first = found.length
      ? prefix +
        " reported " +
        list(found) +
        (store.shop === "costco" ? " bundle" + (found.length > 1 ? "s" : "") : "") +
        " available for " +
        method +
        (reading ? " on " + reading : " in the latest checks") +
        "."
      : p.model && single && reading
        ? "The " +
          product +
          " " +
          (store.shop === "costco" ? "bundle " : "") +
          "check at " +
          prefix +
          " on " +
          reading +
          " showed “" +
          status(single, s.at) +
          ".”"
        : last.length
          ? prefix +
            " has no confirmed availability for " +
            method +
            ". RestockWire has local records for " +
            list(last) +
            "."
          : "RestockWire tracks " + method + " for " + product + " at " + prefix + ".";
    const extra = p.model
      ? (store.shop === "target" ? "Select this store on Target and match TCIN " : "Call with Costco item ") +
        item(store.shop, p.model).sku +
        (store.shop === "target" ? " before checking out." : " before traveling.")
      : store.shop === "target"
        ? "Select this location before checking each edition’s pickup option."
        : "Ask the warehouse to check the bundle number before you leave.";
    return (
      first +
      " " +
      extra +
      (nearby[0]?.open.length
        ? " " + locationName(nearby[0].site) + " reported stock " + nearby[0].distance.toFixed(1) + " miles away."
        : "")
    );
  }
  const target = sites.filter((t) => t.site.shop === "target").length;
  const where = g.subdivisions
    ? "across " +
      plural(g.children.length, g.subdivisions === "boroughs" ? "borough" : "neighborhood") +
      " in " +
      g.name
    : g.level === "city"
      ? "in " + g.name
      : "across " + g.name;
  const scope = list(
    [
      target ? plural(target, "Target store") : "",
      sites.length - target ? plural(sites.length - target, "Costco warehouse") : "",
    ].filter(Boolean),
  );
  const avail = onShelf.length
    ? list(onShelf.slice(0, 2).map((t) => locationName(t.site))) +
      (onShelf.length > 2 ? " and " + (onShelf.length - 2) + " more" : "") +
      " reported local availability."
    : read.length
      ? "No local availability was confirmed in the latest public checks at " + plural(read.length, "location") + "."
      : r.restocks.length
        ? "No store shows availability at the moment. Use the store details below to check before traveling."
        : "No local availability is on record. Use the store details below to check before traveling.";
  return (
    "RestockWire lists " +
    scope +
    " for " +
    product +
    " " +
    where +
    ". " +
    avail +
    (g.level === "city" && nearby.length ? " Another nearby option is " + locationName(nearby[0].site) + "." : "")
  );
}
function onlineAnswer(r: Report) {
  const { p, shipment, good, available, out, other } = r;
  const product = p.model ? label(p.model) : "PS5";
  const where = p.seller ? " at " + shopNames[p.seller] : "";
  const intro = available.length
    ? "RestockWire found " +
      product +
      " shipping offers from " +
      list([...new Set(available.map((x) => shopNames[x.offer.shop]))]) +
      "."
    : out.length === shipment.length && shipment.length
      ? (shipment.length === 1 ? "The tracked listing" : "All " + plural(shipment.length, "tracked listing")) +
        " for " +
        product +
        where +
        " showed out of stock."
      : "RestockWire has no confirmed " + product + " shipping offer" + where + " right now.";
  const evidence = other.length
    ? plural(other.length, "featured offer") +
      " came from " +
      (other.length === 1 ? "a third-party seller." : "third-party sellers.")
    : !good.length
      ? "Check the product links below before assuming the console is sold out."
      : "";
  return [intro, evidence].filter(Boolean).join(" ");
}
export function answer(r: Report): string {
  const { p, sites, onShelf, inLine, queue, latestHit, good, available, other } = r;
  const m = p.model,
    s = p.seller;
  const name = m ? label(m) : "PS5";
  if (p.kind === "guide" && p.topic) return guides[p.topic].answer;
  if (p.kind === "geo") return localAnswer(r);
  if (p.kind === "pricing")
    return "Standard is $5 a month for PS5 online alerts. Plus is $8 a month and adds up to three eligible stores within 10 or 25 miles of a US ZIP. Both cover all three console models and renew monthly until you cancel.";
  if (p.kind === "compare") {
    if (m && p.otherModel) return modelsCompared[(m + "-" + p.otherModel) as keyof typeof modelsCompared];
    if (s && p.otherSeller) {
      const b = p.otherSeller;
      const hit = available[0];
      const live = hit
        ? shopNames[hit.offer.shop] + " has a confirmed shipping offer for " + label(hit.offer.model) + "."
        : onShelf.length
          ? "A local report is available at " + locationName(onShelf[0].site) + "."
          : "No shipping offer was confirmed across this pair in the latest sample.";
      const focus = (key: typeof s) => sellerGuide[key].focus.replace(/^(A |The |Shipping )/, (v) => v.toLowerCase());
      return "Check " + shopNames[s] + " for " + focus(s) + " and " + shopNames[b] + " for " + focus(b) + ". " + live;
    }
    return "Start with the games you own. Disc accepts physical games, Digital has the lowest entry price and Pro has 2 TB of storage. Compare two retailers separately to check how each seller handles shipping, pickup and availability.";
  }
  if (p.kind === "catalog")
    return "Choose the $649.99 Slim Disc for physical games, the $599.99 Slim Digital for downloads or the $899.99 Pro for enhanced graphics in supported games. RestockWire tracks these three US editions separately.";
  if (p.kind === "guides")
    return "Start with the console and your preferred way to buy. These guides explain the seller, price and store checks behind RestockWire PS5 alerts, plus what to do after a notification.";
  if (p.kind === "history" && p.geo) {
    const l = r.lines;
    if (!l)
      return (
        "A restock is listed here when a store in " +
        p.geo.name +
        " is seen to go from unavailable to available: PS5 pickup at Target or a PS5 bundle at Costco. Check a store’s current status on its own page."
      );
    if (l.none)
      return (
        l.count +
        " No restock on record does not mean every store stayed sold out. Check a store’s current status on its own page."
      );
    return [l.count, l.timing, l.latest, "Check current availability separately."].filter(Boolean).join(" ");
  }
  if (p.kind === "history") {
    const here = s ? " at " + shopNames[s] : " in the US";
    return latestHit
      ? "The latest RestockWire " +
          routeLabel[latestHit.route].toLowerCase() +
          " record showing availability was for " +
          label(byKey.get(latestHit.key)!.model) +
          " at " +
          sellingPlace(latestHit) +
          " on " +
          time(latestHit.observed) +
          ". Check current availability separately."
      : "RestockWire has no confirmed " +
          name +
          " availability event" +
          here +
          " in the public history shown here. A gap in the record does not mean every store stayed sold out. " +
          (s ? sellerGuide[s].caveat : "Compare the most recent readings with the live listings.");
  }
  if (p.kind === "prices") {
    return m
      ? name +
          " has a US suggested retail price of " +
          retailList(m) +
          ". " +
          (r.lowest
            ? "The lowest exact new-console listing in this RestockWire sample is " + money(r.lowest) + ". "
            : "We do not have an exact first-party price sample for this edition yet. ") +
          "A listed price can remain visible after a store sells out."
      : "Sony’s US suggested prices are $599.99 for Digital, $649.99 for Disc and $899.99 for Pro. RestockWire separates standalone offers, third-party listings and Costco bundle prices so you can compare like for like.";
  }
  if (p.kind === "route-index")
    return "Shipping gives you the widest choice of stores. For a local purchase, check Target pickup or a Costco warehouse. A Best Buy queue gives you a chance to enter checkout when it opens. It never reserves the console.";
  if (p.kind === "stores") {
    const scope = m
      ? "For the " +
        name +
        ", search by ZIP and match Target TCIN " +
        item("target", m).sku +
        " for pickup or Costco item " +
        item("costco", m).sku +
        " for a walk-in bundle. "
      : "Search by city, store number or ZIP across " +
        plural(sites.length, "US location") +
        ". Target results refer to order pickup and Costco results refer to walk-in bundle stock. ";
    return (
      scope +
      (onShelf.length
        ? "RestockWire found " +
          plural(onShelf.length, "US location") +
          " reporting availability in recent public checks."
        : "No local stock is confirmed in the current public results. Check your exact store before leaving.")
    );
  }
  if (p.route === "queue")
    return (
      (inLine.length
        ? "RestockWire sees a Best Buy queue for " + list(inLine.map((c) => label(c.offer.model))) + "."
        : queue.length && queue.every((c) => c.data?.state === "closed")
          ? "Best Buy shows no open queue for " + name + " in the latest RestockWire check."
          : "No open Best Buy queue for " + name + " is on record right now.") +
      " " +
      pathChecks.queue.tip
    );
  if (p.route === "pickup" || p.route === "in-store" || s === "costco") {
    const method = p.route || "in-store";
    const summary = onShelf.length
      ? plural(onShelf.length, "location") +
        " reported " +
        name +
        " availability for " +
        (method === "in-store" ? "walk-in purchase" : "pickup") +
        "."
      : "RestockWire has no confirmed " + routeLabel[method].toLowerCase() + " stock for " + name + ".";
    return (
      summary +
      " " +
      (m && s ? (s === "target" ? "Match Target TCIN " : "Ask for Costco bundle ") + item(s, m).sku + ". " : "") +
      pathChecks[method].next
    );
  }
  if (p.kind === "live")
    return (
      onlineAnswer(r) +
      " " +
      (onShelf.length
        ? "" + plural(onShelf.length, "store") + " reported local stock."
        : "Check a named store separately for local stock.")
    );
  if (p.kind === "country")
    return (
      "For a new PS5 in the US, compare Sony, GameStop, Target, Amazon, Walmart and Best Buy for shipping. Check Target for pickup or Costco for a warehouse bundle. " +
      (available.length
        ? "Start with " + shopNames[available[0].offer.shop] + " for a current shipping offer."
        : "Set a price ceiling if you can wait for retail.")
    );
  if (p.kind === "retailers")
    return "RestockWire follows seven US retail catalogs. A catalog link by itself does not guarantee current stock or alert coverage.";
  if (p.kind === "offer" && m && s) {
    const sku = item(s, m).sku;
    const amount = good.find((c) => c.data?.price)?.data?.price;
    const ref = sellerGuide[s].alias + " " + sku + ". ";
    return (
      onlineAnswer(r) +
      " " +
      ref +
      (amount && !other.length ? "The latest listed price is " + shownPrice(item(s, m), amount) + ". " : "") +
      sellerGuide[s].caveat
    );
  }
  if (p.kind === "seller" && s) return onlineAnswer(r) + " " + sellerGuide[s].lead;
  if (p.kind === "model" && m)
    return onlineAnswer(r) + " The US suggested price is " + retailList(m) + ". " + consoles[m].drive + ".";
  return onlineAnswer(r) + " " + (p.seller ? sellerGuide[p.seller].caveat : pathChecks.shipping.tip);
}

export function questions(r: Report): Pair[] {
  const { p, ms, nearby, sites } = r;
  const g = p.geo,
    m = p.model,
    s = p.seller;
  const product = m ? label(m) : "PS5";
  if (p.topic) return guides[p.topic].faq;
  if (p.kind === "stores")
    return [
      [
        "How close is a nearby store?",
        "A ZIP search shows stores within 25 miles of the ZIP center. For Plus alerts choose 10 or 25 miles, then select up to three individual locations. Driving distance can be longer.",
      ],
      [
        "Can I reserve " + (m ? "the " + product : "a PS5") + " before I leave?",
        "At Target, place a pickup order and wait until it is ready. A Costco warehouse report is for a walk-in purchase. Call the warehouse to check the item and price.",
      ],
      [
        m ? "How do I recognize this edition?" : "What should I ask the store for?",
        m
          ? consoles[m].check
          : "Specify the storage and drive. A 1 TB Disc console, 825 GB Digital console and 2 TB Pro each have different item numbers.",
      ],
      [
        "Why can I see a location but not select it for alerts?",
        "The directory shows a store’s address and services. Only locations with a current check for your selected model can be added to Plus.",
      ],
    ];
  if (p.kind === "history" && g) {
    const l = r.lines,
      where = "in " + g.name;
    const firstSeen = " The part of the day is each store’s local time, when its status was first seen to change.";
    const recent = (l?.shape.stores ?? [])
      .slice()
      .sort((a, b) => b.last - a.last)
      .slice(1, 3)
      .map((t) => locationName(t.place));
    return [
      [
        "What time of day do PS5 restocks show up " + where + "?",
        (l?.timing ?? "Too few restocks are on record " + where + " to name a part of the day.") + firstSeen,
      ],
      [
        "Which stores " + where + " restocked most recently?",
        l?.latest
          ? l.latest + (recent.length ? " Before that: " + list(recent) + "." : "")
          : "No store " + where + " has a restock on record yet.",
      ],
      [
        "How long does a PS5 restock last " + where + "?",
        "The record gives when each restock was first seen, not how long stock stayed on the shelf. A store can sell out between readings, so treat any restock as short-lived.",
      ],
      [
        "Does this show every unit a store received?",
        "No. It records each time a store’s public status was seen to change. A store can sell out between readings, and a status can change without a sale.",
      ],
      [
        "Can I predict the next restock from these times?",
        "No. The times show when restocks were first seen, not a schedule a retailer follows. An alert for your own stores tells you when one of them changes.",
      ],
    ];
  }
  if (g?.store) {
    const a = g.store,
      t = a.shop === "target",
      near = nearby[0];
    const codes = ms.map((x) => consoles[x].name + " " + item(a.shop, x).sku).join(", ");
    return [
      [
        t ? "Does this Target offer Drive Up?" : "Which numbers should I give the warehouse?",
        t
          ? a.drive
            ? "The store directory lists Drive Up at " +
              a.name +
              ". Confirm your order is eligible in the app and wait for the ready message."
            : "The directory does not confirm Drive Up here. Check the options for your order with Target before leaving."
          : "Use warehouse #" + a.id + " in " + a.city + " and the matching item number. " + codes + ".",
      ],
      [
        t ? "What should I do if pickup is unavailable?" : "Can I use the online bundle price at this store?",
        t
          ? "Check Shipping separately. An unavailable pickup option at " +
            a.name +
            " cannot tell you whether staff have units on a shelf."
          : "Ask Costco #" +
            a.id +
            " for the current warehouse price. Our local stock record has no dollar amount, and the online catalog may show another price.",
      ],
      near
        ? [
            "Which nearby store is worth checking?",
            locationName(near.site) +
              " is about " +
              near.distance.toFixed(1) +
              " miles away in a straight line. " +
              (near.open.length
                ? "It recently reported stock. Call or confirm pickup before leaving."
                : "Check that store’s result independently. Its stock can differ."),
          ]
        : [
            "What if I cannot find this model locally?",
            "Compare the shipping listings for " +
              product +
              " or search another ZIP. We do not extend a local watch beyond 25 miles.",
          ],
    ];
  }
  if (g) {
    const cs = sites.filter((x) => x.site.shop === "costco"),
      ts = sites.length - cs.length;
    const town = g.level === "city";
    const counts = list(
      [ts ? plural(ts, "Target store") : "", cs.length ? plural(cs.length, "Costco warehouse") : ""].filter(Boolean),
    );
    return [
      ...(g.subdivisions
        ? [
            [
              "Where should I start in " + g.city + "?",
              (g.subdivisions === "boroughs" ? "Pick a borough" : "Pick a neighborhood") +
                " or search by ZIP to compare stores across boundaries. " +
                list(g.children.map((child) => child.city + " (" + child.sites.length + ")")) +
                " show how many locations are listed in each area. Check each store for current availability.",
            ] as [string, string],
          ]
        : []),
      [
        "Does every " + g.name + " store report " + product + " inventory?",
        "Coverage can change. This list includes " +
          counts +
          ". A location is selectable for Plus only when a checked model matches your selection.",
      ],
      [
        town ? "How far can I search from " + g.city + "?" : "How do I narrow the " + g.region + " list?",
        town
          ? "Choose 10 or 25 miles from a US ZIP. The nearby list on this page uses the center of the listed stores in " +
            g.city +
            ". Driving distances can be longer."
          : "Choose a city, then a store. For a tighter search, enter the ZIP nearest your destination and compare exact store numbers.",
      ],
      [
        m ? "How do I verify the right edition?" : "Which version should I ask for?",
        m
          ? consoles[m].check
          : "Ask for the 1 TB Slim Disc, the 825 GB Slim Digital or the 2 TB Pro. The console and warehouse bundle use separate product numbers.",
      ],
    ];
  }
  if (p.kind === "pricing")
    return [
      [
        "Is the PS5 plan a one-time purchase?",
        "No. Both plans renew monthly until you cancel. An order from a retailer does not cancel RestockWire.",
      ],
      [
        "Can I change plans?",
        "Upgrade immediately with a prorated charge. A downgrade takes effect at your next renewal. Cancel anytime in My PS5 alerts to end at the close of the paid period.",
      ],
      [
        "Can I use a Pokémon plan here?",
        "PS5 alerts have a separate subscription. You can use the same login, with independent selections and billing.",
      ],
      [
        "What if there are no eligible stores near me?",
        "Use Standard for shipping. Plus requires at least one matching local check before checkout.",
      ],
    ];
  if (p.kind === "history")
    return [
      [
        "Does this show every unit sold?",
        "No. The history records public observations. A store can sell out between checks, and a listing can change without a sale.",
      ],
      [
        "Can I predict the next drop from these times?",
        "A first observation or a repeated price is too little evidence for a schedule. All times are Eastern so changes from different stores are comparable.",
      ],
      [
        "What happens when a listing disappears?",
        "The last dated observation stays in history, and the page keeps showing the last confirmed state.",
      ],
    ];
  if (p.kind === "prices")
    return [
      [
        "Is shipping included in the price?",
        "Item prices are in US dollars before delivery, taxes, discounts applied at checkout and optional extras.",
      ],
      [
        "Can I set a lower target?",
        "Move the PS5 price slider below retail or edit individual editions. You can set a different cap for each selected console.",
      ],
      [
        "Do marketplace offers set the retail low?",
        "No. Third-party offers, bundles and approximate whole-dollar quotes are excluded from the exact first-party price summary.",
      ],
    ];
  if (p.kind === "compare" && m && p.otherModel)
    return [
      [
        "Can I track both models at once?",
        "Yes. Both plans allow all three US editions. Choose the models you want in the first step and set the prices separately.",
      ],
      [
        "What else belongs in the cost comparison?",
        m === "disc"
          ? "Include an optional disc drive with " +
            consoles[p.otherModel].name +
            " if you want to use physical games. The Disc model includes one."
          : "Both models are sold without a disc drive. Include the cost of a compatible drive if you plan to play physical games.",
      ],
    ];
  if (p.kind === "compare" && s && p.otherSeller)
    return [
      [
        "Will the two stores show the same inventory?",
        "No. RestockWire matches offers to separate item numbers at " +
          shopNames[s] +
          " and " +
          shopNames[p.otherSeller] +
          ". A positive result at one says nothing about the other.",
      ],
      [
        "Which price should I use?",
        s === "costco" || p.otherSeller === "costco"
          ? "Compare the contents and ask for the warehouse price. An online bundle quote can include extras."
          : "Check both item prices for the same condition and storage, then compare the delivered totals to your ZIP.",
      ],
    ];
  if (p.route)
    return [
      [
        "What should I do after " +
          (p.route === "in-store" || p.route === "queue" ? "an " : "a ") +
          routeLabel[p.route].toLowerCase() +
          " alert?",
        pathChecks[p.route].next,
      ],
      [
        "Can I turn off this alert type?",
        "Yes. Open My PS5 alerts, select Options, change the purchase methods and save. Keep at least one supported method.",
      ],
      [
        "What does Tracking mean?",
        "The listing is on the watch list for this purchase option. A different route can still be available.",
      ],
    ];
  if (s)
    return [
      [
        "How do I match " + (m ? "this console" : "a console") + " at " + shopNames[s] + "?",
        m
          ? "Look for " + sellerGuide[s].alias + " " + item(s, m).sku + ". " + consoles[m].check
          : "Compare the edition, drive and storage against the retailer’s item number in the table. Accessories and used consoles have separate offers.",
      ],
      [
        "Does the displayed price guarantee checkout?",
        s === "costco"
          ? "Warehouse inventory does not give us a store price. Ask for a price and a physical stock check at your location."
          : "No. The item price may stay on the page after a sellout. Check current availability, seller and final price in the cart.",
      ],
      [
        "Can I receive an alert only for " + shopNames[s] + "?",
        "Yes, when we can confirm coverage for the selected edition and purchase option. Keep that retailer checked in Options and deselect the others.",
      ],
    ];
  if (m)
    return [
      ["What should I check on the box?", consoles[m].check],
      [
        "Which item number does Sony use?",
        product + " is listed under Sony code " + consoles[m].sku + ". Each retailer has its own listing ID.",
      ],
      [
        "Can I also watch other models?",
        "Yes. Keep this edition selected and choose additional models in the same plan. Adjust each price cap if needed.",
      ],
    ];
  return [
    [
      "Are the public PS5 pages free?",
      "Yes. You can compare offers, prices and local observations without an account. A subscription adds alerts for the models you select.",
    ],
    [
      "What does Tracking mean?",
      "The listing is on the watch list. This status makes no claim about whether the retailer has units.",
    ],
    [
      "Can I get an alert for a store near me?",
      "Plus supports up to three verified stores within 10 or 25 miles of your ZIP. Store eligibility varies by console and purchase method.",
    ],
  ];
}
