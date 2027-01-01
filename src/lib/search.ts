/** Match the public Pokémon feed. Private pickup locations never enter this index. */
import { norm } from "./text";
export { norm };

export type SearchKind = "store" | "city" | "state" | "model" | "page" | "country";
/** k = kind, l = label, s = sub-label, h = href, q = normalised searchable words. */
export interface SearchEntry { k: SearchKind; l: string; s: string; h: string; q: string }

const KIND_WEIGHT: Record<SearchKind, number> = { page: 5, model: 4, country: 4, state: 3, city: 2, store: 1 };

/**
 * Every token must match; label matches outrank word matches, which outrank substrings; ties go to
 * broader pages, then to index order.
 */
export function searchIndex(entries: SearchEntry[], query: string, limit = 9): SearchEntry[] {
  const tokens = norm(query).split(" ").filter(Boolean);
  if (tokens.length === 0) return [];
  const scored: { e: SearchEntry; score: number; i: number }[] = [];
  entries.forEach((e, i) => {
    const label = norm(e.l);
    const words = e.q.split(" ");
    let score = 0;
    for (const t of tokens) {
      let best = 0;
      if (label === t) best = 6;
      else if (label.startsWith(t)) best = 5;
      else if (words.includes(t)) best = 4;
      else if (words.some((w) => w.startsWith(t))) best = 3;
      else if (e.q.includes(t)) best = 2;
      if (best === 0) { score = 0; break; }
      score += best;
    }
    if (score > 0) scored.push({ e, score: score * 10 + KIND_WEIGHT[e.k], i });
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, limit).map((x) => x.e);
}
