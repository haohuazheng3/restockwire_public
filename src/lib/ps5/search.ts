import { slugify } from "../apple/catalog-core";
import { models, offers, consoles, label, shopNames, type Model } from "./catalog";
import { findPlaces, scopedPath, storePath } from "./directory";
import { center } from "./nearby";
import { corePages } from "./pages";
import { closest, locationName } from "./places";
import { listingPath } from "./paths";

type Result = { name: string; path: string; detail: string };
const searchable = corePages.map((page) => ({
  page,
  keywords: slugify(page.title + " " + page.heading + " " + page.path),
}));
const consoleTerm =
  /^(?:ps5|playstation|slim|pro|digital|disc|edition|console|consoles|pickup|store|stores|inventory|stock|near|me|in|at)$/;
export async function searchCatalog(text: string, preferred?: Model) {
  const q = slugify(text.slice(0, 64)).replace(/\bplaystation-?5\b/g, "ps5");
  if (!q || (q.length < 2 && !/^\d$/.test(q))) return [];
  const tokens = q.split("-");
  const explicit = models.find((m) => tokens.includes(m));
  const model = explicit ?? preferred;
  const addEdition = (a: Result) =>
    model ? { ...a, path: scopedPath(a.path, model), detail: consoles[model].name + " · " + a.detail } : a;
  const sku = offers.find((o) => tokens.includes(o.sku.toLowerCase()));
  if (sku)
    return [
      {
        name: label(sku.model) + " at " + shopNames[sku.shop],
        detail: "Item " + sku.sku,
        path: listingPath(sku.model, sku.shop),
      },
    ];
  const zip = tokens.find((t) => /^\d{5}$/.test(t));
  if (zip) {
    const point = await center(zip);
    if (!point) return [];
    const shop = tokens.find((s) => s === "target" || s === "costco");
    return closest(point[0], point[1], 25)
      .filter((x) => !shop || x.place.shop === shop)
      .slice(0, 12)
      .map(({ place: p, distance }) =>
        addEdition({
          name: locationName(p),
          path: storePath(p),
          detail:
            distance.toFixed(1) + " mi from ZIP center · " + p.address + ", " + p.city + ", " + p.state + " " + p.zip,
        }),
      );
  }
  const local =
    tokens.length === 1
      ? q
      : tokens
          .filter(
            (t, i) =>
              !consoleTerm.test(t) ||
              (i === tokens.length - 1 && (t === "in" || (t === "me" && tokens[i - 1] !== "near"))),
          )
          .join("-");
  const siteList = local && local !== "target" && local !== "costco" ? findPlaces(local).map(addEdition) : [];
  const pages = searchable
    .filter(({ keywords }) => tokens.every((t) => keywords.includes(t)))
    .sort(
      (a, b) =>
        Number(b.page.model === explicit) - Number(a.page.model === explicit) ||
        a.page.title.length - b.page.title.length,
    )
    .slice(0, 5)
    .map(({ page }) => ({ path: page.path, name: page.title, detail: "PS5 · United States" }));
  if (/^\d+$/.test(q)) return siteList;
  return [...siteList, ...pages].slice(0, 12);
}
