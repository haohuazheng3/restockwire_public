import { type ArchiveChip, type ArchiveTable, ReportArchive } from "@/components/restock/ReportArchive";
import { byKey, consoles, label, models, money, sellers, shopNames } from "@/lib/ps5/catalog";
import { cities, regions } from "@/lib/ps5/directory";
import { type PageSpec, pageFor } from "@/lib/ps5/pages";
import { historyPath, listingPath, retailerPath } from "@/lib/ps5/paths";
import { reportSubject, reportsFor } from "@/lib/ps5/reportArchive";
import { groupBy, kindLabel, reportDay, reportTime, storeLabel, summarize } from "@/lib/earlierReports";
import { More } from "./Stock";

const count = (n: number, one: string, many = one + "s") => n.toLocaleString("en-US") + " " + (n === 1 ? one : many);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** Earlier reports for the consoles, retailers, buying option and place of a page. Nothing when it has none. */
export function Reports({ p }: { p: PageSpec }) {
  const { online, local } = reportsFor(p);
  if (!online.length && !local.length) return null;
  const s = summarize(online, local);
  const m = p.model && !p.otherModel ? p.model : undefined,
    shop = p.seller && !p.otherSeller ? p.seller : undefined;
  const tables: ArchiveTable[] = [];
  // By console on a retailer page, by retailer everywhere else. One group needs no table.
  const all = [...online, ...local];
  const byShop = !!shop && !m;
  const groups = groupBy(all, (x) => (byShop ? byKey.get(x.key)!.model : x.shop));
  if (groups.length > 1)
    tables.push({
      title: byShop ? "Reports by console" : "Reports by retailer",
      caption: "Earlier reports for " + reportSubject(p) + (byShop ? " by console" : " by retailer"),
      columns: [byShop ? "Console" : "Retailer", "Reports", "Days", "Latest"],
      rows: groups
        .sort((a, b) =>
          byShop
            ? models.indexOf(a.id as (typeof models)[number]) - models.indexOf(b.id as (typeof models)[number])
            : b.n - a.n ||
              sellers.indexOf(a.id as (typeof sellers)[number]) - sellers.indexOf(b.id as (typeof sellers)[number]),
        )
        .map((g) => {
          const seller = (byShop ? shop : g.id) as (typeof sellers)[number];
          const model = byShop ? (g.id as (typeof models)[number]) : m;
          const href = p.geo ? undefined : model ? listingPath(model, seller) : retailerPath(seller);
          const name = byShop ? label(model!) : shopNames[seller];
          return {
            key: g.id,
            head: href && href !== p.path && pageFor(href) ? <a href={href}>{name}</a> : name,
            cells: [count(g.n, "report"), count(g.days, "day"), reportDay(g.last)],
          };
        }),
    });
  if (online.length)
    tables.push({
      title: "Latest online reports",
      caption: "The latest earlier online reports for " + reportSubject(p),
      columns: ["Reported", "Retailer", "Report", "Price"],
      rows: online.slice(0, 6).map((o, i) => {
        const offer = byKey.get(o.key)!;
        return {
          key: o.key + o.at + i,
          head: <time dateTime={new Date(o.at).toISOString().slice(0, o.timed ? 16 : 10)}>{reportTime(o)}</time>,
          small: label(offer.model) + (offer.shop === "costco" ? " bundle" : ""),
          cells: [shopNames[offer.shop], kindLabel[o.kind], o.cents ? money(o.cents) : "—"],
        };
      }),
    });
  if (local.length)
    tables.push({
      title: "Latest store reports",
      caption: "The latest earlier store reports for " + reportSubject(p),
      columns: ["Store", "Day", "Console", "Report"],
      rows: local.slice(0, p.geo ? 8 : 5).map((l, i) => {
        const offer = byKey.get(l.key)!;
        return {
          key: l.store + l.day + l.key + i,
          head: shopNames[offer.shop] + " " + l.name,
          small: l.city + ", " + l.state,
          cells: [
            <time key="d" dateTime={l.day}>
              {reportDay(l.day)}
            </time>,
            consoles[offer.model].name,
            storeLabel(l),
          ],
        };
      }),
    });
  // Where the store reports were: states on a national page, cities on a state page.
  let chips: ArchiveChip[] = [];
  let chipsLabel = "";
  if (local.length && !p.geo) {
    chipsLabel = "Store reports by state";
    chips = groupBy(local, (l) => l.state)
      .slice(0, 24)
      .map((g) => {
        const state = regions.find((r) => r.code === g.id);
        return { key: g.id, label: (state?.name ?? g.id) + " · " + g.n, href: state?.path };
      });
  } else if (local.length && p.geo?.level === "state") {
    const code = p.geo.code;
    chipsLabel = "Store reports by city";
    chips = groupBy(local, (l) => l.city)
      .slice(0, 18)
      .map((g) => {
        const town = cities.find((c) => c.code === code && same(c.city || c.sites[0]?.city || "", g.id));
        return { key: g.id, label: g.id + " · " + g.n, href: town?.path };
      });
  }
  const history = historyPath(m, shop);
  return (
    <ReportArchive
      s={s}
      subject={reportSubject(p)}
      more={
        !p.geo && p.kind !== "history" && pageFor(history) ? <More href={history}>Restock history</More> : undefined
      }
      tables={tables}
      chips={chips}
      chipsLabel={chipsLabel}
    />
  );
}
