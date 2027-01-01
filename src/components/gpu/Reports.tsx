import { type ArchiveChip, type ArchiveTable, ReportArchive } from "@/components/restock/ReportArchive";
import { groupBy, kindLabel, reportDay, reportTime, storeLabel, summarize } from "@/lib/earlierReports";
import { type Model, type Seller, cards, models, money, sellers, shopNames } from "@/lib/gpu/catalog";
import { byKey, lineBySlug } from "@/lib/gpu/listings";
import { type PageSpec, pageFor } from "@/lib/gpu/pages";
import { historyPath, linePath, lineShopPath, listingPath, skuPath } from "@/lib/gpu/paths";
import { reportSubject, reportsFor } from "@/lib/gpu/reportArchive";
import { More } from "./Stock";

const count = (n: number, one: string, many = one + "s") => n.toLocaleString("en-US") + " " + (n === 1 ? one : many);
const STATES: Record<string, string> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  DC: "Washington, D.C.",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  PR: "Puerto Rico",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
};
/** The page of one listing where it has one, else the page of its product line. */
function listingHref(key: string, from: string) {
  const o = byKey.get(key)!;
  const own = skuPath(o.model, o.line, o.shop, o.sku);
  const href = pageFor(own)
    ? own
    : pageFor(lineShopPath(o.model, o.line, o.shop))
      ? lineShopPath(o.model, o.line, o.shop)
      : linePath(o.model, o.line);
  return href !== from && pageFor(href) ? href : undefined;
}
/** Earlier reports for the cards, retailers, maker, line and listing of a page. Nothing when it has none. */
export function Reports({ p }: { p: PageSpec }) {
  const { online, local } = reportsFor(p);
  if (!online.length && !local.length) return null;
  const s = summarize(online, local);
  const m = p.model && !p.otherModel ? p.model : undefined,
    shop = p.seller && !p.otherSeller ? p.seller : undefined;
  const subject = reportSubject(p);
  const all = [...online, ...local];
  const tables: ArchiveTable[] = [];
  // The next finer cut of the page: retailers, then cards, then product lines, then listings.
  const by = p.sku ? undefined : !shop ? "shop" : !m ? "model" : !p.line ? "line" : "listing";
  if (by) {
    const groups = groupBy(all, (x) => {
      const o = byKey.get(x.key)!;
      return by === "shop" ? o.shop : by === "model" ? o.model : by === "line" ? o.line : o.key;
    });
    if (by === "shop")
      groups.sort((a, b) => b.n - a.n || sellers.indexOf(a.id as Seller) - sellers.indexOf(b.id as Seller));
    if (by === "model") groups.sort((a, b) => models.indexOf(a.id as Model) - models.indexOf(b.id as Model));
    const title = { shop: "retailer", model: "card", line: "product line", listing: "listing" }[by];
    if (groups.length > 1)
      tables.push({
        title: "Reports by " + title,
        caption: "Earlier reports for " + subject + " by " + title,
        columns: [title[0].toUpperCase() + title.slice(1), "Reports", "Days", "Latest"],
        rows: groups.slice(0, 14).map((g) => {
          let name: string, href: string | undefined, small: string | undefined;
          if (by === "shop") {
            name = shopNames[g.id as Seller];
            href = m && !p.brand && !p.line ? listingPath(m, g.id as Seller) : undefined;
            if (p.line && m) href = lineShopPath(m, p.line, g.id as Seller);
          } else if (by === "model") {
            name = cards[g.id as Model].name;
            href = !p.brand ? listingPath(g.id as Model, shop!) : undefined;
          } else if (by === "line") {
            name = lineBySlug.get(g.id)!.name;
            href = lineShopPath(m!, g.id, shop!);
            if (!pageFor(href)) href = linePath(m!, g.id);
          } else {
            const o = byKey.get(g.id)!;
            name = o.name;
            small = o.sku + (o.mpn ? " · " + o.mpn : "");
            href = listingHref(g.id, p.path);
          }
          return {
            key: g.id,
            head: href && href !== p.path && pageFor(href) ? <a href={href}>{name}</a> : name,
            small,
            cells: [count(g.n, "report"), count(g.days, "day"), reportDay(g.last)],
          };
        }),
      });
  }
  if (online.length)
    tables.push({
      title: "Latest online reports",
      caption: "The latest earlier online reports for " + subject,
      columns: ["Reported", "Listing", "Report", "Price"],
      rows: online.slice(0, 6).map((o, i) => {
        const offer = byKey.get(o.key)!;
        const href = listingHref(o.key, p.path);
        return {
          key: o.key + o.at + i,
          head: <time dateTime={new Date(o.at).toISOString().slice(0, o.timed ? 16 : 10)}>{reportTime(o)}</time>,
          small: shopNames[offer.shop],
          cells: [
            href ? <a href={href}>{offer.name}</a> : offer.name,
            kindLabel[o.kind],
            o.cents ? money(o.cents) : "—",
          ],
        };
      }),
    });
  if (local.length)
    tables.push({
      title: "Latest store reports",
      caption: "The latest earlier store reports for " + subject,
      columns: ["Store", "Day", "Listing", "Report"],
      rows: local.slice(0, 5).map((l, i) => {
        const offer = byKey.get(l.key)!;
        return {
          key: l.store + l.day + l.key + i,
          head: shopNames[offer.shop] + " " + l.name,
          small: l.city + ", " + l.state,
          cells: [
            <time key="d" dateTime={l.day}>
              {reportDay(l.day)}
            </time>,
            offer.name,
            storeLabel(l),
          ],
        };
      }),
    });
  const chips: ArchiveChip[] = groupBy(local, (l) => l.state)
    .slice(0, 24)
    .map((g) => ({ key: g.id, label: (STATES[g.id] ?? g.id) + " · " + g.n }));
  const history = historyPath(m, shop);
  return (
    <ReportArchive
      s={s}
      subject={subject}
      more={p.kind !== "history" && pageFor(history) ? <More href={history}>Restock history</More> : undefined}
      tables={tables}
      chips={chips}
      chipsLabel="Store reports by state"
    />
  );
}
