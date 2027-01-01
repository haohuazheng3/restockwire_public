import {
  type Packed,
  type OnlineReport,
  type StoreReport,
  REPORT_BLOCKS,
  reportSentence,
  summarize,
  unpack,
} from "@/lib/earlierReports";
import { money, routeLabel } from "./catalog";
import { byKey } from "./listings";
import type { PageSpec } from "./pages";
import { naming } from "./report";
import data from "./reports.json";

/**
 * Earlier dated graphics card reports from before RestockWire's own record of the same retailer, and from the
 * retailers and stores it has no record of (scripts/ops/restock-reports-import.ts). Server only: the JSON is not
 * for a client bundle.
 */
export const archive = unpack(data as Packed);
const none = { online: [] as OnlineReport[], local: [] as StoreReport[] };
/** The reports a page covers: its cards, retailers, maker, product line, listing and buying option. */
export function reportsFor(p: PageSpec) {
  if (p.kind === "guide" || p.kind === "guides" || p.kind === "pricing") return none;
  const ms = p.model ? (p.otherModel ? [p.model, p.otherModel] : [p.model]) : undefined;
  const shops = p.seller ? (p.otherSeller ? [p.seller, p.otherSeller] : [p.seller]) : undefined;
  const keep = (key: string) => {
    const o = byKey.get(key);
    return (
      !!o &&
      (!ms || ms.includes(o.model)) &&
      (!shops || shops.includes(o.shop)) &&
      (!p.brand || o.brand === p.brand) &&
      (!p.line || o.line === p.line) &&
      (!p.sku || o.sku === p.sku)
    );
  };
  const online = archive.online.filter(
    (o) => keep(o.key) && (!p.route || (p.route === "queue" ? o.kind === "queue" : o.kind !== "queue")),
  );
  // Shipping and the queue are the two buying options here. A store report belongs to neither.
  const local = p.route ? [] : archive.local.filter((l) => keep(l.key));
  return { online, local };
}
/** What the reports of a page are about: "RTX 5090 at Best Buy", "ASUS RTX 5090 cards", "graphics cards". */
export const reportSubject = (p: PageSpec) => naming(p).subject + (p.route ? " · " + routeLabel[p.route] : "");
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
export const reportNote = () => reportAnswer(archive.online, archive.local, "graphics cards in the United States");
