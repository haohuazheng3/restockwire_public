import { products } from "./catalog";
import { setupFocus } from "./entry";
import { expansions } from "./setup";

type Card = (typeof products)[number];

export function editorChoices(focus: string | undefined, ids: string[]) {
  const choices = focus ? productOrder(focus, ids).groups.flatMap((group) => group.items) : products;
  return choices.map((p) => ({
    id: p.id,
    name: p.title,
    pick: p.pick,
    stores: p.stores,
    path: p.path,
  }));
}

// The same order is used in the setup wizard and for additions to a membership.
// Pin only the choices we arrived with. Ticking an item should never move it.
export function productOrder(focus?: string, pinned: string[] = []) {
  const context = setupFocus(focus);
  const position = (p: Card) => pinned.includes(p.id) ? pinned.indexOf(p.id) : pinned.length;
  const overlap = (p: Card) => context?.shops.filter((s) => p.stores.includes(s)).length ?? 0;
  const featured = (p: Card) => Number(context && p.set === "30th-celebration" && p.name.startsWith("Ultra-Premium"));
  const compare = (a: Card, b: Card) => {
    const pin = position(a) - position(b);
    if (pin || !context) return pin;
    // Prefer products that both stores cover on comparison pages.
    return overlap(b) - overlap(a) || featured(b) - featured(a);
  };
  const section = (other: boolean) => expansions.map((g) => ({
    name: g.name,
    key: other ? "more-" + g.key : g.key,
    series: g.key,
    other,
    items: g.items.filter((p) => !context || context.match(p) !== other).sort(compare),
  })).filter((g) => g.items.length > 0).sort((a, b) => compare(a.items[0], b.items[0]));
  const first = section(false);
  const groups = context ? [...first, ...section(true)] : first;
  const open = groups.filter((g) => g.items.some((p) => pinned.includes(p.id))).map((g) => g.key);
  if (context || !open.length) open.push(first[0].key);
  return { context, groups, open: [...new Set(open)], count: first.reduce((n, g) => n + g.items.length, 0) };
}
