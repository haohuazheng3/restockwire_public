import { fastChecks, groupInfo, groups, ounce, prices, shop } from "./catalog";
import { type Topic, join } from "./pages";
import { helpRoot, priceRoot, pricing, restockRoot, selloutRoot, typeRoot } from "./paths";

// What a buyer needs to know around a Costco gold restock, and how the alerts work. Every figure that is not
// RestockWire's own is either printed on Costco's listing or labelled as an example.
export type Pair = [string, string];
export type Guide = { answer: string; steps: Pair[]; faq: Pair[]; links: Pair[] };
export const account = "My gold alerts";
/** The day RestockWire began reading Costco gold. The restock record has nothing before it. */
export const recordStart = "2027-01-01";
export const recordDay = "Jan 1, 2027";
export const groupList = join(groups.map((g) => groupInfo[g].short.toLowerCase()));
const plan = "$" + prices[0];

export const guides: Record<Topic, Guide> = {
  "how-alerts-work": {
    answer:
      "RestockWire reads " +
      shop +
      "’s online gold listings around the clock. When a listing you picked comes back in stock at or under your price limit, you get an email and a Phone Push naming the listing and its price.",
    steps: [
      [
        "Pick the gold you want",
        "Choose one or more groups: " +
          groupList +
          ". A group covers every " +
          shop +
          " listing of that kind, so a new design or another refiner is included without a second step.",
      ],
      [
        "Set a price limit",
        "Each group has a limit measured against the lowest " +
          shop +
          " price for the same weight in that group. The default is 5% over it. Any price sends every restock.",
      ],
      [
        "A second answer confirms it",
        "A listing counts as back only when a second check agrees with the first. The alert gives " +
          shop +
          "’s own name for the listing and " +
          shop +
          "’s price at that minute.",
      ],
      [
        "Then buy at " + shop,
        "The alert opens " +
          shop +
          "’s page for the item. RestockWire doesn’t sell gold, place orders or hold stock, and an alert can’t reserve a bar.",
      ],
    ],
    faq: [
      [
        "Which " + shop + " gold is covered?",
        "Gold bars and gold coins " + shop + " sells online in the US, in four groups: " + groupList + ".",
      ],
      [
        "Will I get an alert for every listing at once?",
        "No. When several listings of one group come back together, one alert names the one with the lowest price.",
      ],
    ],
    links: [
      ["Price limits", helpRoot + "/price-limits"],
      ["Plan details", pricing],
    ],
  },
  "price-limits": {
    answer:
      "A price limit is a percent over the lowest price " +
      shop +
      " has right now for the same weight in that group. It moves with " +
      shop +
      "’s gold price, so it never needs retyping.",
    steps: [
      [
        "Why a percent",
        shop +
          " reprices gold as the market moves, so a fixed dollar limit would be out of date within days. A percent over " +
          shop +
          "’s own lowest price keeps its meaning: the plain bars, not the ones sold at a premium.",
      ],
      [
        "What the choices mean",
        "Lowest sends only a listing at the lowest price for its weight. +2%, +5% and +10% send listings up to that much over it. Any sends every restock in the group.",
      ],
      [
        "Why by weight",
        "A group holds several weights, and a small bar costs more per ounce than a large one. So a 5 gram bar is compared with the other 5 gram bars, and a 25 gram bar with the other 25 gram bars.",
      ],
      [
        "Where to change it",
        "In the setup, and later under Price limits in " + account + ". A change applies at once.",
      ],
    ],
    faq: [
      [
        "Is the limit a price in dollars?",
        "It is stored as a percent and shown in dollars whenever " + shop + "’s lowest price for that weight is known.",
      ],
      ["What is the default?", "5% over the lowest price for the same weight. Any price is one tap away."],
    ],
    links: [
      ["Prices per ounce", priceRoot],
      ["How alerts work", helpRoot + "/how-alerts-work"],
    ],
  },
  "when-it-restocks": {
    answer:
      shop +
      " doesn’t publish a restock schedule for gold. RestockWire records each time a listing comes back, and the restock pages show the days and hours on record.",
    steps: [
      [
        "No published schedule",
        shop + " adds gold stock without notice, and a restock can be gone within minutes. The listing itself shows no date.",
      ],
      [
        "What the record shows",
        "Each restock page lists what came back, when, at what price and how long it stayed in stock. The record begins on " +
          recordDay +
          ", the day RestockWire began reading " +
          shop +
          " gold.",
      ],
      [
        "How to use it",
        "A pattern needs weeks of record. Until there is one, an alert is the dependable way to catch a restock.",
      ],
    ],
    faq: [
      [
        "Is there a usual restock day?",
        "The restock pages count restocks by weekday and hour as the record grows. " + shop + " has not announced one.",
      ],
      ["Do all gold listings come back together?", "Not always. Each listing has its own stock, and the record lists them one by one."],
    ],
    links: [
      ["Restock record", restockRoot],
      ["How fast it sells out", selloutRoot],
    ],
  },
  "purchase-limits": {
    answer:
      shop +
      " sets a purchase limit per membership on each gold listing and prints it on the listing. The limit differs between listings and has changed over time.",
    steps: [
      ["Where the limit is", "On " + shop + "’s product page, near the price. It is set per membership."],
      [
        "It isn’t the same everywhere",
        "A one-ounce bar, a small bar and a coin can each carry their own limit. Read the listing you want before a restock, not during one.",
      ],
      [
        "What an alert can’t do",
        "An alert says a listing is back. It can’t raise a limit, add a bar to your cart or hold one for you.",
      ],
    ],
    faq: [
      ["Does RestockWire know my remaining limit?", "No. RestockWire has no access to a " + shop + " account or order."],
      ["Can two listings be bought in one order?", "That is " + shop + "’s rule to state. Each listing prints its own limit."],
    ],
    links: [
      ["Gold by type", typeRoot],
      ["Do I need a membership?", helpRoot + "/membership-to-buy"],
    ],
  },
  "delivery-and-signature": {
    answer:
      shop +
      " ships gold ordered online to the address on the order, and the carrier asks for a signature. The shipping and return terms are printed on each listing.",
    steps: [
      [
        "Shipped, with a signature",
        "Gold ordered on " + shop + "’s site arrives by carrier and is handed over against a signature. Plan for an adult to be at the address.",
      ],
      [
        "Delivery time",
        "The listing gives " + shop + "’s own estimate. RestockWire doesn’t track orders or parcels.",
      ],
      [
        "Returns",
        shop + " prints the return terms for gold on each listing. Read them before you pay.",
      ],
    ],
    faq: [
      ["Does RestockWire ship gold?", "No. RestockWire only reports stock and sends alerts. The order is placed with " + shop + "."],
      ["Is shipping included in the price shown?", "Prices here are " + shop + "’s listed prices before tax. The listing states what shipping costs."],
    ],
    links: [
      ["Purchase limits", helpRoot + "/purchase-limits"],
      ["Cash back", helpRoot + "/cash-back"],
    ],
  },
  "cash-back": {
    answer:
      "Cash back on " +
      shop +
      " gold depends on your membership and your card. The figures on this page are examples that show the arithmetic, not a quote from " +
      shop +
      " or a card issuer.",
    steps: [
      [
        "Two possible sources",
        "Some " +
          shop +
          " memberships earn an annual reward on eligible purchases, up to a yearly cap. Some credit cards add cash back of their own. Your membership and card terms say what counts.",
      ],
      [
        "Example: a $3,500.00 bar",
        "At an example rate of 2%, the reward is $70.00. With a second 2% from a card, it is $140.00 in all, so the bar costs $3,360.00 after both. These are examples. Your rates may differ.",
      ],
      [
        "Compare after cash back",
        "Two buyers can pay different net prices for the same bar. Work out your own figure before you set a price limit.",
      ],
    ],
    faq: [
      ["Are these " + shop + "’s rates?", "No. They are round examples for the arithmetic. Check your own membership and card terms."],
      ["Does the price limit include cash back?", "No. A limit compares " + shop + "’s listed prices. Cash back comes later and differs per buyer."],
    ],
    links: [
      ["Prices per ounce", priceRoot],
      ["Price limits", helpRoot + "/price-limits"],
    ],
  },
  "price-per-ounce": {
    answer:
      "Divide the price by the weight in troy ounces. One troy ounce is " +
      ounce +
      " grams, so a 10 gram bar holds about 0.3215 ounces.",
    steps: [
      [
        "The sum",
        "Price per ounce = price × " + ounce + " ÷ weight in grams. A one-ounce bar’s price is already its price per ounce.",
      ],
      [
        "Why small bars cost more per ounce",
        "Making and sealing a bar costs about the same at 5 grams as at an ounce, so that cost is a larger share of a small bar’s price.",
      ],
      [
        "Where to see it",
        "The price pages list every " + shop + " gold listing with its price per troy ounce, lowest first.",
      ],
    ],
    faq: [
      ["Is a troy ounce a normal ounce?", "No. A troy ounce is " + ounce + " grams. The ounce used for food is about 28.35 grams."],
      ["Does RestockWire show the market price of gold?", "No. The pages compare " + shop + "’s own listed prices with each other."],
    ],
    links: [
      ["Prices per ounce", priceRoot],
      ["Bars or coins", helpRoot + "/bars-or-coins"],
    ],
  },
  "bars-or-coins": {
    answer:
      "Both are gold at a stated weight and purity. A bar comes from a refiner, usually sealed in an assay card. A coin is struck by a government mint and carries a face value.",
    steps: [
      [
        "Bars",
        shop + " lists bars from several refiners in sizes from 2.5 grams to 10 ounces. Most one-ounce bars share one price on a given day.",
      ],
      ["Coins", "The coins " + shop + " lists are one-ounce issues from government mints, dated by year."],
      [
        "Price",
        "Compare them per ounce on the price pages. The difference between a bar and a coin changes from one restock to the next.",
      ],
      ["Not advice", "RestockWire reports stock and prices. It doesn’t advise on gold as an investment."],
    ],
    faq: [
      ["Which sells out first?", "The sell-out pages show how long each group stayed in stock on record."],
      ["Can one alert cover both?", "Yes. Pick the bar groups and gold coins together. The plan price stays the same."],
    ],
    links: [
      ["Gold by type", typeRoot],
      ["How fast it sells out", selloutRoot],
    ],
  },
  "membership-to-buy": {
    answer:
      "Yes. " + shop + " sells its gold bars and coins online to members: you sign in with a membership to add one to the cart.",
    steps: [
      ["Sign in first", "Sign in on " + shop + "’s site before a restock. Signing in during one costs the seconds that matter."],
      ["Keep payment and address current", "Save a payment method and the delivery address on your " + shop + " account ahead of time."],
      [
        "RestockWire is separate",
        "A RestockWire plan is its own subscription. It doesn’t include or replace a " + shop + " membership.",
      ],
    ],
    faq: [
      ["Can RestockWire buy the gold for me?", "No. RestockWire never signs in to " + shop + " and never places an order."],
      ["Is RestockWire part of " + shop + "?", "No. RestockWire is independent and isn’t affiliated with " + shop + "."],
    ],
    links: [
      ["Purchase limits", helpRoot + "/purchase-limits"],
      ["How alerts work", helpRoot + "/how-alerts-work"],
    ],
  },
  "stock-checks": {
    answer:
      "RestockWire checks monitored member listings " +
      fastChecks +
      ". A listing counts as back in stock only when a second check agrees.",
    steps: [
      ["What a check reads", "Whether " + shop + " has the listing to order online, and " + shop + "’s price for it."],
      [
        "How a change is confirmed",
        "When a listing turns available, RestockWire asks a second time before alerting. A reading that disagrees holds the alert back.",
      ],
      [
        "Why the timestamp matters",
        "A reading that is too old stops counting as current. The listing then shows its last state without a check time. In-stock readings are never carried over.",
      ],
    ],
    faq: [
      ["Can a brief restock be missed?", "Yes. A short restock can end between checks or before a second check confirms it."],
      ["Do public pages and alerts run at the same speed?", "No. Public pages run a few minutes behind. Alerts to members don’t wait."],
    ],
    links: [
      ["How alerts work", helpRoot + "/how-alerts-work"],
      ["Restock record", restockRoot],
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
      ["Can I receive both email and Phone Push?", "Yes. Email is on for every member. Phone Push is an extra you add per device."],
      [
        "Does a faster stock check mean a faster banner?",
        "Not by itself. Your browser, network and device settings affect delivery.",
      ],
    ],
    links: [
      ["How alerts work", helpRoot + "/how-alerts-work"],
      ["Plan details", pricing],
    ],
  },
  membership: {
    answer:
      "In " +
      account +
      ", open the plan section to cancel or resume. Standard is " +
      plan +
      " per month and renews automatically until canceled. Pausing notifications leaves billing active.",
    steps: [
      ["Change groups or limits", "Open " + account + " and tap a group or a price limit. The change applies at once and the plan price stays the same."],
      [
        "Stop the next payment",
        "Choose Cancel subscription and confirm. Alerts run to the end of the paid period, and you can resume before it ends.",
      ],
      ["Invoices and card", "Use Billing for invoices or a card change."],
    ],
    faq: [
      ["Does buying gold stop the subscription?", "No. RestockWire doesn’t see your " + shop + " order. Cancel when you no longer want alerts."],
      [
        "Are other RestockWire plans included?",
        "No. The gold subscription is separate. Changing it doesn’t change another RestockWire plan.",
      ],
    ],
    links: [
      ["Plan details", pricing],
      ["Refunds", "/refunds"],
    ],
  },
};
