import {
  type Packed,
  type OnlineReport,
  type StoreReport,
  REPORT_BLOCKS,
  reportSentence,
  summarize,
  unpack,
} from "@/lib/earlierReports";
import { byKey, consoles, label, money, routeLabel, shopNames } from "./catalog";
import type { Location } from "./directory";
import type { PageSpec } from "./pages";
import data from "./reports.json";

/**
 * Earlier dated PS5 reports from before RestockWire's own record of the same retailer and route, and from stores
 * it does not check itself (scripts/ops/restock-reports-import.ts). Server only: the JSON is not for a client bundle.
 */
export const archive = unpack(data as Packed);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** A store report belongs to a state page by its state, and to a city or store page by its city. */
export function inPlace(l: StoreReport, g: Location) {
  if (l.state !== g.code) return false;
  if (g.level === "state") return true;
  const town = g.city || g.sites[0]?.city || "";
  return !!town && same(l.city, town);
}
/** What the reports of a page are about: "PS5 Pro 2 TB at Target", "PS5 in stores in Ohio". */
export function reportSubject(p: PageSpec) {
  const m = p.model;
  const noun = m
    ? p.otherModel
      ? consoles[m].name + " and " + consoles[p.otherModel].name
      : label(m)
    : p.geo || p.kind === "stores"
      ? "PS5"
      : "PS5 consoles";
  if (p.geo) {
    const g = p.geo;
    return (
      noun + " in stores in " + (g.level === "state" ? g.name : (g.city || g.sites[0]?.city || g.name) + ", " + g.code)
    );
  }
  if (p.kind === "stores") return noun + " in stores";
  const who = p.seller ? " at " + shopNames[p.seller] + (p.otherSeller ? " and " + shopNames[p.otherSeller] : "") : "";
  return noun + who + (p.route ? " · " + routeLabel[p.route] : "");
}
const none = { online: [] as OnlineReport[], local: [] as StoreReport[] };
/** The reports a page covers: its consoles, its retailers, its buying option and its place. */
export function reportsFor(p: PageSpec) {
  if (p.kind === "guide" || p.kind === "guides" || p.kind === "pricing") return none;
  const ms = p.model ? (p.otherModel ? [p.model, p.otherModel] : [p.model]) : undefined;
  const shops = p.seller ? (p.otherSeller ? [p.seller, p.otherSeller] : [p.seller]) : undefined;
  const keep = (key: string) => {
    const o = byKey.get(key);
    return !!o && (!ms || ms.includes(o.model)) && (!shops || shops.includes(o.shop));
  };
  const g = p.geo;
  // A place page, and the store finder, cover stores: store reports only.
  const online =
    g || p.kind === "stores"
      ? []
      : archive.online.filter(
          (o) =>
            keep(o.key) &&
            (!p.route || (p.route === "queue" ? o.kind === "queue" : p.route === "shipping" && o.kind !== "queue")),
        );
  const local = archive.local.filter(
    (l) =>
      keep(l.key) &&
      (!p.route || (p.route === "pickup" ? l.pickup : p.route === "in-store" && !l.pickup)) &&
      (!g || inPlace(l, g)),
  );
  return { online, local };
}
/** The answer of the page FAQ, and the line in llms.txt: counts, the busiest part of the day, recorded prices. */
export function reportAnswer(online: OnlineReport[], local: StoreReport[], subject: string) {
  const s = summarize(online, local);
  const lead = reportSentence(s, subject);
  if (!lead) return "";
  return [
    lead,
    s.peak !== null &&
      "Most timed online reports fell between " + REPORT_BLOCKS[s.peak].replace("–", " and ") + " Eastern.",
    s.low > 0 &&
      (s.low === s.high
        ? "The recorded price was " + money(s.low) + "."
        : "Recorded prices ran from " + money(s.low) + " to " + money(s.high) + "."),
  ]
    .filter(Boolean)
    .join(" ");
}
/** One more question for the page FAQ and its markup, where the page has reports. */
export function reportQuestion(p: PageSpec): [string, string][] {
  const { online, local } = reportsFor(p);
  const subject = reportSubject(p);
  const text = reportAnswer(online, local, subject);
  return text ? [["What do earlier reports show for " + subject + "?", text]] : [];
}
/** The paragraph in llms.txt. */
export const reportNote = () => reportAnswer(archive.online, archive.local, "PS5 consoles in the United States");
