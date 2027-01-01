import { normalMs } from "./cadence";

// One clock for the complete anonymous surface. Keep observation times intact.
export const publicDelayMs = 5 * 60_000;
export const publicNow = () => Date.now() - publicDelayMs;

/** A change id never contains a price, paid reading, account, URL or vendor response. */
export type Revisions = {
  at: number;
  until: number;
  listings: Record<string, [string, number]>;
  stores: Record<string, [string, number]>;
};
export type Scope = { items: string[]; stores?: string[] };

export function versionOf(revisions: Revisions, scope: Scope): string {
  return scope.items.map(k => revisions.listings[k]?.[0] ?? "-").join(".") + "/" +
    (scope.stores ?? []).map(id => revisions.stores[id]?.[0] ?? "-").join("");
}

// A response can be reused only for the remainder of the sample it represents.
// Keep a one-second delivery margin and never use stale-while-revalidate for stock.
export function publicTtl(until: number, now = Date.now()) {
  return Math.max(0, Math.min(normalMs / 1000 - 1, Math.floor((until - now) / 1000) - 1));
}
export function publicHeaders(until: number, now = publicNow()) {
  const ttl = publicTtl(until, now);
  return {
    "Cache-Control": ttl ? "public, max-age=0, must-revalidate" : "no-store",
    "Vercel-CDN-Cache-Control": ttl ? "public, s-maxage=" + ttl : "no-store",
    "X-Robots-Tag": "noindex",
  };
}
