import { amazonDiscoveryMs, costcoOnlineMs, costcoQueueMs, costcoWarehouseSweepMs, normalMs, stockCadence, watchedMs } from "./cadence";
import { monitoredShops, retailers, type Retailer } from "./catalog";
import { maxRadius, maxStores } from "./local";
import { defaultLimitText } from "./priceLimits";
import { publicDelayMs } from "./publicCycle";

const list = new Intl.ListFormat("en-US");
export const coverage =
  "We monitor selected US listings at " + list.format(monitoredShops.map((s) => retailers[s])) +
  ". Check the retailer list for your exact edition.";

export const paidSecondsFor = (store: Retailer) => stockCadence(store).watchedMs / 1000;
export const costcoOnlineSeconds = costcoOnlineMs / 1000;
export const costcoQueueSeconds = costcoQueueMs / 1000;
export const costcoWarehouseMinutes = costcoWarehouseSweepMs / 60_000;
export const publicSeconds = normalMs / 1000;
// One statement of speed for every page and screen: the fastest paid interval. The interval of each retailer and
// route is not published (the owner, 2026-12-30).
export const fastSeconds = watchedMs / 1000;
export const fastChecksTag = `Checks as fast as ${fastSeconds}s`;
export const fastChecks = `as fast as every ${fastSeconds} seconds`;
export const publicDelayMinutes = publicDelayMs / 60_000;
export const publicDelayLabel = `${publicDelayMinutes}+ min delay`;
export const publicDelayNotice = `Public stock, prices, release notices and history are delayed by at least ${publicDelayMinutes} minutes. Member alerts skip this delay.`;
export const amazonOtherSeconds = amazonDiscoveryMs / 1000;
export const amazonChecks = "Amazon · Featured offer and other sellers";
export const amazonTiming = "With or without subscribers, we check Amazon’s featured offer and other sellers, and recheck a qualifying offer before alerting.";
export const preorderTiming = "We check for preorders around the clock.";
// The one line every plan surface prints. No retailer has its own figure here.
export const planTargets = `Stock checks ${fastChecks}`;
const publicTarget = `Public stock pages and Pokémon Live refresh every ${publicSeconds} seconds. ${publicDelayNotice}`;
export const costcoTiming = `When active, RestockWire checks each Costco item online on a fixed schedule, with or without subscribers. ${publicTarget}`;
const checkTargets =
  `On all paid plans, RestockWire checks saved Pokémon products ${fastChecks}. Costco keeps its schedule even without subscribers. ${amazonTiming} ${publicTarget}`;
export const dispatchTiming =
  "After two consecutive checks confirm a qualifying restock, we immediately start sending the alerts you enabled. Phone Push and email delivery times vary.";
export const timing =
  checkTargets + " " + dispatchTiming;
// Nearby alerts start from a ZIP. The member then ticks warehouses in range.
export const storeChoice = "up to " + maxStores + " warehouses within " + maxRadius + " miles";
export const alertFeatures = "New Pokémon plans start with restock emails on. Manage email, Phone Push and release alerts in My alerts. Online alerts link to the retailer. Costco has no price filter. For nearby Costco alerts on item 2007495, enter a ZIP and tick " + storeChoice + ". Elsewhere, choose your maximum price or use US MSRP where available. We also alert you when an in-stock offer drops from above your limit to your limit or less on two matching checks.";
export const timingFaq = { q: "How often does RestockWire check Pokémon stock?", a: timing };
export const walmartReleaseTiming =
  "We check Walmart through the day, with extra checks near a scheduled start.";
export const deliveryFaq = {
  q: "Does the check interval guarantee when my alert arrives?",
  a: "No. “Instant” means we start sending as soon as a restock is confirmed. Retailer response times, your network and device settings affect when you receive it.",
};
export function listingTimingFaq(subject: string, stores: readonly Retailer[]) {
  // A Walmart page asks about the product. No figure is tied to one retailer.
  const about = stores.length && stores.every((s) => s === "walmart") ? subject.replace(/ at Walmart$/, "") : subject;
  const q = `How often does RestockWire check ${about}?`;
  if (!stores.length) return { q, a: `${subject} requires a manual check. No plan includes automatic stock checks or restock alerts for this combination.` };
  if (stores.every((s) => s === "costco")) return { q, a: `${costcoTiming} We recheck a return to stock after 1–2 seconds before alerting. Only a confirmed reading triggers an alert.` };
  const other = stores.filter(s => s !== "amazon");
  const targets = other.length ? `On a paid plan, RestockWire checks saved products ${fastChecks}.` : "";
  return { q, a: [targets, stores.includes("amazon") && amazonTiming, publicTarget, dispatchTiming].filter(Boolean).join(" ") };
}
export const policies = {
  target:
    "Target shipping determines online availability. A pickup date or a nearby store with stock does not qualify. Check the TCIN and shipping option for your ZIP code.",
  walmart:
    "A Walmart page can show another seller’s offer. Check the seller before you buy.",
  amazon:
    "We check the featured offer and Other Sellers for new items sold by Amazon.com. Restock alerts require two checks confirming the same price and a buyable offer.",
  costco:
    "Online alerts cover all five bundles. Enter a ZIP for nearby warehouse alerts on item 2007495. Queue alerts require a verified waiting room for the exact item. Check price and membership at Costco.",
};
export const helpTopics = [
  {
    slug: "getting-started",
    title: "How to set up Pokémon card restock alerts",
    short: "Set up alerts",
    answer: "Pick products, set a price limit and choose a monthly plan. Then verify your email and pay. RestockWire starts sending restock emails after payment. Manage notifications in My alerts.",
    steps: [
      [
        "Pick the exact products",
        "Choose one package, mix products across series or add a group together. You can filter by series without selecting all its products. One ETB across four monitored retailers uses one slot.",
      ],
      [
        "Choose in-store stock and a price limit",
        "Every retailer and online alert type starts on. You can change them in My alerts. For in-store alerts on Costco item 2007495, enter a ZIP or use Near me, then tick " + storeChoice + ". New limits default to " + defaultLimitText + " US MSRP where available, before tax and shipping. Costco has no price filter.",
      ],
      [
        "Pick a plan and sign in",
        "Choose enough slots for your picks. Enter the six-digit code sent to your email, then confirm payment on Stripe. Your selections stay in My alerts if you leave before paying.",
      ],
    ],
    q: "Will I get a message for a product that is already available?",
    a: "Saving a product does not send an immediate restock alert. Open its retailer link to check the current offer.",
  },
  {
    slug: "coverage",
    title: "Which US retailers do Pokémon alerts cover?",
    short: "Retailers and sellers",
    answer: coverage,
    steps: [
      [
        "Read the coverage table",
        "Each product has one page for each retailer. A monitored listing has an item identifier and a check status. A manual guide provides a way to investigate an edition without automatic alerts.",
      ],
      [
        "Confirm the seller",
        "A third party can take over a retailer’s featured offer without changing the URL. Marketplace-only offers do not count as a direct retail restock.",
      ],
      [
        "Verify delivery",
        "These checks cover US online listings. Enter your delivery ZIP code on the retailer site to confirm shipping. They do not show shelf stock at a nearby branch.",
      ],
    ],
    q: "Do I need a separate watch for each retailer?",
    a: "No. All monitored retailers for a product are on by default. Turn off retailers in step 2 or My alerts. Keep at least one retailer per product.",
  },
  {
    slug: "stock-status",
    title: "How do I tell if a Pokémon restock is real?",
    short: "Read stock labels",
    answer:
      "Check the item number, seller, shipping option and time. RestockWire needs two matching checks before sending a restock alert. A product page or price alone doesn’t confirm stock.",
    steps: [
      [
        "In stock online",
        "We confirmed an eligible offer for shipping. Check the seller again in your cart. Set your ZIP and verify a delivery date before buying. A restock alert never reserves a box.",
      ],
      [
        "Out of stock online",
        "A monitored listing has reported no eligible online stock. The retailer may still show a store pickup option or offers from other sellers.",
      ],
      [
        "Invitation, third party or stores only",
        "These labels describe a buying restriction we actually saw. A missing featured offer means the listing showed no normal offer in that position.",
      ],
      [
        "Tracking",
        "The listing is on the watch list and the page makes no claim about its stock. A listing shown without a check time carries its last confirmed state. In-stock readings are never carried over. A manual guide has no live check. Follow the retailer link to check directly.",
      ],
    ],
    q: "Why can the store disagree with RestockWire?",
    a: `Public results are at least ${publicDelayMinutes} minutes old. Stock may have sold out or changed for your address, account, membership or selected seller.`,
  },
  {
    slug: "timing",
    title: "Pokémon alerts and stock check intervals by retailer",
    short: "Stock checks and alert speed",
    answer: checkTargets,
    steps: [
      [
        "Which listings get faster checks?",
        "Faster checks apply to saved products at enabled retailers while your plan is active. Manual guides have no automatic checks. Release alerts follow separate schedules.",
      ],
      [
        "Does a plan change Costco checks?",
        `No. When active, Costco checks run on a fixed schedule for each online item and for each warehouse for item 2007495. We also check for queue signals. Store alerts need a ZIP and two matching availability checks. Queue alerts need a waiting room verified for the item.`,
      ],
      [
        "How often do you check Walmart?",
        walmartReleaseTiming,
      ],
      [
        "What counts as a confirmed restock?",
        "We require two consecutive online stock checks with matching prices where available. We recheck the offer and your limits before sending. A first reading alone never triggers a restock alert.",
      ],
      [
        "Can I get repeated alerts for the same offer?",
        "We limit restock and price alerts for each retailer listing to one per 30 minutes and three in 24 hours. A quick second restock may be skipped.",
      ],
      [
        "What does “Last check” mean?",
        "It shows when we checked the retailer, before the public delay. Stock and prices may have changed since then. A listing shown without a check time carries its last confirmed state.",
      ],
    ],
    q: "Do higher-priced plans check faster?",
    a: `No. All paid Pokémon plans share the same check targets for each retailer. Higher tiers let you save more products.`,
  },
  {
    slug: "notifications",
    title: "Pokémon alerts without Discord · Phone Push and email",
    short: "Set up notifications",
    answer:
      "After payment, open Notifications in My alerts. New plans start with restock emails on. Choose Setup next to Phone Push for device instructions. No Discord account is needed.",
    steps: [
      [
        "iPhone and iPad",
        "In Safari, tap Share (sometimes under More), then Add to Home Screen. Leave Open as Web App on if shown. Tap Add, open RestockWire from its icon and sign in. Under Pokémon, enable Phone Push and choose Allow. Requires iOS or iPadOS 16.4 or later.",
      ],
      [
        "Android and desktop",
        "Choose Setup. Confirm Install if offered, or follow the illustrated steps. Allow notifications in your browser. On supported browsers you can also enable Phone Push without installing.",
      ],
      [
        "Email alerts",
        "In My alerts, use the Email alerts switch to turn restock emails on or off. Choose Send test email to check your inbox. This setting is separate from iPhone pickup emails.",
      ],
      [
        "If nothing arrives",
        "Check the saved list and active plan, then send a test from your device settings. Check Focus or Do Not Disturb. Switching off a shared device can silence iPhone pickup alerts there too.",
      ],
    ],
    q: "Does disabling notifications cancel the plan?",
    a: "No. Manage renewal separately in your Pokémon account. Removing a device or clearing your watch list does not stop billing.",
  },
  {
    slug: "are-paid-alerts-worth-it",
    title: "Are paid Pokémon restock alerts worth $5 a month?",
    short: "Is a plan worth it?",
    answer: "Start with the public stock page if you can already order the box at your price. A $5 monthly plan makes sense when you want RestockWire to keep checking up to five hard-to-find products and send Phone Push or email while you’re away.",
    steps: [
      ["Count packages, not stores", "A 30th Celebration Elite Trainer Box at four supported retailers uses one slot. Add the Booster Bundle and you’ve used two. You can swap your picks during the month."],
      ["Check the reason you missed out", "If a marketplace seller keeps taking over a listing, use a direct retail watch and set a price limit. Costco warehouse alerts cover item 2007495 only. No subscription can guarantee a queue spot."],
      ["Choose the smallest plan that fits", "Five products cost $5 per month, ten cost $10 and twenty cost $20. Each plan includes all monitored retailers for your products. Paying more increases capacity. Check speed stays the same."],
    ],
    q: "What happens if a product sells out before I open a push?",
    a: "The retailer controls checkout. Keep the watch active for a later return. An alert never reserves an item and there may be no further drop during your billing month.",
  },
  {
    slug: "msrp-alerts",
    title: "How do I get Pokémon ETB alerts at MSRP?",
    short: "MSRP and price limits",
    answer: "Choose your exact Elite Trainer Box in the US price guide and tap Set price alert. RestockWire fills in that edition’s US MSRP. Review the dollar limit in step 2, then choose a plan and verify your email.",
    steps: [
      ["Match the box", "The standard 30th Celebration Elite Trainer Box has a $49.99 US MSRP. A two-pack with Booster Bundles is a different product. Costco bundles have stock-only alerts."],
      ["Decide your maximum", "A $49.99 cap includes a confirmed $49.99 offer and excludes $50.00. Tax and shipping come later. A store can charge more than the suggested price."],
      ["Keep a limit on a live offer", "If a qualifying offer is already above your cap, leave your watch active. Two matching checks at or below your cap after a confirmed higher price can trigger a price alert even without a stock change."],
    ],
    q: "Does a missing price pass my limit?",
    a: "No. We wait for a confirmed item price. Review the total again at checkout, especially if the seller has changed.",
  },
  {
    slug: "avoid-marketplace-sellers",
    title: "How do I avoid third-party Pokémon sellers on Walmart and Amazon?",
    short: "Direct sellers only",
    answer: "Read the seller line before paying. A listing can keep the same item number while a different merchant takes over. RestockWire excludes marketplace-only offers from direct retail restock alerts.",
    steps: [
      ["Walmart · check who sells it", "Look for Walmart in the seller line. Walmart may ship another seller’s order. A drawing or queue notice alone doesn’t confirm stock."],
      ["Amazon · check Other Sellers", "If a reseller appears first, open Other Sellers and look for a new item marked “Sold by Amazon.com”. Shipping by Amazon alone doesn’t qualify."],
      ["Set a separate price limit", "A direct seller can still charge above MSRP. Add a maximum item price to the watch, then review the exact edition, seller and delivered total in your cart."],
    ],
    q: "Why does the store show a Buy button when the tracker has no offer?",
    a: "The button may point to another merchant or a different package. Compare the ASIN or Walmart item number with the number on the tracked product page.",
  },
  {
    slug: "costco-before-you-drive",
    title: "How can I check Costco Pokémon stock before driving there?",
    short: "Before a Costco trip",
    answer: "Search the warehouse finder by city or warehouse number. Local reports cover Ascended Heroes Mini Tins, item 2007495. For the other four bundles, use the warehouse contact link and ask about the exact item number before leaving.",
    steps: [
      ["Read the local time stamp", "RestockWire checks each warehouse through the day. Reports can lag. Low stock gives no count, so call first if the drive is long."],
      ["Compare another location", "Nearby locations can show different results. A location without a dated reading leaves availability open. Neither a warehouse listing nor an online order reserves a box for pickup."],
      ["If you want delivery", "Use the Online delivery view. All five bundles have US online checks. Verify your ZIP at Costco. A waiting room can appear before checkout and does not guarantee a purchase."],
    ],
    q: "Will I get a push if my warehouse restocks?",
    a: "For Ascended Heroes item 2007495, select In store, enter a ZIP and turn on Phone Push in My alerts. We check participating warehouses through the day. Call before driving. Local reports are free to view.",
  },
  {
    slug: "manage-membership",
    title: "Change or cancel a Pokémon membership",
    short: "Billing and cancellation",
    answer:
      "Open My alerts to change your Pokémon plan, review invoices or stop renewal.",
    steps: [
      [
        "Upgrade now",
        "Save any list changes first. If a downgrade is scheduled, use Keep plan before upgrading. Choose a larger plan and review the confirmation. Stripe bills the prorated difference for the rest of your current period.",
      ],
      [
        "Downgrade at renewal",
        "Review which products will stay active. At renewal only the first saved products up to the new limit remain active. Update your list before renewal to keep the ones you need.",
      ],
      [
        "Cancel or resume",
        "Confirm cancellation to stop the next renewal. Access continues until the end of the paid term. You can resume renewal before that date. Check the displayed account status after each change.",
      ],
    ],
    q: "Does an empty watch list stop payments?",
    a: "No. Removing your products pauses alerts. Use Cancel Pokémon plan and confirm to stop renewal.",
  },
  {
    slug: "refunds",
    title: "How to request a Pokémon alert refund",
    short: "Refund requests",
    answer:
      "RestockWire’s refund policy allows a full refund if you ask within seven days of payment and no real restock alert was sent after that payment.",
    steps: [
      [
        "Check the payment",
        "Open Billing and invoices under My alerts and find the payment date. The seven days run from the time of the charge.",
      ],
      [
        "Review notifications",
        "Test notifications and previews do not count as real restock alerts. If you also have a pickup subscription, identify the Pokémon charge in your request.",
      ],
      [
        "Request a review",
        "Email contact@restockwire.com from the account address with Refund in the subject. A full refund ends the plan immediately. See the full refund policy for processing times and terms.",
      ],
    ],
    q: "Does canceling automatically issue a refund?",
    a: "No. Cancellation stops renewal. Submit a separate refund request if the payment qualifies.",
  },
] as const;
