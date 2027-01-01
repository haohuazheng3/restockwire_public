// Each route answers a different buying decision. Existing setup and
// reference pages keep their original URLs.
export const buyingPath = "/pokemon/us/buying-guide";
export const buyerGuides = [
  {
    id: "at-msrp",
    short: "At or below MSRP",
    icon: "tag",
    title: "Which Pokémon cards are in stock at MSRP?",
    description:
      "Compare US shipping offers with the suggested price of each sealed Pokémon product. Check the seller, see the difference and set an alert at MSRP.",
    keywords: "buy at retail scalpers ETB retail price in stock under MSRP",
  },
  {
    id: "under-60",
    short: "Gifts under $60",
    icon: "shop",
    title: "Where can I buy sealed Pokémon cards under $60?",
    description:
      "Find Pokémon gifts with confirmed US shipping offers below $60. Compare Elite Trainer Boxes, tins and bundles and check delivery before a weekend deadline.",
    keywords: "gift weekend budget cheap sealed box under 60 dollars",
  },
  {
    id: "costco-restock-alerts",
    short: "Costco restock alerts",
    icon: "pin",
    title: "How do I catch a Costco Pokémon restock?",
    description:
      "Check Costco Pokémon bundles by item number. Compare online shipping, verified waiting rooms and local warehouse alerts before you shop or drive.",
    keywords: "Costco drop waiting room alerts online in warehouse queue nearby ZIP",
  },
  {
    id: "walmart-drawings",
    short: "Walmart drawings",
    icon: "time",
    title: "When do Walmart Pokémon drawings open?",
    description:
      "Check upcoming Walmart Pokémon drawing windows in Eastern time, learn how to enter and see what happens when Walmart selects your entry.",
    keywords: "raffle Walmart sign up enter draw opening queue",
  },
  {
    id: "preorders",
    short: "Preorders",
    icon: "bell",
    title: "How can I find Pokémon card preorders early?",
    description:
      "Check Pokémon TCG preorder offers before release day. Compare an active order, a drawing and a release announcement at US stores, then choose what to watch.",
    keywords: "pre order release calendar Amazon Walmart upcoming drops",
  },
  {
    id: "30th-celebration-upc-price",
    short: "30th UPC prices",
    icon: "cards",
    title: "What is the Pokémon 30th Celebration UPC worth at retail?",
    description:
      "Compare one Day or Night Ultra-Premium Collection with Costco’s two-pack. Check US MSRP, price per box, shipping offers and past seller prices.",
    keywords: "30th anniversary ultra premium collection MSRP fair price Costco day night",
  },
  {
    id: "restock-alerts-vs-discord",
    short: "Phone alerts or Discord?",
    icon: "phone",
    title: "Pokémon restock alerts or Discord?",
    description:
      "Compare community reports with automatic Pokémon card alerts. See which stock you can check free, when price limits help and how to get alerts without X.",
    keywords: "alternative no Discord social media twitter X alerts email push tracker",
  },
] as const;
export type BuyerGuide = (typeof buyerGuides)[number];
export type BuyerTopic = BuyerGuide["id"];
export const buyerUrl = (id: BuyerTopic) => buyingPath + "/" + id;
export const buyerLink = (id: BuyerTopic) => buyerGuides.find((g) => g.id === id)!;
