import type { Listing, Retailer } from "./catalog";

type Answer = { q: string; a: string };
type Edition = {
  comparison: Answer;
  stores: Partial<Record<Retailer, (sku: string) => Answer>>;
};

// Keep edition guidance separate from the live seller, price and availability fields.
const questions: Record<string, Edition> = {
  "30th-celebration-ultra-premium-collection": {
    comparison: {
      q: "Do I need two alerts for the Day and Night boxes?",
      a: "One watch covers both designs. At Target you can choose Day or Night. The Costco two-pack has its own watch and price limit.",
    },
    stores: {
      target: () => ({
        q: "How do I tell the two Target editions apart?",
        a: "Day features Espeon ex (TCIN 1012850570). Night features Umbreon ex (TCIN 1012850572). Each listing has its own shipping status and purchase link.",
      }),
    },
  },
  "perfect-order-elite-trainer-box-and-booster-bundle-2-pack": {
    comparison: {
      q: "How many Perfect Order booster packs does Costco’s two-pack include?",
      a: "Each set pairs a nine-pack Elite Trainer Box with a six-pack Booster Bundle. Both sets together contain 30 Mega Evolution—Perfect Order packs.",
    },
    stores: {
      costco: (sku) => ({
        q: "Which Perfect Order price does the Costco reference cover?",
        a: "The reference covers item " + sku + ", two ETBs and two Booster Bundles. Warehouse alerts do not cover this bundle.",
      }),
    },
  },
  "ascended-heroes-5-mini-tins-and-5-promo-cards-2-pack": {
    comparison: {
      q: "Does the Ascended Heroes two-pack contain five or ten Mini Tins?",
      a: "The online bundle includes two sets of five Mini Tins. With two boosters per tin, that gives you 20 packs plus ten promo cards.",
    },
    stores: {
      costco: (sku) => ({
        q: "Will finding one five-tin set in a Costco warehouse trigger my alert?",
        a: "Only a confirmed return for Costco item " + sku + " at one of your saved warehouses can trigger an in-store alert. A shelf sighting or an online restock alone won’t trigger it. Confirm the pack count at the warehouse.",
      }),
    },
  },
  "30th-celebration-mew-and-mewtwo-figure-collection-2-pack": {
    comparison: {
      q: "Can I get both 30th Celebration figures with one alert?",
      a: "The Costco two-pack pairs Mew with Mewtwo and uses one watch. Choose the individual Figure Collections if you want to track each character separately.",
    },
    stores: {
      costco: (sku) => ({
        q: "Does a waiting room confirm that Costco has the Mew and Mewtwo bundle in stock?",
        a: "No. A queue can open before orders start. A restock alert requires a confirmed online offer for item " + sku + ", which includes both figures.",
      }),
    },
  },
  "30th-celebration-binder-collection": {
    comparison: {
      q: "How does the 30th Celebration Binder Collection differ from the Booster Bundle?",
      a: "The Binder Collection includes five packs and a nine-pocket binder. The Booster Bundle contains six packs. Choose the Binder Collection if you want the album.",
    },
    stores: {
      target: (sku) => ({
        q: "Which Target listing includes the anniversary binder and cards?",
        a: "TCIN " + sku + " is the sealed five-pack Binder Collection. Check for the nine-pocket binder and UPC 196214158672 before choosing shipping.",
      }),
      amazon: (sku) => ({
        q: "Does an empty anniversary binder qualify for a restock alert?",
        a: "No. We check ASIN " + sku + " for the new, sealed collection sold by Amazon. A loose binder or a reseller offer does not qualify.",
      }),
      walmart: (sku) => ({
        q: "Why might Walmart show a price for the binder without a restock alert?",
        a: "Item " + sku + " can show a marketplace seller. Check the seller of the five-pack collection. Only a qualifying offer from Walmart counts.",
      }),
    },
  },
  "phantasmal-flames-booster-bundle": {
    comparison: {
      q: "How many Phantasmal Flames packs are in the Booster Bundle and the ETB?",
      a: "The Booster Bundle contains six packs. The standard Elite Trainer Box contains nine packs, a Charcadet promo and sleeves. They have separate stock alerts.",
    },
    stores: {
      target: (sku) => ({
        q: "Which Target number identifies one Phantasmal Flames Booster Bundle?",
        a: "TCIN " + sku + " covers one six-pack box. Check UPC 196214143371 when comparing it with a display of multiple boxes.",
      }),
      amazon: (sku) => ({
        q: "Does the six-pack Amazon offer include six bundles?",
        a: "ASIN " + sku + " covers one bundle containing six booster packs. The alert limit applies to the complete box.",
      }),
      walmart: (sku) => ({
        q: "Can I track a single Phantasmal Flames bundle at Walmart?",
        a: "Yes. Item " + sku + " is one sealed box. The watch covers that box and excludes third-party listings and multi-box displays.",
      }),
    },
  },
  "white-flare-elite-trainer-box": {
    comparison: {
      q: "Which White Flare ETB does this alert track?",
      a: "It covers the standard US box with nine White Flare packs and the Tornadus promo. Pokémon Center editions, Black Bolt boxes and two-box sets are excluded.",
    },
    stores: {
      target: (sku) => ({
        q: "How can I identify the standard White Flare ETB at Target?",
        a: "Match TCIN " + sku + " and UPC 196214113619. The box contains nine packs, the Tornadus promo and 65 sleeves.",
      }),
      amazon: (sku) => ({
        q: "Does the White Flare Amazon alert include Black Bolt?",
        a: "No. ASIN " + sku + " is the single White Flare ETB. We check the new Amazon offer for the nine-pack box.",
      }),
      walmart: (sku) => ({
        q: "Does a White Flare reseller offer on Walmart trigger this alert?",
        a: "No. Only Walmart’s own offer on the standard ETB, item " + sku + ", counts. A third-party price can appear on the same page.",
      }),
    },
  },
  "ascended-heroes-premium-poster-collection": {
    comparison: {
      q: "Do Mega Lucario and Mega Gardevoir use two alert slots?",
      a: "One Ascended Heroes Premium Poster Collection watch covers both designs. Target lists each design separately. Check the style selector at other stores before buying.",
    },
    stores: {
      target: () => ({
        q: "Can I choose the poster design at Target?",
        a: "Use TCIN 95093981 for Mega Lucario or 95093982 for Mega Gardevoir. Each has its own stock, price and purchase link. One watch checks both.",
      }),
      amazon: (sku) => ({
        q: "Does the Amazon poster listing guarantee a particular promo?",
        a: "The watch follows ASIN " + sku + " for one ten-pack collection. Check the selected design before ordering if you need a specific promo.",
      }),
      walmart: (sku) => ({
        q: "Can I pick Mega Gardevoir or Mega Lucario at Walmart?",
        a: "Item " + sku + " lists a randomly selected collection. One order includes one design. Target has a separate listing for each character.",
      }),
    },
  },
  "30th-celebration-ex-box": {
    comparison: {
      q: "Do Sylveon ex and Greninja ex use two alert slots?",
      a: "One 30th Celebration ex Box watch covers both designs. Target lists each design separately. Check which design another store ships before paying.",
    },
    stores: {
      target: () => ({
        q: "Can I choose the ex Box design at Target?",
        a: "Use TCIN 1010892068 for Sylveon ex or 1010892065 for Greninja ex. Each has its own stock, price and purchase link. One watch checks both.",
      }),
    },
  },
  "ascended-heroes-ex-box": {
    comparison: {
      q: "Do the three Ascended Heroes ex Boxes use three alert slots?",
      a: "One watch covers Mega Meganium ex, Mega Feraligatr ex and Mega Emboar ex. Target lists each box separately. Amazon ships one of the three.",
    },
    stores: {
      target: () => ({
        q: "Can I choose the Pokémon at Target?",
        a: "Use TCIN 95163305 for Mega Meganium ex, 95163306 for Mega Feraligatr ex or 1008581387 for Mega Emboar ex. One watch checks all three.",
      }),
      amazon: (sku) => ({
        q: "Does the Amazon listing let me pick the Pokémon?",
        a: "ASIN " + sku + " covers all three boxes and ships one of them. Target has a separate listing for each Pokémon.",
      }),
    },
  },
  "ascended-heroes-tin": {
    comparison: {
      q: "Do the three Ascended Heroes tins use three alert slots?",
      a: "One watch covers the Mega Meganium ex, Mega Feraligatr ex and Mega Emboar ex tins. Target lists each tin separately. Walmart and Amazon send one of the three.",
    },
    stores: {
      target: () => ({
        q: "Can I choose the tin at Target?",
        a: "Use TCIN 1012644665 for Mega Meganium ex, 1012644666 for Mega Feraligatr ex or 1012644667 for Mega Emboar ex. One watch checks all three.",
      }),
      walmart: (sku) => ({
        q: "Does the Walmart listing let me pick the tin?",
        a: "Item " + sku + " sends one of the three tins at random. Target has a separate listing for each Pokémon.",
      }),
      amazon: (sku) => ({
        q: "Does the Amazon listing let me pick the tin?",
        a: "ASIN " + sku + " stands for all three tins and sends one of them. Target has a separate listing for each Pokémon.",
      }),
    },
  },
};

export function editionAnswer(id: string, store?: Retailer, listing?: Listing): Answer | undefined {
  const edition = questions[id];
  if (!store) return edition?.comparison;
  return listing && edition?.stores[store]?.(listing.sku);
}
