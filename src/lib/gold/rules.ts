import { type Group, type Plan, groups, isPlan } from "./catalog";

/**
 * What a member asks for: groups of listings, and a price limit for each group. A limit is a whole percent over
 * the lowest price Costco has right now for the same weight in that group, so it follows the gold price by itself.
 * Light on purpose: the setup screens import it. Matching lives in match.ts.
 */
export type Rules = { groups: Group[]; caps: Record<Group, number> };
/** The stored value that stands for "any price". */
export const anyCap = 1000;
export const highestCap = 50;
export const defaultCap = 5;
export function defaults(selected: Group[] = []): Rules {
  return {
    groups: selected,
    caps: { "oz-bars": defaultCap, "small-bars": defaultCap, "large-bars": defaultCap, coins: defaultCap },
  };
}
const capOk = (n: unknown) => Number.isSafeInteger(n) && ((n as number) === anyCap || ((n as number) >= 0 && (n as number) <= highestCap));
export function validRules(obj: unknown): obj is Rules {
  if (!obj || typeof obj !== "object") return false;
  const r = obj as Rules;
  return (
    Array.isArray(r.groups) &&
    r.groups.length > 0 &&
    r.groups.length <= groups.length &&
    new Set(r.groups).size === r.groups.length &&
    r.groups.every((g) => groups.includes(g)) &&
    !!r.caps &&
    typeof r.caps === "object" &&
    groups.every((g) => capOk(r.caps[g]))
  );
}
export function normalizeRules(r: Rules): Rules {
  return {
    groups: groups.filter((g) => r.groups.includes(g)),
    caps: {
      "oz-bars": r.caps["oz-bars"],
      "small-bars": r.caps["small-bars"],
      "large-bars": r.caps["large-bars"],
      coins: r.caps.coins,
    },
  };
}
export function matchesPlan(r: Rules, usd: Plan) {
  return isPlan(usd) && validRules(r);
}
