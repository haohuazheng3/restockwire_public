import { describe, expect, it } from "vitest";
import { byId, listings } from "@/lib/pokemon/catalog";
import { priceGuide } from "@/lib/pokemon/prices";
import { matchesListingTitle } from "@/lib/pokemon/signals";

const find = (key: string) => {
  const l = listings.find((entry) => entry.key === key);
  if (!l) throw new Error("no listing " + key);
  return l;
};

// Titles as each retailer printed them on 2026-12-28.
const titles: [string, string][] = [
  ["target-94681790", "Pokémon Trading Card Game : Charizard X ex Ultra-Premium Collection"],
  ["walmart-17823811037", "Pokemon Trading Card Games Charizard X Ex Ultra Premium Collection"],
  ["amazon-B0FPDLTVVV", "Pokémon TCG: Mega Charizard X ex Ultra-Premium Collection, Booster Pack (18)"],
  ["target-1013166576", "Pokémon Trading Card Game: Mega Evolution—Delta Reign Booster Display"],
  ["walmart-21025306402", "Delta Reign Mega Evolution Pokemon Booster Box"],
  ["target-1012793604", "Pokémon Trading Card Game: Mega Evolution— Delta Reign Elite Trainer Box"],
  ["walmart-20964873413", "Pokémon TCG: Mega Evolution Delta Reign Elite Trainer Box"],
  ["walmart-21005957188", "Pokémon TCG: Mega Evolution Delta Reign Booster Bundle"],
  ["target-1011483413", "Pokémon Trading Card Game: Mega Evolution Pitch Black Booster Display"],
  ["walmart-20140716298", "Pokemon Mega Evolution Pitch Black Booster Box"],
  ["amazon-B0GZ9S9KDR", "Pokémon TCG: Mega Evolution—Pitch Black Booster Display Box, 36 Booster Pack"],
  ["target-1011483414", "Pokémon Trading Card Game: Mega Evolution Pitch Black Booster Bundle"],
  ["walmart-20243261734", "Pokémon TCG: Mega Evolution—Pitch Black Booster Bundle (6 Booster Packs)"],
  ["walmart-20243261734", "Pokémon, Mega Evolution Booster Bundle, Pitch Black, 6 Packs"],
  ["amazon-B0GYTRYV7P", "Pokémon TCG: Mega Evolution—Pitch Black Booster Bundle"],
  ["walmart-20161351456", "Pokémon TCG: Mega Evolution—Pitch Black Elite Trainer Box"],
  ["target-1013645543", "Pokémon Trading Card Game: Unova Heavy Hitters Premium Collection"],
  ["target-1011209279", "Pokémon Trading Card Game: First Partner Illustration CollectionSeries 2"],
  ["target-95230447", "Pokémon Trading Card Game: Mega Evolution Perfect Order Booster Bundle"],
  ["amazon-B0GG11K25W", "Pokémon TCG: Mega Evolution—Perfect Order Booster Bundle, 6 Booster Pack"],
  ["target-94636862", "Pokémon Trading Card Game: Scarlet & Violet— Black Bolt Elite Trainer Box"],
  ["target-95163305", "Pokémon Trading Card Game: Mega Evolution—Ascended Heroes Mega Meganium ex Box"],
  ["target-95163306", "Pokémon Trading Card Game: Mega Evolution—Ascended Heroes Mega Feraligatr ex Box"],
  ["target-1008581387", "Pokémon Trading Card Game: Mega Evolution—Ascended Heroes Mega Emboar ex Box"],
  ["amazon-B0G78HDPPR", "Pokémon TCG: Mega Evolution—Ascended Heroes Mega Meganium/Emboar/Feraligatr ex Box"],
  ["target-1010892068", "Pokémon Trading Card Game: 30th Celebration Sylveon ex Box"],
  ["target-1010892065", "Pokémon Trading Card Game: 30th Celebration Greninja ex Box"],
  ["walmart-20638470037", "Pokemon TCG: 30th Celebration Knock Out Collection"],
  ["amazon-B0H7FDBNSB", "Pokémon TCG: 30th Celebration Knock Out Collection"],
  ["walmart-13816151308", "Pokemon Scarlet & Violet - Prismatic Evolutions Elite Trainer Box"],
];

describe("listings added on 2026-12-28", () => {
  it.each(titles)("%s accepts the retailer's own title", (key, title) => {
    const l = find(key);
    expect(matchesListingTitle(l, title)).toBe(true);
    // The same title never passes for another product at that store.
    for (const other of listings.filter((o) => o.store === l.store && o.product.id !== l.product.id))
      expect(matchesListingTitle(other, title), other.key).toBe(false);
  });

  it("tracks every design of an ex Box at Target as its own SKU", () => {
    const heroes = listings.filter((l) => l.product.id === "ascended-heroes-ex-box" && l.store === "target");
    expect(heroes.map((l) => [l.sku, l.variant])).toEqual([
      ["95163305", "Mega Meganium"], ["95163306", "Mega Feraligatr"], ["1008581387", "Mega Emboar"],
    ]);
    const party = listings.filter((l) => l.product.id === "30th-celebration-ex-box" && l.store === "target");
    expect(party.map((l) => [l.sku, l.variant])).toEqual([["1010892068", "Sylveon"], ["1010892065", "Greninja"]]);
    for (const group of [heroes, party]) {
      for (const l of group) {
        const title = titles.find(([key]) => key === l.key)![1];
        for (const other of group.filter((o) => o !== l)) expect(matchesListingTitle(other, title), other.key).toBe(false);
      }
    }
    const random = "Pokémon TCG: Mega Evolution—Ascended Heroes Mega Meganium/Emboar/Feraligatr ex Box";
    for (const l of heroes) expect(matchesListingTitle(l, random)).toBe(false);
    const either = "Pokémon Trading Card Game: 30th Celebration Sylveon ex or Greninja ex Box, 1 Box at Random";
    for (const l of party) expect(matchesListingTitle(l, either)).toBe(false);
    expect(matchesListingTitle(find("walmart-20724308586"), either)).toBe(true);
  });

  it("counts one sealed display as a Booster Display Box and nothing larger or smaller", () => {
    const boxes = listings.filter((l) => l.product.name === "Booster Display Box");
    expect(boxes).toHaveLength(6);
    for (const l of boxes) {
      const set = l.product.series;
      for (const ok of [" Booster Display", " Booster Display Box, 36 Booster Pack", " Booster Box"])
        expect(matchesListingTitle(l, "Pokémon TCG: Mega Evolution—" + set + ok), ok).toBe(true);
      for (const bad of [
        " Booster Display Case (6 Displays)", " Booster Box Case of 6", " Booster Bundle Display", " Booster Bundle",
        " Elite Trainer Box", " Sleeved Booster Display", " 3-Booster Blister Display", " Build & Battle Box Display",
        " Half Booster Box", " Booster Box 2-Pack", " Booster Box + Elite Trainer Box", " Booster Pack",
      ])
        expect(matchesListingTitle(l, "Pokémon TCG: Mega Evolution—" + set + bad), bad).toBe(false);
      const other = set === "Delta Reign" ? "Pitch Black" : "Delta Reign";
      expect(matchesListingTitle(l, "Pokémon TCG: Mega Evolution—" + other + " Booster Display")).toBe(false);
    }
  });

  it("rejects cases, imports and the paired set for the new single boxes", () => {
    const upc = find("target-94681790");
    for (const bad of [
      "Pokémon TCG: Mega Charizard X ex Ultra-Premium Collection Case of 4",
      "Pokémon TCG: Mega Charizard X ex Ultra-Premium Collection 2-Pack",
      "Pokemon Japanese Mega Charizard X ex Ultra-Premium Collection",
      "Pokémon TCG: Mega Charizard X ex Premium Collection",
      "Pokémon TCG: Charizard ex Ultra-Premium Collection",
    ])
      expect(matchesListingTitle(upc, bad), bad).toBe(false);
    const bolt = find("target-94636862");
    for (const bad of [
      "Pokémon TCG: Scarlet & Violet—White Flare Elite Trainer Box",
      "Pokémon TCG: Scarlet & Violet—Black Bolt & White Flare Elite Trainer Box Bundle",
      "Pokémon TCG: Scarlet & Violet—Black Bolt Booster Bundle",
    ])
      expect(matchesListingTitle(bolt, bad), bad).toBe(false);
    const partner = find("target-1011209279");
    expect(matchesListingTitle(partner, "Pokémon Trading Card Game: First Partner Illustration Collection Series 1")).toBe(false);
    expect(matchesListingTitle(partner, "Pokémon Trading Card Game: First Partner Illustration Collection")).toBe(false);
  });

  it("keeps earlier product IDs and adds the Walmart listing for the standard Prismatic Evolutions ETB", () => {
    for (const id of [
      "delta-reign-elite-trainer-box", "delta-reign-booster-bundle", "pitch-black-elite-trainer-box", "pitch-black-booster-bundle",
    ])
      expect(byId.get(id)?.stores).toEqual(["target", "walmart", "amazon"]);
    expect(byId.get("prismatic-evolutions-elite-trainer-box")?.stores).toEqual(["target", "walmart", "amazon"]);
    expect(byId.get("first-partner-illustration-collection-series-2")?.stores).toEqual(["target"]);
    expect(byId.get("ascended-heroes-ex-box")?.stores).toEqual(["target", "amazon"]);
    // The stock source answered "not found" for Amazon ASIN B0G882HQVC, so Amazon stays a manual guide.
    expect(byId.get("unova-heavy-hitters-premium-collection")?.stores).toEqual(["target", "walmart"]);
    expect(listings.some((l) => l.sku === "B0G882HQVC")).toBe(false);
  });
});

// Titles as each retailer printed them on 2026-12-30.
describe("the Black Bolt Booster Bundle and the Ascended Heroes Tin, added 2026-12-30", () => {
  it("takes each retailer's title for one Black Bolt Booster Bundle and refuses pairs, mixes and imports", () => {
    const printed = [
      ["target-94681770", "Pokémon Trading Card Game: Scarlet & Violet—Black Bolt Booster Bundle"],
      ["walmart-16484003729", "Pokemon Trading Card Games Scarlet Violet 10.5 Black Bolt Booster Bundle"],
      ["amazon-B0F6PMVQWQ", "Pokemon TCG Scarlet & Violet 10.5 Black Bolt Booster Bundle Set"],
    ] as const;
    for (const [key, title] of printed) expect(matchesListingTitle(find(key), title), key).toBe(true);
    const walmart = find("walmart-16484003729");
    // The drawing page names the same box this way.
    expect(matchesListingTitle(walmart, "Pokémon TCG: Scarlet & Violet—Black Bolt Booster Bundle (6 Packs, 60 Cards)")).toBe(true);
    for (const title of [
      "Pokemon SV10.5 Black Bolt Booster Bundle 2-Pack",
      "Pokemon TCG - Scarlet & Violet: Black Bolt & White Flare Booster Bundles!",
      "Pokemon TCG: Scarlet & Violet Black Bolt (CSV10.5C) Slim Booster Box - Simplified Chinese",
      "Pokemon TCG Scarlet & Violet 10.5 Black Bolt Elite Trainer Box",
      "Pokémon TCG: Scarlet & Violet—White Flare Booster Bundle",
      "Pokemon Black Bolt Booster Bundle Display Case of 25",
    ])
      expect(matchesListingTitle(walmart, title), title).toBe(false);
    expect(matchesListingTitle(find("walmart-16498668973"), printed[1][1])).toBe(false);
    expect(byId.get("black-bolt-booster-bundle")?.stores).toEqual(["target", "walmart", "amazon"]);
    expect(priceGuide("black-bolt-booster-bundle")).toMatchObject({ cents: 2694, kind: "msrp" });
  });

  it("tracks each Ascended Heroes tin at Target as its own SKU, with Target's spelling on 1012644666", () => {
    const tins = listings.filter((l) => l.product.id === "ascended-heroes-tin" && l.store === "target");
    expect(tins.map((l) => [l.sku, l.variant])).toEqual([
      ["1012644665", "Mega Meganium"], ["1012644666", "Mega Feraligatr"], ["1012644667", "Mega Emboar"],
    ]);
    const printed: Record<string, string> = {
      "1012644665": "Pokémon Trading Card Game: Mega Evolution—Ascended Heroes Tin- Mega Meganium ex",
      "1012644666": "Pokémon Trading Card Game: Mega Evolution—Ascended Heroes Tin- Mega Fraligatr ex",
      "1012644667": "Pokémon Trading Card Game: Mega Evolution—Ascended Heroes Tin- Mega Emboar ex",
    };
    for (const l of tins) {
      expect(matchesListingTitle(l, printed[l.sku]), l.sku).toBe(true);
      for (const other of tins.filter((o) => o !== l)) expect(matchesListingTitle(other, printed[l.sku]), other.sku).toBe(false);
    }
    expect(matchesListingTitle(tins[1], printed["1012644666"].replace("Fraligatr", "Feraligatr"))).toBe(true);
    for (const title of [
      "Pokemon TCG: Mega Evolution - Ascended Heroes Tin (Set of 3)1 Promo Card Per Tin",
      "Pokémon Trading Card Game: Mega Evolution—Ascended Heroes Tin (Styles May Vary)",
      "Pokémon Trading Card Game: Mega Evolution—Ascended Heroes Mini Tin",
      "Pokémon Trading Card Game: Mega Evolution—Ascended Heroes Mega Meganium ex Box",
    ])
      for (const l of tins) expect(matchesListingTitle(l, title), title).toBe(false);
    // A tin's title never counts for an ex Box of the same Pokémon.
    const box = find("target-95163305");
    expect(matchesListingTitle(box, printed["1012644665"])).toBe(false);
  });

  it("takes the mixed tin listings at Walmart and Amazon and keeps the Mini Tin out", () => {
    const walmart = find("walmart-20497167347");
    const amazon = find("amazon-B0H6DTXPK1");
    expect(matchesListingTitle(walmart, "Pokémon Trading Card Games Mega Evolution 2.5 Ascended Heroes Mega Tin - 1 at Random")).toBe(true);
    expect(matchesListingTitle(amazon, "Pokémon TCG: Mega Evolution—Ascended Heroes Tin, 4 Booster Pack")).toBe(true);
    for (const l of [walmart, amazon]) {
      expect(matchesListingTitle(l, "Pokemon Mega Evolution Ascended Heroes Mini Tin"), l.key).toBe(false);
      expect(matchesListingTitle(l, "Pokemon TCG: Mega Evolution - Ascended Heroes Tin (Set of 3)"), l.key).toBe(false);
      expect(matchesListingTitle(l, "Pokémon TCG: 30th Celebration Tin"), l.key).toBe(false);
    }
    expect(priceGuide("ascended-heroes-tin")).toMatchObject({ cents: 2199, kind: "msrp" });
  });
});
