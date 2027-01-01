import { slugify } from "../apple/catalog-core";
import { groupInfo, shop } from "./catalog";
import { listings } from "./listings";
import { type Kind, type PageSpec, corePages } from "./pages";
import { itemPath } from "./paths";

type Result = { name: string; path: string; detail: string };
// Stock pages before prices, history and guides: a weight or a mint alone should open its stock page.
const order: Kind[] = ["type", "weight", "mint", "mint-weight", "item", "live", "country", "catalog", "types", "weights", "mints"];
const rank = (kind: Kind) => order.indexOf(kind) + 1 || order.length + 1;
const searchable = corePages.map((page) => ({
  page,
  keywords: slugify(page.title + " " + page.heading + " " + page.path),
}));
// Words people add that narrow nothing: every page here is a Costco gold page.
const filler = /^(?:costco|gold|stock|restock|in|at|the|for|a|an|buy|price|of|online)$/;
const detail = (p: PageSpec) => (p.group ? groupInfo[p.group].name : shop + " gold") + " \u00b7 United States";
/** Finds a page by group, weight or mint, or a listing by Costco's item number. */
export async function searchCatalog(text: string) {
  const q = slugify(text.slice(0, 64));
  if (q.length < 2) return [];
  const tokens = q.split("-");
  const hit = listings.find((l) => tokens.includes(l.sku));
  if (hit)
    return [
      { name: hit.name, detail: shop + " item " + hit.sku + " \u00b7 " + hit.weight, path: itemPath(hit) },
    ] satisfies Result[];
  const useful = tokens.filter((t) => !filler.test(t));
  const words = useful.length ? useful : tokens;
  return searchable
    .filter(({ keywords }) => words.every((t) => keywords.includes(t)))
    .sort((a, b) => rank(a.page.kind) - rank(b.page.kind) || a.page.title.length - b.page.title.length)
    .slice(0, 12)
    .map(({ page }): Result => ({ path: page.path, name: page.title, detail: detail(page) }));
}
