/**
 * The closest real pages for an address that does not exist.
 *
 * FlowGlance, three days to 2027-01-02: 14 visitors landed on addresses this site never had ("/costco",
 * "/store/costco/pokemon", "/trackers/pokemon", "/in-stock/pokemon", "/history"), most of them from an AI answer
 * that made the address up. The 404 page offered the Pokémon board and "My alerts" only, and every one of them left
 * from it. The words in the address say what they were after, so the page now offers that first.
 */
import { boards } from "./liveBoards";

export type Pick = { href: string; label: string };

const has = (words: Set<string>, ...any: string[]) => any.some((w) => words.has(w));

/** At most two pages the words of `path` point to, the most specific first. Empty when nothing matches. */
export function closestPages(path: string): Pick[] {
  const words = new Set(path.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  const picks: Pick[] = [];
  const add = (href: string, label: string) => {
    if (picks.length < 2 && !picks.some((p) => p.href === href)) picks.push({ href, label });
  };
  const gold = has(words, "gold", "bullion", "bar", "bars");
  const ps5 = has(words, "ps5", "playstation", "playstation5", "console", "consoles");
  const gpu = has(words, "gpu", "gpus", "rtx", "nvidia", "graphics", "5090", "5080", "5070");
  const pokemon = has(words, "pokemon", "tcg", "etb", "booster", "celebration", "prismatic", "cards", "card");
  const costco = words.has("costco");

  if (gold) add(boards.gold.live, "Gold at Costco");
  if (ps5) add(boards.ps5.live, boards.ps5.label);
  if (gpu) add(boards.gpu.live, boards.gpu.label);
  if (costco && !gold) add("/pokemon/us/retailers/costco", "Pokémon at Costco");
  for (const shop of ["target", "walmart", "amazon"] as const)
    if (words.has(shop) && !ps5 && !gpu) add("/pokemon/us/retailers/" + shop, "Pokémon at " + shop[0].toUpperCase() + shop.slice(1));
  if (has(words, "30th", "celebration")) add("/pokemon/us/30th-celebration", "Pokémon 30th Celebration");
  if (has(words, "stock") && has(words, "in") && !ps5 && !gpu && !gold) add("/pokemon/us/in-stock", "Pokémon in stock");
  if (has(words, "history", "restock", "restocks") && !ps5 && !gpu && !gold && !costco) add("/pokemon/us/restock-history", "Pokémon restock history");
  if (pokemon) add(boards.pokemon.live, boards.pokemon.label);
  // A bare "costco" can be either section.
  if (costco && !gold && !pokemon && picks.length < 2) add(boards.gold.live, "Gold at Costco");
  return picks;
}
