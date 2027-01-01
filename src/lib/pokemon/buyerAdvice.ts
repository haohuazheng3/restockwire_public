import { plans } from "./catalog";
import { type BuyerTopic, buyerUrl } from "./buying";
import { singleUpc, doubleUpc } from "./buyerData";
import { noticesPath } from "./events";
import { dispatchTiming, preorderTiming, storeChoice, walmartReleaseTiming } from "./guides";
import { localListing } from "./local";
import { available, help, matrix, planUrl, retailerHistory, shopUrl, timingPath } from "./pages";
import { priceGuide, priceGuidePath } from "./prices";
import { defaultLimitText } from "./priceLimits";
import { usd } from "./retailHistory";

const one = priceGuide(singleUpc);
const two = priceGuide(doubleUpc);
const etb = priceGuide("30th-celebration-elite-trainer-box");
const bundle = priceGuide("151-booster-bundle");
type Advice = {
  advice: [string, string][];
  faq: { q: string; a: string }[];
  next: [string, string][];
};
export const buyerAdvice: Record<BuyerTopic, Advice> = {
  "at-msrp": {
    advice: [
      [
        "Match the package",
        `A standard 30th Celebration Elite Trainer Box (ETB) is ${usd(etb.cents)} at US MSRP. A retailer-exclusive edition or a multipack needs its own comparison.`,
      ],
      [
        "Check who sells it",
        "Look for Walmart or Amazon on the seller line for their own offers. A lower marketplace quote can still come from someone else.",
      ],
      [
        "Use a firm limit",
        "New watches normally allow " + defaultLimitText + " MSRP. Choose MSRP for the suggested price, or use the price button on the exact item. Verify the amount in step 2.",
      ],
    ],
    faq: [
      {
        q: "Why is an in-stock box missing here?",
        a: "A box must have both a confirmed online price and an exact US MSRP. Costco’s stock-only checks and tins with different pack counts are excluded.",
      },
      {
        q: "Can a price alert work while a box stays in stock?",
        a: "Yes. After a confirmed higher price, two matching checks at or below your limit can trigger a price alert. Adding an already eligible product doesn’t send an immediate alert.",
      },
      {
        q: "What if the cart total is higher?",
        a: "The limit covers the item before tax and shipping. Recheck the seller, quantity and delivery charges before placing the order.",
      },
    ],
    next: [
      [priceGuidePath, "US MSRP by edition"],
      [help + "/avoid-marketplace-sellers", "Identify a reseller"],
      [buyerUrl("under-60"), "Gifts under $60"],
    ],
  },
  "under-60": {
    advice: [
      [
        "Buying a gift this weekend?",
        "Set the recipient’s ZIP at the retailer first. Keep only offers with a delivery date you can use. The stock check does not verify arrival.",
      ],
      [
        "Compare what’s in the box",
        `A Pokémon 151 Booster Bundle has six packs at ${usd(bundle.cents)} MSRP. A standard 30th Celebration ETB at ${usd(etb.cents)} also includes play accessories. Compare the exact expansion before swapping gifts.`,
      ],
      [
        "Leave room for checkout costs",
        "For a strict $60 total, subtract shipping and estimated tax before setting your item limit. The cheapest shipping offer may still be well above MSRP.",
      ],
    ],
    faq: [
      {
        q: "Will an alert get a gift here sooner?",
        a: "No. If a retailer already offers a suitable delivery date and price, order there. A new watch can only help with a later change.",
      },
      {
        q: "Can I track a single box below $60?",
        a: "Yes. Open its product page and set a custom dollar limit in step 2. A $59.99 item limit excludes a $60 listing before tax and shipping.",
      },
      {
        q: "Can I use a warehouse as a backup?",
        a: `Check the exact Costco item first. RestockWire has local readings for item ${localListing.sku} only, with no live price. Call before making a special trip.`,
      },
    ],
    next: [
      [buyerUrl("at-msrp"), "See only offers at MSRP"],
      [available, "All shipping offers"],
      [priceGuidePath, "Compare package prices"],
    ],
  },
  "costco-restock-alerts": {
    advice: [
      [
        "For delivery",
        "Watch the item number for the entire Costco bundle. An online restock alert means we confirmed ordering availability. Sign in at Costco to check membership, delivery ZIP and price.",
      ],
      [
        "For a nearby warehouse",
        `Choose In store and enter a ZIP for item ${localListing.sku}. Tick ${storeChoice}. Warehouse checks run through the day and may lag the shelf. Call before driving.`,
      ],
      [
        "For a waiting room",
        "Keep Queues selected. RestockWire needs a verified waiting room tied to your item. Open the Costco link yourself and follow the instructions. A place in line does not hold a box.",
      ],
    ],
    faq: [
      {
        q: "Can I get advance notice of a Costco queue?",
        a: "There is no guaranteed lead time. A general queue signal never triggers an alert. A verified room may already be open when the message arrives.",
      },
      {
        q: "Should I wait for shipping or drive?",
        a: "If you need delivery, wait for an online offer. If you can drive, check the local timestamp and call first. Online availability does not reserve a warehouse purchase.",
      },
      {
        q: "Can I exclude Costco in-store alerts?",
        a: "Yes. Leave In store off and keep Shipping on. You can change alert types later in My alerts.",
      },
    ],
    next: [
      [retailerHistory("costco"), "Past Costco drops"],
      [help + "/costco-before-you-drive", "Before you drive"],
      [buyerUrl("30th-celebration-upc-price"), "Day + Night bundle prices"],
    ],
  },
  "walmart-drawings": {
    advice: [
      [
        "Before entry opens",
        "Sign in to Walmart. Check the box, item number, quantity and total. A scheduled entry period is a reminder to return, not a submitted entry.",
      ],
      [
        "While the drawing is open",
        "Use Walmart’s drawing page. Verify your payment method and shipping address, then submit your entry and look for confirmation. RestockWire never enters for you.",
      ],
      [
        "After entry closes",
        "Walmart selects entries at random. If selected, Walmart automatically places the order using the details you submitted. Check your Walmart order status before buying another copy.",
      ],
    ],
    faq: [
      {
        q: "What does it cost to enter?",
        a: "Walmart says entry is free. A selected order can include the item price, tax and delivery fees. Review the total and any payment hold before submitting.",
      },
      { q: "How often does RestockWire check?", a: walmartReleaseTiming },
      {
        q: "Is a drawing the same as a queue?",
        a: "No. A drawing accepts entries during a window. A queue requires you to follow the retailer’s sale instructions and does not guarantee stock.",
      },
    ],
    next: [
      [noticesPath, "All release notices"],
      [retailerHistory("walmart"), "Walmart shipping history"],
      [help + "/avoid-marketplace-sellers", "Verify a Walmart offer"],
    ],
  },
  preorders: {
    advice: [
      [
        "Start with the release date",
        "Use the Pokémon product schedule to match the set and package. Different formats from one expansion can launch on different days.",
      ],
      [
        "Check the ordering option",
        "Look for a preorder on the exact product at Walmart or Amazon. A countdown, marketplace listing or “coming soon” label is not enough.",
      ],
      [
        "Choose which alerts to keep",
        "Select Preorders in step 2. Keep Online shipping too if you want a second chance after release. A Walmart drawing needs Drawings selected separately.",
      ],
    ],
    faq: [
      {
        q: "How often are preorders checked?",
        a: preorderTiming,
      },
      {
        q: "How early should I start watching a preorder?",
        a: "Watch the exact SKU before the published release date. We do not infer a preorder hour from launch day or a shipping estimate.",
      },
      {
        q: "Does an Amazon invitation let me preorder?",
        a: "A request for an invitation is a separate step. Check the actual order button and seller before committing.",
      },
    ],
    next: [
      [noticesPath, "Upcoming and past notices"],
      [buyerUrl("walmart-drawings"), "Walmart drawing entry"],
      [shopUrl("amazon"), "Amazon stock"],
    ],
  },
  "30th-celebration-upc-price": {
    advice: [
      [
        "If you want one design",
        "Confirm Day or Night in your cart. A retailer may assign the style. A listing for one collection does not promise both artworks.",
      ],
      [
        "If you want both designs",
        `Match Costco item 2007501. Its ${usd(two.cents)} reference covers two collections. Check membership and today’s total before comparing it with two singles.`,
      ],
      [
        "If an offer looks expensive",
        `Use ${usd(one.cents)} as the single-box reference. Check the featured seller and product number. A third-party quote tells you what a seller asks, not the price a buyer paid.`,
      ],
    ],
    faq: [
      {
        q: "Is the two-pack price a manufacturer’s MSRP?",
        a: "No. It is a historical Costco listing for both designs. RestockWire can monitor Costco orderability but cannot apply a live price cap there.",
      },
      {
        q: "Does one watch cover both listings?",
        a: "No. The single Ultra-Premium Collection and the Costco two-pack are separate products. Each uses one slot across its supported retailers.",
      },
    ],
    next: [
      [buyerUrl("at-msrp"), "All products at MSRP"],
      [retailerHistory("costco"), "Costco history"],
      [priceGuidePath, "Price sources"],
    ],
  },
  "restock-alerts-vs-discord": {
    advice: [
      [
        "For local shelf reports",
        "A local collecting group can tell you about an aisle, a line or purchase limits. Ask for the warehouse, time and item number before you travel.",
      ],
      [
        "For a specific online box",
        "Choose a watch when you want a particular package at a particular price. Turn off any retailers you skip. For shipping alerts only, keep Shipping on and turn off every other alert type, including In store.",
      ],
      [
        "For occasional purchases",
        "Browse recent stock checks and history free without an account. If the box is already at your price, check out with the retailer. A subscription is useful when you need someone to keep checking.",
      ],
    ],
    faq: [
      {
        q: "Do I need Discord, X or a native app?",
        a: "No. Email is on by default after payment. For Phone Push on an iPhone, add RestockWire to your Home Screen and enable notifications in My alerts.",
      },
      { q: "Which one is faster?", a: "Community posting times depend on the group. " + dispatchTiming },
      {
        q: "Does one product at multiple stores cost extra?",
        a: `No. The $${plans[0].usd} monthly plan covers up to ${plans[0].limit} products. Each one includes its supported retailers without an extra fee.`,
      },
    ],
    next: [
      [timingPath, "Check times by store"],
      [help + "/notifications", "Set up Phone Push"],
      [planUrl(plans[0].limit), "Entry plan"],
      [matrix, "Check my product"],
    ],
  },
};
