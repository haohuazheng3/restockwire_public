import { driveGuide, usPrices, type Seller, type Model, type Route, consoles, money, fastChecks } from "./catalog";
import {
  catalogPath,
  localPath,
  priceRoot,
  pricing,
  historyRoot,
  methodPath,
  retailerPath,
  consolePath,
  helpRoot,
  compareModels,
} from "./paths";
import type { Topic } from "./pages";

export type Pair = [string, string];
export const pickupGuide = "https://www.target.com/help/articles/delivery-options/drive-up-order-pickup";
export const costcoGuide = "https://www.costco.com/warehouse-locations";
export const proGuide = "https://www.playstation.com/en-us/ps5/ps5-pro/";
export const sellerGuide: Record<
  Seller,
  { lead: string; steps: string[]; caveat: string; source: Pair; focus: string; alias: string }
> = {
  "playstation-direct": {
    lead: "Start with Sony if you want the exact US console without sorting through other sellers. Match the storage size on the PlayStation Direct listing before signing in.",
    focus: "Sony’s own listing",
    alias: "Sony product code",
    steps: [
      "Pick the exact edition. The Digital Edition and Pro do not include a disc drive.",
      "Check the order limit on the product page, then use a US shipping address at checkout.",
      "Review the shipping method and final price. Look for an order confirmation before closing the tab.",
    ],
    caveat:
      "Sony can reuse a catalog response. A new check can repeat the previous inventory status. Whole-dollar prices from this feed are approximate.",
    source: ["PlayStation Direct shipping help", "https://direct.playstation.com/en-us/support/shipping-tracking"],
  },
  gamestop: {
    lead: "Select New before reading GameStop’s price or availability. The same product page can show a pre-owned console even when the new one has sold out.",
    focus: "A new console with the correct condition",
    alias: "GameStop SKU",
    steps: [
      "Choose the exact capacity and select New. A lower pre-owned price can belong to a separate item number.",
      "Look for a shipping option and a working purchase button for that edition.",
      "Compare the item subtotal before trade-in credit, warranties or memberships. Confirm the address in your cart.",
    ],
    caveat: "A used unit or an available color variant does not trigger a new-console alert.",
    source: ["GameStop pre-owned catalog", "https://www.gamestop.com/preowned"],
  },
  amazon: {
    lead: "Look beside the buy button for the seller and condition. A Prime delivery date or Amazon fulfillment can belong to another merchant.",
    focus: "The featured new offer sold by Amazon",
    alias: "Amazon ASIN",
    steps: [
      "Match the ASIN to the listing below and select the new condition.",
      "Read Sold by. A separate business can use Amazon shipping and still set its own price.",
      "If the featured offer is expensive, compare other buying options. Recheck the seller in your cart.",
    ],
    caveat:
      "The featured offer can hide a cheaper listing. We cannot rule out other sellers or a separate Amazon offer behind it.",
    source: [
      "Amazon on third-party sellers",
      "https://www.amazon.com/gp/help/customer/display.html?nodeId=GEF528GN65XSJ7V8",
    ],
  },
  walmart: {
    lead: "Read the Sold by line before using the Walmart price. A marketplace console can ship from Walmart and still be priced by another business.",
    focus: "Shipping sold by Walmart",
    alias: "Walmart item number",
    steps: [
      "Match the console capacity and choose Shipping for your address.",
      "Check both the seller name and condition. A Walmart fulfillment label alone does not identify the seller.",
      "Compare the subtotal with the US console price. Remove protection plans or accessories you did not intend to buy.",
    ],
    caveat:
      "A third-party offer is recorded separately. Its presence does not tell us whether Walmart has its own lower-priced offer.",
    source: [
      "Walmart Marketplace sellers",
      "https://www.walmart.com/help/article/marketplace-sellers-on-walmart/33258c6228d94acbbcbdaf6b7b0b616b",
    ],
  },
  target: {
    lead: "Target can offer shipping and store pickup independently. Set the correct store before deciding whether a trip makes sense.",
    focus: "Shipping or a named pickup store",
    alias: "Target TCIN",
    steps: [
      "Match the TCIN on the product page. Select your store and verify the name and address.",
      "For delivery by mail, choose Shipping. For collection, check Pickup at that exact store and complete your order.",
      "Wait for Target’s ready notification before leaving. Bring your pickup barcode or follow the order instructions.",
    ],
    caveat:
      "Pickup unavailable means the store is not offering this order method. It gives no reliable answer about shelf inventory or same-day delivery.",
    source: ["Target Order Pickup help", pickupGuide],
  },
  "best-buy": {
    lead: "Check the product SKU, seller and condition before joining a Best Buy queue. A place in line is separate from a completed order.",
    focus: "Best Buy’s new offer and checkout queue",
    alias: "Best Buy SKU",
    steps: [
      "Sign in and confirm your delivery ZIP. Select the new console sold by Best Buy.",
      "If the listing offers a queue, follow the live instructions in that tab and complete any verification.",
      "When admitted, check shipping availability and the total. An order number is stronger evidence than a queue screen.",
    ],
    caveat:
      "A product in search results or a Coming Soon badge does not prove the product can ship. Some editions can only be checked manually.",
    source: [
      "Best Buy product availability",
      "https://www.bestbuy.com/site/help-topics/product-availability/pcmcat204400050030.c?id=pcmcat204400050030",
    ],
  },
  costco: {
    lead: "Costco lists PS5 bundles under item numbers different from the console alone. Ask about the warehouse item number before you drive.",
    focus: "A specific bundle at a warehouse",
    alias: "Costco item number",
    steps: [
      "Copy the item number for the right bundle. A separate controller and a console bundle can have very similar names.",
      "Open the warehouse page, check today’s hours and call the local number. Ask for current saleable stock and the price.",
      "Confirm membership requirements and bundle contents. A positive report does not reserve a unit or give a quantity.",
    ],
    caveat:
      "This is a walk-in stock check. Warehouse prices can differ from online prices. Allow for inventory lag and confirm with staff.",
    source: ["Costco warehouse locator", costcoGuide],
  },
};
export const modelsCompared: Record<"disc-digital" | "disc-pro" | "digital-pro", string> = {
  "disc-digital":
    "Slim Digital costs $50 less. Choose Disc if you already have games on disc or expect to buy used games. Disc also comes with 1 TB instead of 825 GB.",
  "disc-pro":
    "The Pro costs $250 more and adds a 2 TB SSD and enhanced graphics in supported games. Disc is the simpler choice for physical games because the drive is already included.",
  "digital-pro":
    "Both ship without a disc drive. The Pro costs $300 more and has a 2 TB SSD instead of 825 GB. Check whether your games support Pro enhancements before paying the difference.",
};
export function modelDecision(m: Model) {
  return m === "pro"
    ? "Start with the Pro if the games you play support its enhancements. Budget separately for a disc drive."
    : m === "disc"
      ? "The Disc model costs $50 more than Digital and accepts physical games out of the box. Compare the cost of a separate drive before choosing Digital."
      : "Digital has the lowest US list price. The Disc model adds a drive and 1 TB storage for $50 more.";
}
export const pathChecks: Record<Route, { decision: string; test: string; next: string; tip: string }> = {
  shipping: {
    decision: "Use shipping if you can wait for a delivery and want to compare stores across the US.",
    test: "RestockWire checks the new offer, the seller and its ordering status. An unavailable primary offer can coexist with third-party stock.",
    next: "Open the listing, set the destination ZIP and review the seller and total before placing an order.",
    tip: "A national offer can still exclude an address. Taxes, shipping charges and optional add-ons are outside the alert price.",
  },
  queue: {
    decision: "Use a queue alert when you can open the listing right away and stay through checkout.",
    test: "Only an explicit Best Buy queue for the matched SKU and first-party seller qualifies. Search results and scheduled promotions are insufficient.",
    next: "Sign in, join from the product page if offered and follow the retailer’s instructions until your turn.",
    tip: "No automatic entry or purchase. A queue can close before a customer reaches checkout.",
  },
  pickup: {
    decision: "Choose pickup when you want to pay online and collect a console from a specific Target.",
    test: "We match the item number and the returned store ID. A nearby store’s result is never copied to another address in the same ZIP.",
    next: "Select the store at Target, place the order and wait for a pickup-ready message.",
    tip: "Pickup service at a store does not guarantee a pickup slot for a specific console. Drive Up availability can vary by order.",
  },
  "in-store": {
    decision: "Choose an in-store alert if you can call a Costco warehouse and collect a bundle in person.",
    test: "We read the local warehouse record for the item number. Online distribution centers are excluded.",
    next: "Call the warehouse, give the item number and check quantity, price and current hours before heading out.",
    tip: "Low stock gives no exact unit count. Local stock can change before the next check, and the warehouse feed can lag.",
  },
};
export const bundlePrices: Record<Model, number> = { disc: 69999, digital: 64999, pro: 94999 };
export const bundleDate = "Dec 25, 2026, 9:20 PM ET";
export const bundleNote = (m: Model) =>
  "RestockWire saw " +
  money(bundlePrices[m]) +
  " online for this bundle on " +
  bundleDate +
  ". That was " +
  money(bundlePrices[m] - consoles[m].msrp) +
  " above the standalone console’s US list price. No warehouse price or online order was confirmed.";
export type Guide = { answer: string; steps: Pair[]; faq: Pair[]; links: Pair[] };
export const guides: Record<Topic, Guide> = {
  "how-alerts-work": {
    answer:
      "Choose one or more PS5 models, set your buying options and verify your email. Pick a monthly plan after verification. RestockWire sends an alert when an eligible change passes a second check. A new watch does not send a backlog of old stock.",
    steps: [
      [
        "1. Match the box",
        "Choose Disc 1 TB, Digital 825 GB or Pro 2 TB. Follow all three for the same plan price. A new offer on the earlier 1 TB Digital Edition is outside this selection.",
      ],
      [
        "2. Pick how you want to buy",
        "Keep shipping, add a supported queue or choose local stores. Set a retail-price ceiling for all models at once, then edit individual amounts as needed.",
      ],
      [
        "3. Verify and subscribe",
        "Enter the code sent to your email. Review the plan, your selections and the monthly renewal before completing Stripe checkout.",
      ],
      [
        "4. Open a real alert",
        "Email starts on by default for new plans. Add Phone Push in My PS5 alerts. Open the link, confirm the seller and select a delivery method before paying the retailer.",
      ],
    ],
    faq: [
      [
        "Can one plan cover two models?",
        "Yes. Both plans include all three editions, with optional retailer and price filters.",
      ],
      [
        "Does the first stock check alert me?",
        "The initial check sets a baseline. Open PS5 Live to see offers that may be available already.",
      ],
    ],
    links: [
      ["PS5 pricing", pricing],
      ["Phone Push setup", helpRoot + "/phone-push"],
      ["Compare consoles", catalogPath],
    ],
  },
  "price-limits": {
    answer:
      "PS5 alerts start at Sony’s US suggested price for each console. Leave the slider at retail to exclude premiums, move left for a discount or right to allow more. RestockWire applies the limit to the item price before tax and shipping.",
    steps: [
      [
        "One slider for several models",
        "At retail, the caps are $599.99 for Digital, $649.99 for Disc and $899.99 for Pro. A shared 10% increase changes them to $659.99, $714.99 and $989.99.",
      ],
      [
        "Set a different limit for Pro",
        "Select the Pro price row and adjust only that slider. The displayed dollar figure is the maximum qualifying item price. Changing the shared slider replaces individual limits.",
      ],
      [
        "Separate warehouse stock",
        "Costco reports warehouse inventory without a local price. Turn off in-store alerts if every notification must include a checked price.",
      ],
    ],
    faq: [
      [
        "Can a price drop trigger an alert?",
        "A confirmed new offer that falls from above your saved limit to within it can qualify. A price change already below your limit does not send another alert.",
      ],
      [
        "Why are higher prices in the history?",
        "The public history records observed offers independently of your personal ceiling. Marketplace observations are labeled separately.",
      ],
    ],
    links: [
      ["Sony US prices", usPrices],
      ["Compare retail prices", priceRoot],
      ["Seller checks", helpRoot + "/third-party-sellers"],
    ],
  },
  "phone-push": {
    answer:
      "Open My PS5 alerts after subscribing. Choose Set up beside Phone Push, allow browser notifications and turn on the PS5 switch. Test from the same browser or Home Screen app that will receive the alert.",
    steps: [
      [
        "iPhone or iPad",
        "Open the site in Safari and use Share, then Add to Home Screen. Launch that icon, sign in with the subscription email and use the Phone Push setup button there.",
      ],
      [
        "Android or computer",
        "Use the install prompt if it appears. Open the installed app or a supported browser, grant notification permission and keep the PS5 switch on.",
      ],
      [
        "Test one device",
        "Choose Test next to Phone Push. Check Notification Center, Focus mode and browser permissions before trying again. The email test is separate.",
      ],
    ],
    faq: [
      [
        "Can I receive both email and Phone Push?",
        "Yes. Email starts enabled on a new plan and remains independent of the PS5 Phone Push switch.",
      ],
      [
        "Does a faster stock check mean a faster banner?",
        "Your browser, network and device settings affect delivery. The stock check interval only describes how often we look for a change.",
      ],
    ],
    links: [
      ["My PS5 alerts", "/account/ps5#notifications"],
      ["How alerts work", helpRoot + "/how-alerts-work"],
      ["Stock checks", helpRoot + "/stock-checks"],
    ],
  },
  "stock-checks": {
    answer:
      "RestockWire checks monitored member listings " +
      fastChecks +
      ". Local checks have their own schedule. A short polling interval describes detection attempts. Retailer caches, confirmation and phone delivery all add time.",
    steps: [
      [
        "What the public page shows",
        "PS5 Live reads regular samples. Faster checks for a member’s selected editions and stores do not populate the public price history.",
      ],
      [
        "How we confirm a change",
        "When an eligible listing becomes available, we look for a matching follow-up. Conflicting evidence or a missing seller can suppress an alert.",
      ],
      [
        "Why the timestamp matters",
        "A retailer can return the same underlying stock record several times. An expired check no longer counts as current stock.",
      ],
    ],
    faq: [
      [
        "Can a brief restock be missed?",
        "Yes. A short offer may disappear between samples or before a second check confirms it.",
      ],
      [
        "Does a blank result mean sold out?",
        "No. A missing listing, a mismatched seller or an old check cannot establish current inventory.",
      ],
    ],
    links: [
      ["Restock history", historyRoot],
      ["Local inventory", localPath],
      ["Shipping checks", methodPath("shipping")],
    ],
  },
  "pickup-vs-in-store": {
    answer:
      "Pickup starts with an online order for a named store. A walk-in purchase starts at the store and can sell out before you arrive. RestockWire shows Target pickup and Costco warehouse stock separately so you can tell which action to take.",
    steps: [
      [
        "If Target shows pickup",
        "Choose the exact store, complete checkout and wait for a ready notification. A shipping-only listing does not prove you can collect it locally.",
      ],
      [
        "If Costco shows in-store stock",
        "Ask the warehouse to check the bundle by item number. Verify the price and whether units are available for sale before you leave.",
      ],
      [
        "When neither is confirmed",
        "Try a neighboring store with its own check or switch to a shipping listing. A store’s general pickup service says nothing about this model’s availability.",
      ],
    ],
    faq: [
      [
        "How far will a local watch search?",
        "Choose 10 or 25 miles from a US ZIP center and select up to three verified stores. Actual driving distance can be longer.",
      ],
      [
        "Can I reserve through RestockWire?",
        "No. Complete the purchase with the retailer. A watch or notification never holds a console.",
      ],
    ],
    links: [
      ["Target pickup instructions", pickupGuide],
      ["Find a local store", localPath],
      ["Costco bundle guide", helpRoot + "/bundles"],
    ],
  },
  "third-party-sellers": {
    answer:
      "The company delivering a PS5 may differ from the seller. On Amazon and Walmart, check the seller beside the featured offer and again in the cart. RestockWire records marketplace quotes separately and excludes third-party offers from retail alerts.",
    steps: [
      [
        "Read the seller first",
        "A delivery badge describes fulfillment. Check Sold by for the business responsible for the offer, especially when several merchants share one product page.",
      ],
      [
        "Compare the same edition",
        "Use the SKU, capacity and condition. Separate standalone consoles from packages with a second controller, games or other accessories.",
      ],
      [
        "Treat the featured offer as one view",
        "A marketplace quote can occupy the main buying area while other offers exist. The absence of a visible first-party offer does not prove a retailer has zero units.",
      ],
    ],
    faq: [
      [
        "Is a third-party listing always more expensive?",
        "No. Seller identity and price are separate checks. A low marketplace quote still fails the first-party seller requirement.",
      ],
      [
        "Where can I see observed prices?",
        "Open the retailer’s console page and look at its price history. A listed price alone does not indicate a completed sale.",
      ],
    ],
    links: [
      sellerGuide.walmart.source,
      ["Walmart PS5 offers", retailerPath("walmart")],
      ["Amazon PS5 offers", retailerPath("amazon")],
    ],
  },
  "disc-drive": {
    answer:
      "The PS5 Slim Disc 1 TB includes a disc drive. The Slim Digital 825 GB and PS5 Pro 2 TB ship without one. If you rely on physical games, compare the price of the complete setup before choosing a digital console.",
    steps: [
      [
        "For a shelf of physical games",
        "Disc costs $50 more than Digital at the US list prices. You can use compatible discs without separately sourcing a drive.",
      ],
      [
        "For a digital library",
        "Digital is the lowest-priced console here. Consider the 825 GB capacity and the size of the games you keep installed together.",
      ],
      [
        "For an upgrade",
        "The Pro has a 2 TB SSD. If you add a compatible drive, follow Sony’s setup instructions, including the internet connection needed for pairing.",
      ],
    ],
    faq: [
      [
        "Is the PS5 Pro a disc model?",
        "The standard Pro package is drive-free. A retailer may bundle a separate accessory, so check the contents.",
      ],
      [
        "Does the Digital watch track the 1 TB edition?",
        "No. The watch is for the 825 GB Slim Digital. Match the listing before comparing prices.",
      ],
    ],
    links: [
      ["Sony drive installation", driveGuide],
      ["Pro features", proGuide],
      ["Disc vs Digital", compareModels("disc", "digital")],
    ],
  },
  bundles: {
    answer:
      "In our December 25 US catalog check, each of the three Costco bundles was listed $50 above the comparable standalone PS5. The online catalog did not confirm checkout. Treat those amounts as dated comparisons and ask the warehouse for its current price.",
    steps: [
      [
        "Compare the contents",
        "Disc item 1792105 and Digital item 1791815 name a DualSense controller in the listing. Confirm the exact number included. Pro item 1793150 is a separate bundle.",
      ],
      [
        "Check your own warehouse",
        "Use the item number for the console you want. A product page can stay visible when a specific location has no available inventory.",
      ],
      [
        "Decide whether the extras matter",
        "Subtract the console-only price from the actual warehouse price. Compare that difference with what you would pay for the included extras separately.",
      ],
    ],
    faq: [
      [
        "Do you track Costco online checkout for consoles?",
        "This PS5 watch uses warehouse stock. A Costco catalog listing or online stock flag is insufficient to establish that you can place an order.",
      ],
      [
        "Does low stock guarantee a unit?",
        "No. It gives no precise count and there is no reservation. Call the specific warehouse before driving.",
      ],
    ],
    links: [
      ["Costco PS5 listings", retailerPath("costco")],
      ["Compare US prices", priceRoot],
      ["Warehouse stock", methodPath("in-store")],
    ],
  },
  membership: {
    answer:
      "In My PS5 alerts, open the plan section to upgrade, switch to Standard or cancel. Standard is $5 and Plus is $8 per month. Both renew automatically until canceled. Pausing notifications leaves billing active.",
    steps: [
      [
        "Upgrade now",
        "Choose verified local stores and review the charge. Plus starts after the prorated difference is paid. The next monthly price is $8.",
      ],
      [
        "Downgrade at renewal",
        "Keep at least one shipping retailer. You retain Plus through the current paid period. At renewal, Standard costs $5 and local checks stop. There is no immediate credit.",
      ],
      [
        "Stop the next payment",
        "Choose Cancel subscription and confirm. Check the end date in My alerts. Use Billing for invoices or card changes.",
      ],
    ],
    faq: [
      [
        "Does buying a console stop the subscription?",
        "No. RestockWire does not see your retailer order. Cancel when you no longer want alerts.",
      ],
      [
        "Are other RestockWire plans included?",
        "The PS5 subscription is separate. Changing it does not change your Pokémon plan.",
      ],
    ],
    links: [
      ["My PS5 alerts", "/account/ps5"],
      ["Compare plans", pricing],
      ["Refund policy", "/refunds"],
    ],
  },
};
export function guideForModel(model: Model) {
  return model === "pro" ? proGuide : consolePath(model);
}
