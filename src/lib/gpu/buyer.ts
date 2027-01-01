import {
  type Model,
  type Route,
  type Seller,
  brandNames,
  cards,
  fastChecks,
  gpuAccount,
  models,
  money,
  msrpSource,
  prices,
  sellers,
} from "./catalog";
import { listed, offers } from "./listings";
import { capLabel, lowestPrice, presets } from "./limits";
import { defaultCap } from "./rules";
import {
  brandPath,
  brandRoot,
  catalogPath,
  helpRoot,
  historyRoot,
  methodPath,
  priceRoot,
  pricing,
  retailPath,
  retailerPath,
} from "./paths";
import { type Topic, join, theShop, trio } from "./pages";

export type Pair = [string, string];
const list = (a: string[]) => join(a);
const either = (a: string[]) => join(a, "or");
const words = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
/** A small count as a word, from the catalog: six retailers, three cards. */
export const word = (n: number) => words[n] ?? String(n);
/** The three cards with their own noun: RTX 5090, RTX 5080 and RTX 5070. */
const cardNames = models.map((m) => cards[m].name);
export const allShops = list(sellers.map(theShop));
/** Retailers this board does not read. Stated as a fact, without reasons. */
export const notChecked = ["B&H Photo", "Micro Center", "MSI’s store", "Adorama", "antonline", "GameStop"];
export const msrpList = list(models.map((m) => money(cards[m].msrp) + " for the " + cards[m].name));
export const limitList = list(
  models.map((m) => capLabel(defaultCap(m)) + " for the " + cards[m].name + " (+" + cards[m].capPercent + "%)"),
);
const foundersOffers = offers.filter((o) => o.founders);
export const foundersShops = sellers.filter((s) => foundersOffers.some((o) => o.shop === s));
export const queueShops = sellers.filter((s) => offers.some((o) => o.shop === s && o.paths.includes("queue")));
/** The catalog's line for the RTX 5090 opens with a superlative. The copy rules keep that word off these pages. */
export const purposeOf = (m: Model) => cards[m].purpose;
const amazonHelp = "https://www.amazon.com/gp/help/customer/display.html?nodeId=GEF528GN65XSJ7V8";
const walmartHelp =
  "https://www.walmart.com/help/article/marketplace-sellers-on-walmart/33258c6228d94acbbcbdaf6b7b0b616b";
const bestBuyHelp =
  "https://www.bestbuy.com/site/help-topics/product-availability/pcmcat204400050030.c?id=pcmcat204400050030";
const ownBrand = (shop: Seller) => brandNames[listed(shop)[0].brand];
/** Stores that list a single maker: the two maker stores. */
export const oneBrandShops = sellers.filter((s) => new Set(listed(s).map((o) => o.brand)).size === 1);
export const sellerGuide: Record<
  Seller,
  { lead: string; steps: string[]; caveat: string; source: Pair; focus: string; alias: string }
> = {
  "best-buy": {
    lead: "Match the SKU and the seller before you join a Best Buy queue. A place in line is separate from a completed order.",
    focus: "Best Buy’s own offer and its queue",
    alias: "Best Buy SKU",
    steps: [
      "Sign in and confirm your delivery ZIP. Open the listing by its SKU and check that it is new and sold by Best Buy.",
      "If the page offers a queue, join it in that tab and complete any verification.",
      "When checkout opens, review the exact model, the price and shipping. An order number is the proof, not the queue screen.",
    ],
    caveat: "A Coming Soon or In Store Only listing is recorded as not sold online. It never triggers an alert.",
    source: ["Best Buy product availability", bestBuyHelp],
  },
  newegg: {
    lead: "Read Sold by before the price. Newegg shows marketplace sellers on the same page layout as its own stock.",
    focus: "Listings sold by Newegg itself",
    alias: "Newegg item number",
    steps: [
      "Match the item number and the full model name. Many lines differ only by OC, color or cooler.",
      "Check Sold by. A named seller other than Newegg is a marketplace shop.",
      "Skip combos unless you want the extra parts. Review the cart total before paying.",
    ],
    caveat:
      "A marketplace seller on a Newegg page is recorded separately and never triggers an alert. A delisted item shows as not sold online.",
    source: ["Marketplace sellers explained", helpRoot + "/marketplace-sellers"],
  },
  amazon: {
    lead: "Look beside the buy button for the seller and the condition. A fast delivery date can belong to another merchant.",
    focus: "The featured new offer sold by Amazon",
    alias: "Amazon ASIN",
    steps: [
      "Match the ASIN to the listing below and keep the condition on New.",
      "Read Sold by. A separate business can ship through Amazon and still set its own price.",
      "Check the delivery date. A dated offer takes the order now and ships later.",
    ],
    caveat:
      "Only the featured offer is read. Other sellers or a separate Amazon offer can sit behind it without being seen.",
    source: ["Amazon on third-party sellers", amazonHelp],
  },
  walmart: {
    lead: "Read the Sold by line before using the Walmart price. A marketplace card can ship from Walmart and still be priced by another business.",
    focus: "Shipping sold by Walmart",
    alias: "Walmart item number",
    steps: [
      "Match the exact model name and choose Shipping for your address.",
      "Check the seller name and the condition. A Walmart fulfillment label alone does not identify the seller.",
      "Compare the subtotal with NVIDIA’s price for the card. Remove protection plans you did not intend to buy.",
    ],
    caveat:
      "A marketplace offer is recorded separately. Its presence does not tell us whether Walmart has its own offer.",
    source: ["Walmart Marketplace sellers", walmartHelp],
  },
  "asus-store": {
    lead:
      "At the ASUS Store RestockWire tracks " +
      ownBrand("asus-store") +
      " cards only, sold by the maker. Match the model name on the page before checkout.",
    focus: "ASUS cards sold by ASUS",
    alias: "ASUS Store SKU",
    steps: [
      "Open the listing and match the full model name. OC, color and cooler variants have separate pages.",
      "Check that the card can be added to the cart for a US address.",
      "Review the total in the cart before paying.",
    ],
    caveat: "Cards from other makers are checked at the other retailers, never here.",
    source: ["Tracked retailers", helpRoot + "/tracked-retailers"],
  },
  "zotac-store": {
    lead:
      "At the Zotac Store RestockWire tracks " +
      ownBrand("zotac-store") +
      " cards only, sold by the maker. Match the model name on the page before checkout.",
    focus: "Zotac cards sold by Zotac",
    alias: "Zotac Store ID",
    steps: [
      "Open the listing and match the full model name. OC, color and cooler variants have separate pages.",
      "Check that the card can be added to the cart for a US address.",
      "Review the total in the cart before paying.",
    ],
    caveat: "Cards from other makers are checked at the other retailers, never here.",
    source: ["Tracked retailers", helpRoot + "/tracked-retailers"],
  },
};
export function modelsCompared(a: Model, b: Model) {
  const x = cards[a],
    y = cards[b];
  const watts = (m: Model) => {
    const [draw, supply] = cards[m].power.split(", ");
    return cards[m].name + " " + draw + (supply ? " (" + supply + ")" : "");
  };
  return (
    "NVIDIA’s price is " +
    money(x.msrp) +
    " for the " +
    x.name +
    " with " +
    x.memory +
    " and " +
    money(y.msrp) +
    " for the " +
    y.name +
    " with " +
    y.memory +
    ", a gap of " +
    money(Math.abs(x.msrp - y.msrp)) +
    ". Power: " +
    watts(a) +
    ", " +
    watts(b) +
    "."
  );
}
export const pathChecks: Record<Route, { decision: string; test: string; next: string; tip: string }> = {
  shipping: {
    decision:
      "Use shipping if you can wait for a delivery and want to compare all " + word(sellers.length) + " retailers.",
    test: "RestockWire reads the new offer, its seller and whether it can be ordered. A marketplace seller on the same page is recorded separately.",
    next: "Open the listing, check the seller and the exact model, and review the total before placing the order.",
    tip: "An offer can still exclude an address. Tax, shipping charges and add-ons are outside the alert price.",
  },
  queue: {
    decision: "Use a queue alert when you can open Best Buy right away and stay through checkout.",
    test: "Only an open Best Buy queue on the matched SKU, sold by Best Buy, counts. Search results and scheduled drops do not.",
    next: "Sign in, join from the product page and follow Best Buy’s instructions until your turn.",
    tip: "Joining a queue does not reserve a card. A queue can close before a customer reaches checkout.",
  },
};
export type Guide = { answer: string; steps: Pair[]; faq: Pair[]; links: Pair[] };
const account = "My graphics card alerts";
const shopCount = (s: Seller) => listed(s).length + " at " + theShop(s);
export const guides: Record<Topic, Guide> = {
  "how-alerts-work": {
    answer:
      "Pick one or more cards, set a price limit for each and verify your email. RestockWire alerts you when a retailer itself sells a picked card new, at or under your limit. A new alert does not send a backlog of old stock.",
    steps: [
      [
        "1. Pick the cards",
        "Choose the " +
          either(cardNames) +
          ", or all of them. One plan covers them at the same price. Every tracked listing of a picked card counts, from every brand.",
      ],
      [
        "2. Set a price limit per card",
        "Each card starts at a default limit: " +
          limitList +
          ". Lower it, raise it or allow any price. The limit applies to the item price before tax and shipping.",
      ],
      [
        "3. Verify and subscribe",
        "Enter the code sent to your email. Review the plan, your cards and the monthly renewal before completing checkout.",
      ],
      [
        "4. Open a real alert",
        "Email is on for every member. Add Phone Push in " +
          account +
          ". Open the link, confirm the seller and the exact model, then check out with the retailer.",
      ],
    ],
    faq: [
      [
        "Can one plan cover all three cards?",
        "Yes. The plan covers the " +
          trio +
          " at all " +
          word(sellers.length) +
          " tracked retailers, with a separate price limit for each card.",
      ],
      [
        "Does the first stock check alert me?",
        "No. The first reading sets a baseline. Open GPU Live to see what is in stock already.",
      ],
      [
        "Do many listings mean many alerts?",
        "No. When several listings of one card come back together at one retailer, you get one alert, for the lowest-priced one.",
      ],
    ],
    links: [
      ["Graphics card pricing", pricing],
      ["Phone Push setup", helpRoot + "/phone-push"],
      ["Compare cards", catalogPath],
    ],
  },
  "price-limits": {
    answer:
      "Each card has its own price limit: a percent over NVIDIA’s price, an exact amount or any price. The defaults are " +
      limitList +
      ". An alert needs the item price at or under your limit.",
    steps: [
      [
        "Why the default sits over NVIDIA’s price",
        "A limit at NVIDIA’s price matches only a listing sold at that price. The table on this page shows what the tracked retailers list right now next to NVIDIA’s price. Set the limit where you would buy.",
      ],
      [
        "Presets for each card",
        models.map((m) => cards[m].name + ": " + join(presets(m).map((p) => p.label))).join(". ") +
          ". MSRP stands for NVIDIA’s price and Any for any price.",
      ],
      [
        "An exact amount",
        "Type a dollar amount in place of a percent. The lowest amount accepted is " +
          money(lowestPrice) +
          ". An empty box means any price.",
      ],
    ],
    faq: [
      [
        "Can a price drop trigger an alert?",
        "Yes. A listing in stock that falls from above your limit to at or under it can alert. A price change already under your limit does not send another alert.",
      ],
      [
        "Does the limit include tax or shipping?",
        "No. It applies to the item price the retailer lists, before tax, shipping and add-ons.",
      ],
      [
        "Does a marketplace price count against my limit?",
        "No. Marketplace sellers never trigger an alert, whatever their price.",
      ],
    ],
    links: [
      ["NVIDIA’s prices", msrpSource],
      ["Compare prices", priceRoot],
      ["Marketplace sellers", helpRoot + "/marketplace-sellers"],
    ],
  },
  "over-msrp": {
    answer:
      "NVIDIA publishes one price per card: " +
      msrpList +
      ". Every tracked listing carries its own price, and RestockWire shows it next to NVIDIA’s. The figures on this page are current readings, not a forecast.",
    steps: [
      [
        "NVIDIA’s price is the reference",
        "This board measures every listing of a card against NVIDIA’s price for that card, whatever the brand or the cooler. The percent beside a price is the distance from it.",
      ],
      [
        "Each listing has its own price",
        "One retailer page for one card can hold dozens of listings from several makers. The Prices pages show the lowest in-stock price per retailer and the spread per product line.",
      ],
      [
        "Marketplace prices are kept apart",
        "A marketplace seller sets its own price on a retailer’s page. Those offers are labeled, left out of the in-stock figures and never trigger an alert.",
      ],
      [
        "What to do with the numbers",
        "Set your price limit where you would buy. An alert fires only at or under it, so a listing far over NVIDIA’s price stays silent unless you allow it.",
      ],
    ],
    faq: [
      [
        "Is any listing at NVIDIA’s price right now?",
        "The table on this page counts the current listings from a retailer itself at or under NVIDIA’s price for each card. It changes with every public check.",
      ],
      [
        "Does RestockWire predict prices?",
        "No. The pages show dated readings and the record of past restocks. Nothing here is a forecast.",
      ],
    ],
    links: [
      ["NVIDIA’s prices", msrpSource],
      ["Prices by card", priceRoot],
      ["Price limits", helpRoot + "/price-limits"],
    ],
  },
  "founders-edition": {
    answer:
      "The Founders Edition is NVIDIA’s own version of each card. RestockWire tracks " +
      foundersOffers.length +
      " Founders Edition listings, at " +
      list(foundersShops.map(theShop)) +
      ". An alert fires only when the retailer itself sells one new, at or under your price limit.",
    steps: [
      [
        "Which listings are tracked",
        list(
          foundersOffers.map(
            (o) => o.name + " at " + theShop(o.shop) + " (" + sellerGuide[o.shop].alias + " " + o.sku + ")",
          ),
        ) + ".",
      ],
      [
        "How Best Buy sells it",
        "The card can go on sale directly or through a queue. When Best Buy opens a queue for a card the alert says so. Joining a queue does not reserve a card.",
      ],
      [
        "Price",
        "The table on this page shows each listing’s price next to NVIDIA’s price. Your price limit applies to a Founders Edition listing like any other.",
      ],
    ],
    faq: [
      [
        "Is the Founders Edition a separate alert?",
        "No. It is one of the listings of its card. Pick the card and every tracked listing counts, Founders Edition included.",
      ],
      [
        "Where is the Founders Edition checked?",
        "At " +
          list(foundersShops.map(theShop)) +
          ". The other tracked retailers have no Founders Edition listing on this board.",
      ],
    ],
    links: [
      ["Founders Edition stock", brandPath("nvidia")],
      ["Best Buy queue", helpRoot + "/best-buy-queue"],
      ["NVIDIA’s prices", msrpSource],
    ],
  },
  "best-buy-queue": {
    answer:
      "Best Buy can sell a graphics card through an online queue. When a queue opens on a tracked Best Buy listing, the alert says so. Joining a queue gives a chance at checkout. It does not reserve a card.",
    steps: [
      ["What counts as an open queue", pathChecks.queue.test],
      [
        "What to do after the alert",
        pathChecks.queue.next + " Stay in that tab. An order number is the proof, not the queue screen.",
      ],
      [
        "What RestockWire does not do",
        "RestockWire never joins a queue and never buys for you. A queue can close before a customer reaches checkout.",
      ],
    ],
    faq: [
      [
        "Does my price limit apply to a queue alert?",
        "Yes. A queue alert needs the listed price at or under your limit for that card.",
      ],
      ["Which retailers have a queue?", "Only " + list(queueShops.map(theShop)) + " on this board."],
    ],
    links: [
      ["Queue status", methodPath("queue")],
      ["Best Buy cards", retailerPath("best-buy")],
      ["How alerts work", helpRoot + "/how-alerts-work"],
    ],
  },
  "tracked-retailers": {
    answer:
      "RestockWire checks " +
      allShops +
      ": " +
      offers.length +
      " listings of the " +
      trio +
      ". It does not check " +
      either(notChecked) +
      ".",
    steps: [
      ["What is checked", "Listings tracked: " + list(sellers.map(shopCount)) + ". Each one is a new card."],
      [
        "What is outside this board",
        list(notChecked) + " are outside this board. A restock there sends no alert and appears on no page here.",
      ],
      [
        "What counts at a tracked retailer",
        "The retailer itself must sell the card new. A marketplace seller on the same page is recorded separately and never triggers an alert.",
      ],
    ],
    faq: [
      [
        "Does every retailer list every brand?",
        "No. " +
          list(oneBrandShops.map((s) => theShop(s) + " has " + ownBrand(s) + " listings only")).replace(/^t/, "T") +
          ". Each brand page shows where that maker’s cards are checked.",
      ],
      [
        "Are store pickup or in-store stock included?",
        "No. The board is online only: shipping at all " +
          word(sellers.length) +
          " retailers, plus the Best Buy queue.",
      ],
    ],
    links: [
      ["Retailers", retailPath],
      ["Brands", brandRoot],
      ["How alerts work", helpRoot + "/how-alerts-work"],
    ],
  },
  "marketplace-sellers": {
    answer:
      "A marketplace offer is a card sold by another business on a retailer’s page. RestockWire labels it as a third-party offer, keeps it out of the in-stock count and never alerts on it. Check Sold by on the page and again in the cart.",
    steps: [
      [
        "Read the seller first",
        "A delivery badge describes fulfillment. Sold by names the business responsible for the offer, and several merchants can share one product page.",
      ],
      [
        "Compare the same model",
        "Use the item number and the full model name. A prebuilt PC, a used card or a bundle with other parts is a different listing.",
      ],
      [
        "Why it is kept apart",
        "A marketplace price says nothing about the retailer’s own stock. A page can show a third-party offer while the retailer itself is sold out.",
      ],
    ],
    faq: [
      [
        "Is a marketplace card always more expensive?",
        "No. Seller and price are separate checks. A low marketplace price still fails the seller check.",
      ],
      [
        "Where do I see marketplace offers?",
        "Listing tables mark them Third-party offer, with the seller’s name when the page gives one. The table on this page counts them per retailer.",
      ],
    ],
    links: [
      sellerGuide.walmart.source,
      ["Amazon cards", retailerPath("amazon")],
      ["Newegg cards", retailerPath("newegg")],
    ],
  },
  "stock-checks": {
    answer:
      "RestockWire checks monitored member listings " +
      fastChecks +
      ". Public pages read on a slower schedule. A check interval describes detection attempts. Retailer caches, confirmation and delivery all add time.",
    steps: [
      [
        "What the public page shows",
        "GPU Live reads regular samples. Faster checks for a member’s picked cards do not fill the public history.",
      ],
      [
        "How a change is confirmed",
        "When a listing turns available, RestockWire looks for a matching follow-up before alerting. A missing seller or a conflicting reading holds the alert back.",
      ],
      [
        "Why the timestamp matters",
        "A reading that is too old stops counting as current. The listing then shows its last confirmed state without a check time. In-stock readings are never carried over.",
      ],
    ],
    faq: [
      [
        "Can a brief restock be missed?",
        "Yes. A short offer can end between checks or before a second check confirms it.",
      ],
      [
        "Does a blank result mean sold out?",
        "No. A missing listing, a mismatched seller or an old check cannot establish current stock.",
      ],
    ],
    links: [
      ["Restock history", historyRoot],
      ["Shipping checks", methodPath("shipping")],
      ["Queue checks", methodPath("queue")],
    ],
  },
  "phone-push": {
    answer:
      "Open " +
      account +
      " after subscribing. Choose Set up beside Phone Push, allow notifications and turn the switch on. Test from the same browser or Home Screen app that will receive the alert.",
    steps: [
      [
        "iPhone or iPad",
        "Open the site in Safari and use Share, then Add to Home Screen. Launch that icon, sign in with the subscription email and use the Phone Push setup button there.",
      ],
      [
        "Android or computer",
        "Use the install prompt if it appears. Open the installed app or a supported browser and grant notification permission.",
      ],
      [
        "Test one device",
        "Choose Test next to Phone Push. Check Notification Center, Focus mode and browser permissions before trying again. The email test is separate.",
      ],
    ],
    faq: [
      [
        "Can I receive both email and Phone Push?",
        "Yes. Email is on for every member. Phone Push is an extra you add per device.",
      ],
      [
        "Does a faster stock check mean a faster banner?",
        "Not by itself. Your browser, network and device settings affect delivery. The check interval only describes how often RestockWire looks for a change.",
      ],
    ],
    links: [
      [account, gpuAccount + "#notifications"],
      ["How alerts work", helpRoot + "/how-alerts-work"],
      ["Stock checks", helpRoot + "/stock-checks"],
    ],
  },
  membership: {
    answer:
      "In " +
      account +
      ", open the plan section to cancel or resume. Standard is $" +
      prices[0] +
      " per month and renews automatically until canceled. Pausing notifications leaves billing active.",
    steps: [
      [
        "Change cards or limits",
        "Open " + account + ", edit the picked cards or a price limit and save. The plan price stays the same.",
      ],
      [
        "Stop the next payment",
        "Choose Cancel subscription and confirm. Alerts run to the end of the paid period, and you can resume before it ends.",
      ],
      ["Invoices and card", "Use Billing for invoices or a card change."],
    ],
    faq: [
      [
        "Does buying a card stop the subscription?",
        "No. RestockWire does not see your retailer order. Cancel when you no longer want alerts.",
      ],
      [
        "Are other RestockWire plans included?",
        "No. The graphics card subscription is separate. Changing it does not change another RestockWire plan.",
      ],
    ],
    links: [
      [account, gpuAccount],
      ["Plan details", pricing],
      ["Refund policy", "/refunds"],
    ],
  },
};
