import { slugify } from "../apple/catalog-core";
import { type Model, cards, models, shopNames } from "./catalog";
import { offers } from "./listings";
import { type Kind, type PageSpec, corePages } from "./pages";
import { listingPath } from "./paths";
import { sellerGuide } from "./buyer";

type Result = { name: string; path: string; detail: string };
// Stock pages before prices, history and comparisons: a card name alone should open the card.
const order: Kind[] = ["model", "offer", "seller", "brand", "card-brand", "line", "live", "country", "catalog"];
const rank = (kind: Kind) => order.indexOf(kind) + 1 || order.length + 1;
const searchable = corePages.map((page) => ({
  page,
  keywords: slugify(page.title + " " + page.heading + " " + page.path),
}));
// Words people add that narrow nothing: every page here is a graphics card page.
const filler = /^(?:nvidia|geforce|gpu|gpus|graphics|video|card|cards|stock|restock|in|at|the|for|a|an|buy|price|of)$/;
const numbers = offers.map((o) => ({ o, sku: slugify(o.sku), mpn: slugify(o.mpn) }));
/** Finds a page by card, retailer, brand or product line, or a listing by its retailer number, ASIN or part number. */
export async function searchCatalog(text: string, preferred?: Model) {
  const q = slugify(text.slice(0, 64)).replace(/\brtx-?(\d{4})\b/g, "rtx-$1");
  if (q.length < 2) return [];
  const tokens = q.split("-");
  const explicit = models.find((m) => tokens.includes(m));
  // A card number alone is a card, never the short ID of some listing.
  const exact = explicit && tokens.length <= 2 ? undefined : numbers.find((x) => x.sku === q || (x.mpn && x.mpn === q));
  const loose = exact ?? numbers.find((x) => x.sku.length >= 6 && !x.sku.includes("-") && tokens.includes(x.sku));
  if (loose) {
    const { o } = loose;
    return [
      {
        name: o.name + " at " + shopNames[o.shop],
        detail: sellerGuide[o.shop].alias + " " + o.sku + (o.mpn ? " · " + o.mpn : ""),
        path: listingPath(o.model, o.shop),
      },
    ] satisfies Result[];
  }
  const useful = tokens.filter((t) => !filler.test(t));
  const words = useful.length ? useful : tokens;
  const model = explicit ?? preferred;
  const own = (p: PageSpec) => Number(p.model === model && !p.otherModel);
  return searchable
    .filter(({ keywords }) => words.every((t) => keywords.includes(t)))
    .sort(
      (a, b) =>
        own(b.page) - own(a.page) || rank(a.page.kind) - rank(b.page.kind) || a.page.title.length - b.page.title.length,
    )
    .slice(0, 12)
    .map(({ page }): Result => ({
      path: page.path,
      name: page.title,
      detail: (page.model && !page.otherModel ? cards[page.model].name : "Graphics cards") + " · United States",
    }));
}
