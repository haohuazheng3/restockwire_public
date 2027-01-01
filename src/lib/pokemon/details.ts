import { byId, retailers, type products, type Retailer } from "./catalog";

type Product = (typeof products)[number];
type Detail = { description: string; source: string; label: string };
type Guide = { reason: string; url: string; label: string; alternative?: string };

const etbPack = "30th-celebration-elite-trainer-box-and-booster-bundle-2-pack";
const dayNight = "30th-celebration-ultra-premium-collection-2-pack-day-and-night";
const perfectOrderPack = "perfect-order-elite-trainer-box-and-booster-bundle-2-pack";
const miniTinPack = "ascended-heroes-5-mini-tins-and-5-promo-cards-2-pack";
const figurePack = "30th-celebration-mew-and-mewtwo-figure-collection-2-pack";
const etb = "30th-celebration-elite-trainer-box";
const bundle = "30th-celebration-booster-bundle";
const premium = "30th-celebration-ultra-premium-collection";

// Cite the retailer whose package description was checked, independently of its current offer.
const contents: Record<string, [Retailer, string]> = {
  "30th-celebration-binder-collection": [
    "target",
    "The 30th Celebration Binder Collection pairs a nine-pocket anniversary binder with five booster packs. Look for UPC 196214158672.",
  ],
  "phantasmal-flames-booster-bundle": [
    "target",
    "One sealed Mega Evolution Booster Bundle contains six Phantasmal Flames packs. The single-box UPC is 196214143371.",
  ],
  "white-flare-elite-trainer-box": [
    "target",
    "The standard White Flare ETB (UPC 196214113619) includes nine packs, a full-art foil Tornadus promo and 65 sleeves.",
  ],
  "ascended-heroes-premium-poster-collection": [
    "target",
    "Each box includes ten Ascended Heroes packs, a double-sided poster and one foil promo featuring Mega Lucario ex or Mega Gardevoir ex.",
  ],
  "chaos-rising-booster-bundle": [
    "target",
    "Six Chaos Rising booster packs come in this compact box. The larger artwork on the packaging does not guarantee any particular pull.",
  ],
  "chaos-rising-elite-trainer-box": [
    "target",
    "The regular Chaos Rising ETB includes nine packs, a full-art foil Fennekin card and 65 sleeves. The Pokémon Center edition contains more packs.",
  ],
  "prismatic-evolutions-booster-bundle": [
    "target",
    "Each sealed Scarlet & Violet bundle contains six Prismatic Evolutions packs. The Eevee promo and sleeves come with the ETB.",
  ],
  "151-booster-bundle": [
    "target",
    "The English Scarlet & Violet 151 bundle contains six booster packs. Target uses the name S3.5 Booster Bundle Box and item number 88897904.",
  ],
  "phantasmal-flames-elite-trainer-box": [
    "target",
    "Inside the standard Mega Evolution box are nine Phantasmal Flames packs, a foil Charcadet promo and 65 sleeves. Check the pack count to distinguish the exclusive edition.",
  ],
  [etb]: [
    "target",
    "The standard box has nine 30th Celebration packs, a full-art Nidorina foil promo, 16 foil Basic Energy cards and 65 sleeves.",
  ],
  [bundle]: [
    "target",
    "One sealed Booster Bundle contains six 30th Celebration packs. Check the quantity if the listing shows several boxes in a display.",
  ],
  "ascended-heroes-elite-trainer-box": [
    "target",
    "Look for the full-art N’s Zekrom foil promo. Each box includes nine Ascended Heroes packs, 65 sleeves and 40 Energy cards.",
  ],
  "prismatic-evolutions-elite-trainer-box": [
    "target",
    "Match the standard Prismatic Evolutions ETB to UPC 196214105133. Look for nine packs, a full-art Eevee foil promo and 65 sleeves.",
  ],
  "ascended-heroes-booster-bundle": [
    "target",
    "This compact Mega Evolution box contains six Ascended Heroes booster packs. The N’s Zekrom promo comes in the Elite Trainer Box.",
  ],
  [premium]: [
    "target",
    "A single collection has 29 regular packs and one Classic Collection pack. The two foil promos feature Pikachu ex and either Espeon ex or Umbreon ex.",
  ],
  "destined-rivals-elite-trainer-box": [
    "walmart",
    "Team Rocket’s Wobbuffet is the full-art foil promo in this nine-pack Destined Rivals box. It also includes 65 sleeves and 45 Energy cards.",
  ],
  "30th-celebration-poster-collection": [
    "target",
    "The double-sided poster measures 26⅞ by 39 inches. The set includes three packs and foil promos of Articuno, Zapdos and Moltres.",
  ],
  "30th-celebration-ditto-premium-collection": [
    "target",
    "An acrylic card display and a Ditto promo identify this collection. Each box comes with eight 30th Celebration packs.",
  ],
  "30th-celebration-mini-tin": [
    "target",
    "Each Mini Tin holds two packs, a sticker sheet and an art card matching the lid. The ten different art cards fit together.",
  ],
  "30th-celebration-ex-box": [
    "target",
    "Each four-pack box includes a foil promo and an oversized foil card of the same Pokémon, either Sylveon ex or Greninja ex.",
  ],
  "30th-celebration-tin": [
    "target",
    "Full-size tins come with four or five booster packs and a Sylveon ex or Greninja ex promo. The Mini Tin holds two packs.",
  ],
  "prismatic-evolutions-super-premium-collection": [
    "walmart",
    "The fuzzy Eevee deck box and Eevee playmat identify this collection. It includes 15 Prismatic Evolutions packs, an Eevee ex promo and 65 sleeves.",
  ],
  [etbPack]: [
    "costco",
    "Costco item 2007497 includes two sets. Each pairs a nine-pack Elite Trainer Box with a six-pack Booster Bundle, for 30 packs in all.",
  ],
  [dayNight]: [
    "costco",
    "Costco item 2007501 includes one Day box and one Night box. Together they contain 58 regular boosters and two Classic Collection packs.",
  ],
  [perfectOrderPack]: [
    "costco",
    "Costco item 2007493 contains two Perfect Order sets. Each has nine packs in an Elite Trainer Box and six in a Booster Bundle.",
  ],
  [miniTinPack]: [
    "costco",
    "Costco item 2007495 includes ten Mini Tins and ten promo cards. Each tin holds two Ascended Heroes packs, for 20 packs in total.",
  ],
  [figurePack]: [
    "costco",
    "Costco item 2007498 includes one Mew and one Mewtwo figure, two foil promos, two oversized cards and ten 30th Celebration packs.",
  ],
  "30th-celebration-mew-figure-collection": [
    "target",
    "The Mew edition includes a Mew figure, a foil Mew promo, an oversized foil Mew card and five 30th Celebration packs.",
  ],
  "30th-celebration-mewtwo-figure-collection": [
    "target",
    "Look for Mewtwo on both the figure and the oversized foil card. This box also contains a Mewtwo foil promo and five 30th Celebration packs.",
  ],
  "delta-reign-elite-trainer-box": [
    "target",
    "The full-art Kyogre foil promo comes with nine Delta Reign packs, 65 sleeves and 40 Energy cards in a collector’s box.",
  ],
  "delta-reign-booster-bundle": [
    "target",
    "One Booster Bundle contains six Mega Evolution—Delta Reign packs. If you want the Kyogre promo, look for the nine-pack Elite Trainer Box.",
  ],
  "delta-reign-booster-display-box": [
    "target",
    "A sealed Delta Reign display holds 36 booster packs of ten cards each. The UPC for a single display is 196214165854.",
  ],
  "pitch-black-elite-trainer-box": [
    "target",
    "Look for a full-art Zarude promo, 65 sleeves and nine Pitch Black packs. This is the regular Mega Evolution box.",
  ],
  "pitch-black-booster-bundle": [
    "target",
    "This Mega Evolution bundle contains six Pitch Black booster packs. The foil Zarude promo belongs to the Elite Trainer Box.",
  ],
  "pitch-black-booster-display-box": [
    "target",
    "One Pitch Black display contains 36 booster packs. Match a single sealed display to UPC 196214157514.",
  ],
  "black-bolt-elite-trainer-box": [
    "target",
    "The standard Black Bolt ETB (UPC 196214113664) includes nine packs, a full-art foil Thundurus promo and 65 sleeves.",
  ],
  "perfect-order-booster-bundle": [
    "target",
    "One sealed Mega Evolution Booster Bundle holds six Perfect Order packs. The single-box UPC is 196214150478.",
  ],
  "ascended-heroes-ex-box": [
    "target",
    "Each box has four Ascended Heroes packs, a foil promo and an oversize lenticular card of Mega Meganium ex, Mega Feraligatr ex or Mega Emboar ex.",
  ],
  "30th-celebration-knock-out-collection": [
    "target",
    "The Knock Out Collection (UPC 196214152397) holds two 30th Celebration packs, a foil Eevee card and a plastic coin.",
  ],
  "mega-charizard-x-ex-ultra-premium-collection": [
    "target",
    "Inside are 18 booster packs, foil promos of Mega Charizard X ex and Oricorio ex, a playmat, a deck box and a metal coin. The UPC is 196214130685.",
  ],
  "unova-heavy-hitters-premium-collection": [
    "target",
    "Six Black Bolt and six White Flare packs come with foil promos of Zekrom ex, Reshiram ex, Victini and Zoroark and an oversize Kyurem ex card.",
  ],
  "first-partner-illustration-collection-series-2": [
    "target",
    "Series 2 (UPC 196214155978) contains one pack with three of nine promo cards, two booster packs and a sticker sheet.",
  ],
  "black-bolt-booster-bundle": [
    "target",
    "A sealed Black Bolt Booster Bundle (UPC 196214129290) holds six booster packs from the Scarlet & Violet expansion.",
  ],
  "ascended-heroes-tin": [
    "target",
    "Each tin holds four Ascended Heroes packs and one foil promo of Mega Meganium ex, Mega Feraligatr ex or Mega Emboar ex.",
  ],
};

export function details(product: Product, retailer?: Retailer): Detail {
  const [store, description] = contents[product.id];
  if (product.id === "30th-celebration-tin" && retailer === "target") {
    return {
      description: "Target’s full-size tin includes five 30th Celebration booster packs and a Sylveon ex or Greninja ex foil promo. Styles vary.",
      source: product.links.target!,
      label: "Target package contents",
    };
  }
  return { description, source: product.links[store]!, label: `${retailers[store]} package contents` };
}

const searchUrls: Record<Retailer, string> = {
  amazon: "https://www.amazon.com/s?k=",
  target: "https://www.target.com/s?searchTerm=",
  walmart: "https://www.walmart.com/search?q=",
  costco: "https://www.costco.com/CatalogSearch?keyword=",
};

function search(product: Product, store: Retailer, reason: string): Guide {
  const query = encodeURIComponent("Pokemon TCG " + product.title);
  return { reason, url: searchUrls[store] + query, label: `Search ${retailers[store]}` };
}

// An alternative is a different product with a monitored listing at the same retailer.
function compare(store: Retailer, id: string, reason: string): Guide {
  const other = byId.get(id)!;
  return { reason, url: other.links[store]!, label: `Compare at ${retailers[store]}`, alternative: other.path };
}

const costcoSearch: Record<string, string> = {
  "30th-celebration-binder-collection":
    "We haven’t verified this binder at Costco. Check that the price includes the nine-pocket binder and five 30th Celebration packs.",
  "phantasmal-flames-booster-bundle":
    "Look for six Phantasmal Flames packs per sealed box. If Costco lists several boxes together, divide the total price by the box count.",
  "white-flare-elite-trainer-box":
    "Look for the Tornadus promo and nine White Flare packs. If the offer also includes Black Bolt, check how many boxes the price covers.",
  "ascended-heroes-premium-poster-collection":
    "We haven’t verified this poster set at Costco. Check the featured Pokémon and whether the price covers one ten-pack box or both designs.",
  "chaos-rising-booster-bundle":
    "Look for six Chaos Rising packs in one bundle. Multi-box cases and loose packs have different quantities.",
  "chaos-rising-elite-trainer-box":
    "Verify that the package includes one nine-pack Chaos Rising ETB with Fennekin. No standalone Costco item has been confirmed.",
  "prismatic-evolutions-booster-bundle":
    "Check for a single six-pack Prismatic Evolutions bundle. A multi-box pack or a box paired with a tin is a different edition.",
  "151-booster-bundle":
    "Check for one sealed bundle of six Scarlet & Violet 151 packs. A mini tin set or Blooming Waters collection is a different product.",
  "phantasmal-flames-elite-trainer-box":
    "Confirm a single nine-pack Phantasmal Flames ETB with the Charcadet promo. Extra booster boxes or tins change the package.",
  "prismatic-evolutions-elite-trainer-box":
    "We haven’t verified a Costco item for one nine-pack Eevee ETB. Check the number of boxes in the offer and look for the full-art Eevee promo.",
  "destined-rivals-elite-trainer-box":
    "We haven’t matched a standalone Destined Rivals ETB at Costco. Look for nine packs and the Team Rocket’s Wobbuffet promo in one box.",
  "30th-celebration-poster-collection":
    "We haven’t confirmed the three-pack Poster Collection at Costco. Check for the double-sided poster and all three Legendary bird promos.",
  "30th-celebration-ditto-premium-collection":
    "We haven’t verified a Costco listing for the eight-pack Ditto set. Look for the acrylic display and Ditto promo together.",
  "30th-celebration-mini-tin":
    "We haven’t confirmed an individual 30th Celebration Mini Tin at Costco. Check whether the price covers one two-pack tin or a set of tins.",
  "30th-celebration-ex-box":
    "We haven’t verified an individual ex Box at Costco. Look for the oversized Sylveon ex or Greninja ex card, which distinguishes this box from the tin.",
  "30th-celebration-tin":
    "We haven’t matched a single full-size 30th Celebration tin at Costco. Check the pack count and look for a Sylveon ex or Greninja ex promo.",
  "prismatic-evolutions-super-premium-collection":
    "We haven’t confirmed the 15-pack Super-Premium Collection at Costco. Check that the listing includes the fuzzy Eevee deck box and playmat.",
  "pitch-black-booster-bundle":
    "Look for a single six-pack Pitch Black box. A display of bundles or an Elite Trainer Box is a different offer.",
  "pitch-black-elite-trainer-box":
    "Check the Zarude promo and nine-pack count. A bundle with extra products does not match the standalone Pitch Black ETB.",
  "delta-reign-elite-trainer-box":
    "We haven’t verified one Delta Reign ETB at Costco. Check the set name and Kyogre promo, especially on listings that pair an ETB with a Booster Bundle.",
  "delta-reign-booster-bundle":
    "We haven’t verified a standalone six-pack Delta Reign Booster Bundle at Costco. Confirm how many bundles the price covers and whether an ETB is included.",
  "black-bolt-elite-trainer-box":
    "Look for the Thundurus promo and nine Black Bolt packs. If the offer also includes White Flare, check how many boxes the price covers.",
  "black-bolt-booster-bundle":
    "We haven’t verified a single Black Bolt Booster Bundle at Costco. Count the bundles in the offer and check whether White Flare is part of it.",
  "mega-charizard-x-ex-ultra-premium-collection":
    "We haven’t matched this 18-pack collection to a Costco item. Check for the playmat, deck box and both foil promos in one box.",
  "unova-heavy-hitters-premium-collection":
    "We haven’t confirmed this collection at Costco. Count six Black Bolt and six White Flare packs before comparing the price.",
};

function costcoGuide(product: Product): Guide {
  switch (product.id) {
    case etb:
      return compare(
        "costco",
        etbPack,
        "Costco item 2007497 includes two Elite Trainer Boxes and two Booster Bundles. We track the entire multipack separately from a single ETB.",
      );
    case bundle:
      return compare(
        "costco",
        etbPack,
        "Costco pairs each six-pack Booster Bundle with an Elite Trainer Box and sells two sets together. Its price covers all 30 packs.",
      );
    case premium:
      return compare(
        "costco",
        dayNight,
        "Costco item 2007501 includes both Day and Night. We track the two-box offer separately from a single 30-pack collection.",
      );
    case "perfect-order-booster-bundle":
      return compare(
        "costco",
        perfectOrderPack,
        "Costco item 2007493 sells two Perfect Order Booster Bundles together with two Elite Trainer Boxes. Its price covers all 30 packs.",
      );
    case "ascended-heroes-elite-trainer-box":
    case "ascended-heroes-booster-bundle":
    case "ascended-heroes-ex-box":
    case "ascended-heroes-tin":
      return compare(
        "costco",
        miniTinPack,
        `Costco item 2007495 pairs Ascended Heroes Mini Tins with promo cards. We haven’t verified a standalone ${product.name} under a separate Costco item number.`,
      );
    case "30th-celebration-mew-figure-collection":
    case "30th-celebration-mewtwo-figure-collection":
      return compare(
        "costco",
        figurePack,
        `Costco item 2007498 includes both Mew and Mewtwo with ten packs in total. A single ${product.name} contains five packs.`,
      );
    default:
      return search(
        product,
        "costco",
        costcoSearch[product.id] ?? `Check the item number and package count for ${product.title} at Costco.`,
      );
  }
}

const singleItems: Record<string, { amazon: string; walmart: string; check: string }> = {
  "30th-celebration-mew-figure-collection": {
    amazon: "B0H8ST9HGX",
    walmart: "21319201931",
    check: "Check that the selected style guarantees the Mew figure.",
  },
  "30th-celebration-mewtwo-figure-collection": {
    amazon: "B0H8SSRSV7",
    walmart: "21386867011",
    check: "Confirm that the selected figure is Mewtwo before ordering.",
  },
};

export function manual(product: Product, store: Retailer): Guide {
  if (store === "costco") return costcoGuide(product);
  if (product.id === perfectOrderPack)
    return search(
      product,
      store,
      `At ${retailers[store]}, look for two Perfect Order ETBs and two Booster Bundles. One ETB and one bundle cover only 15 of the 30 packs.`,
    );
  if (product.id === miniTinPack)
    return search(
      product,
      store,
      `Check the quantity at ${retailers[store]}. The matching Ascended Heroes offer includes ten Mini Tins, 20 booster packs and ten promo cards.`,
    );
  if (product.id === figurePack)
    return search(
      product,
      store,
      `Look for both Mew and Mewtwo in one order at ${retailers[store]}. A single Figure Collection includes only five packs.`,
    );
  if (product.id === etbPack || product.id === dayNight) {
    const isEtb = product.id === etbPack;
    const other = isEtb ? etb : premium;
    const reason = isEtb
      ? `We haven’t verified Costco’s two ETBs plus two Booster Bundles at ${retailers[store]}. The single ETB we track there contains nine packs.`
      : `We haven’t verified a guaranteed Day and Night pair at ${retailers[store]}. The monitored single collection contains one of the two designs.`;
    if (store === "walmart") {
      return {
        reason: isEtb
          ? "Walmart item 21015017956 includes two ETBs with 18 packs in total. Costco’s version adds two Booster Bundles for a total of 30 packs."
          : "Walmart item 21301166921 mentions Day and Night in its title. Check on the listing that the marketplace offer includes both 30-pack boxes.",
        url: "https://www.walmart.com/ip/" + (isEtb ? "21015017956" : "21301166921"),
        label: isEtb ? "Compare Walmart’s two ETBs" : "Check Walmart’s Day and Night listing",
        alternative: byId.get(other)!.path,
      };
    }
    return { ...search(product, store, reason), alternative: byId.get(other)!.path };
  }
  if (store === "target" && product.id === "destined-rivals-elite-trainer-box") {
    return {
      reason:
        "The Destined Rivals ETB we found was offered by a Target Plus partner. Check the seller and look for the nine-pack ETB with Team Rocket’s Wobbuffet.",
      url: "https://www.target.com/p/-/A-1012899197",
      label: "Check the Target Plus offer",
    };
  }
  if (store === "amazon" && product.id === "unova-heavy-hitters-premium-collection") {
    return {
      reason:
        "Confirm on the listing that Amazon sells the box and that it holds six Black Bolt and six White Flare packs.",
      url: "https://www.amazon.com/dp/B0G882HQVC",
      label: "Check the Amazon listing",
    };
  }
  const item = singleItems[product.id];
  if (item && store === "amazon") {
    return {
      reason: `We don’t monitor the featured seller on ASIN ${item.amazon}. ${item.check} Check that Amazon sells the new item directly.`,
      url: "https://www.amazon.com/dp/" + item.amazon,
      label: "Check the Amazon offer",
    };
  }
  if (item && store === "walmart") {
    return {
      reason: `We don’t monitor the seller on Walmart item ${item.walmart}. ${item.check} Look for Walmart in the “Sold by” line.`,
      url: "https://www.walmart.com/ip/" + item.walmart,
      label: "Check the Walmart seller",
    };
  }
  return search(product, store, `Check the package and seller for ${product.title} at ${retailers[store]}.`);
}
