/**
 * A Pokémon member's restock modules (components/account/RestockInsights): for the products they watch, one row per
 * retailer. Restocks on RestockWire's own record are the solid series. The dated public reports from before that
 * record (reportArchive) are drawn pale beside them and are never counted or timed as ours.
 */
import { shapes, type Guide, type Insights, type Mark, type Step } from "@/lib/memberRestocks";
import { retailers, shops, byId, listings, type Retailer } from "./catalog";
import { history, type HistorySnapshot } from "./history";
import { allowsLocal, type Area } from "./local";
import { shopUrl } from "./pages";
import { reports, type ReportData } from "./reportArchive";

/** Three things to have done before the alert, per retailer; the retailer's page says the rest. */
export const ready: Record<Retailer, Step[]> = {
  target: [
    { title: "Sign in now", hint: "card and address saved" },
    { title: "Check the shipping option", hint: "for your ZIP" },
    { title: "Match the item number", hint: "the TCIN on the page" },
  ],
  walmart: [
    { title: "Sign in now", hint: "card and address saved" },
    { title: "Check “Sold by Walmart”", hint: "another seller sets its own price" },
    { title: "Drawings and queues", hint: "have their own alerts" },
  ],
  amazon: [
    { title: "Sign in now", hint: "card and address saved" },
    { title: "Look for “Sold by Amazon.com”", hint: "under the price" },
    { title: "Check Other Sellers", hint: "if another seller holds the main offer" },
  ],
  costco: [
    { title: "Membership ready", hint: "sign in at Costco" },
    { title: "Check the price", hint: "before you pay" },
    { title: "Warehouse stock: add your ZIP", hint: "in Your products" },
  ],
};

const LOCAL = "costco:in-store";
const names: Record<string, string> = { ...retailers, [LOCAL]: "Costco in store" };
const catalog = new Map(listings.map((l) => [l.key, l]));
const short = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });

export interface PokemonMember {
  ids: string[];
  caps: Record<string, number>;
  excludedRetailers: readonly Retailer[];
  nearby: Area | null;
}

/** Pure: the modules for this member from a history snapshot and the report archive. */
export function pokemonInsightsFrom(m: PokemonMember, snap: HistorySnapshot, now: number, archive: ReportData = reports): Insights {
  const watched = new Set(m.ids.filter((id) => byId.has(id)));
  const open = (store: Retailer) => !m.excludedRetailers.includes(store);
  /** Inside this member's price limit, as far as the price is known. */
  const within = (product: string, cents: number | null) => cents == null || m.caps[product] == null || cents <= m.caps[product];
  const marks: Mark[] = [];
  for (const e of snap?.events ?? []) {
    if (e.prior || !watched.has(e.l.product.id) || !open(e.l.store) || !within(e.l.product.id, e.price)) continue;
    marks.push(e.window ? { shop: e.l.store, at: e.time, end: e.time + e.window.hi } : { shop: e.l.store, at: e.time });
  }
  const stores = m.nearby?.stores;
  if (stores?.length && allowsLocal(m.ids, m.excludedRetailers)) {
    const mine = new Set(stores);
    for (const r of snap?.local ?? []) {
      const at = Date.parse(r.checked_at);
      if (r.restocked && mine.has(r.warehouse) && Number.isFinite(at)) marks.push({ shop: LOCAL, at });
    }
  }
  let drawn = false;
  for (const r of archive.online) {
    const l = catalog.get(r.listing);
    if (!l || !r.timed || r.kind === "preorder" || !watched.has(l.product.id) || !open(l.store) || !within(l.product.id, r.cents))
      continue;
    marks.push({ shop: l.store, at: r.at, reported: true });
    drawn = true;
  }
  const sold = shops.filter((s) => open(s) && [...watched].some((id) => byId.get(id)!.stores.includes(s)));
  const guides: Guide[] = sold.map((s) => ({ shop: s, name: retailers[s], steps: ready[s], href: shopUrl(s) }));
  return {
    at: now,
    shapes: shapes(marks, names),
    guides,
    since: snap?.since ?? null,
    ...(drawn ? { reports: short.format(new Date(archive.from + "T12:00:00Z")) + " – " + short.format(new Date(archive.to + "T12:00:00Z")) } : {}),
  };
}

export async function pokemonInsights(m: PokemonMember): Promise<Insights> {
  return pokemonInsightsFrom(m, await history(), Date.now());
}
