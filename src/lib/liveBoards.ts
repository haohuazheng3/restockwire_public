import type { PlanKey } from "./plans";

// Public navigation and private destinations share one product context.
// A dashboard has no switching UI and never loads another service's watches.
export const boards = {
  duo: { account: "/account" },
  ps5: { label: "PS5 Live", live: "/ps5", account: "/account/ps5", pricing: "/ps5/pricing" },
  gpu: { label: "GPU Live", live: "/gpu", account: "/account/gpu", pricing: "/gpu/pricing" },
  gold: { label: "Gold Live", live: "/gold", account: "/account/gold", pricing: "/gold/pricing" },
  pokemon: { label: "Pokémon Live", live: "/", account: "/account/pokemon", pricing: "/pokemon/pricing" },
} as const;
export type Board = keyof typeof boards;

export function boardForPath(path: string): Board {
  const [, root, product] = path.split("/");
  if (root === "ps5" || (root === "account" && product === "ps5")) return "ps5";
  if (root === "gpu" || (root === "account" && product === "gpu")) return "gpu";
  if (root === "gold" || (root === "account" && product === "gold")) return "gold";
  return (root === "account" && product !== "pokemon") || root === "checkout" || root === "phone-alerts" ? "duo" : "pokemon";
}

// Only a generic app launch or the unselected home page can infer the
// destination. A product choice, billing return or push click always wins.
export function pokemonAppLaunch(
  query: Record<string, string | string[] | undefined>,
  iphonePlan: PlanKey,
  pokemon: { sub?: { status: string }; limit: number } | null,
) {
  if (query.from !== "app" && query.from !== "home") return null;
  if (iphonePlan !== "free" || pokemon?.sub?.status !== "active" || pokemon.limit <= 0) return null;
  if (Array.isArray(query.lang) || Object.keys(query).some((key) => key !== "from" && key !== "lang")) return null;
  const params = new URLSearchParams({ from: query.from });
  if (query.lang) params.set("lang", query.lang);
  return boards.pokemon.account + "?" + params;
}
