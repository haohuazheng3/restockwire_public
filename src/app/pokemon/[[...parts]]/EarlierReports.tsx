import { PendingLink as Link } from "@/components/ui/PendingLink";
import { retailers, type Listing } from "@/lib/pokemon/catalog";
import { help, historyPath, retailerHistory } from "@/lib/pokemon/pages";
import { reportPeriod, type ReportView } from "@/lib/pokemon/reportArchive";

// Dated reports from before RestockWire's own record. They sit in their own
// block, say "reported" in every sentence and never join the confirmed
// restocks above them. The block needs two sentences to appear.
const anchor = "font-medium text-accent hover:underline";
const head = "pb-2 pe-3 text-start font-medium";
const cell = "py-2 pe-3 align-top";

function Name({ l, path, shop }: { l: Listing; path?: string; shop?: boolean }) {
  const label = (shop ? retailers[l.store] : l.product.title) + (l.variant ? " · " + l.variant : "");
  return l.path === path ? (
    label
  ) : (
    <Link href={l.path} className={anchor}>
      {label}
    </Link>
  );
}

export function EarlierReports({ view, path }: { view: ReportView; path?: string }) {
  if (view.facts.length < 2) return null;
  const { rows, ranking, drawings } = view;
  const stores = [...new Set([...rows, ...ranking, ...drawings].map((r) => r.listing.store))].filter(
    (store) => retailerHistory(store) !== path,
  );
  return (
    <section className="pane space-y-4 px-4 py-5 sm:px-6" aria-labelledby="earlier-reports">
      <h2 id="earlier-reports" className="text-xl font-semibold">
        Earlier reports · {view.subject}
      </h2>
      <ul className="max-w-3xl list-disc space-y-2 ps-5 text-sm leading-relaxed marker:text-ink-3">
        {view.facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>
      {rows.length > 0 && (
        <table className="w-full text-sm tabular-nums">
          <caption className="pb-2 text-start text-sm font-semibold">Latest dated reports</caption>
          <thead className="text-xs text-ink-2">
            <tr>
              <th className={head}>Reported</th>
              <th className={head}>Retailer</th>
              <th className={head}>Report</th>
              <th className="pb-2 text-start font-medium">Price</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-line">
                <td className={cell}>
                  {r.day}
                  {r.times && <span className="block text-xs text-ink-2">{r.times}</span>}
                </td>
                <td className={cell}>
                  <Name l={r.listing} path={path} shop />
                </td>
                <td className={cell}>{r.label}</td>
                <td className="py-2 align-top">{r.price || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {ranking.length > 0 && (
        <table className="w-full text-sm tabular-nums">
          <caption className="pb-2 text-start text-sm font-semibold">Listings by days reported</caption>
          <thead className="text-xs text-ink-2">
            <tr>
              <th className={head}>Listing</th>
              <th className={head}>Days</th>
              <th className={head}>Latest</th>
              <th className="pb-2 text-start font-medium">Reported price</th>
            </tr>
          </thead>
          <tbody>
            {ranking.map((r) => (
              <tr key={r.listing.key} className="border-t border-line">
                <th scope="row" className={cell + " text-start font-normal [overflow-wrap:anywhere]"}>
                  <Name l={r.listing} path={path} />
                  <span className="block text-xs text-ink-2">{retailers[r.listing.store]}</span>
                </th>
                <td className={cell}>{r.days}</td>
                <td className={cell}>{r.latest}</td>
                <td className="py-2 align-top">{r.price || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {drawings.length > 0 && (
        <table className="w-full text-sm tabular-nums">
          <caption className="pb-2 text-start text-sm font-semibold">Latest reported drawings</caption>
          <thead className="text-xs text-ink-2">
            <tr>
              <th className={head}>Listing</th>
              <th className={head}>Entries opened</th>
              <th className={head + " hidden sm:table-cell"}>Entries closed</th>
              <th className={head + " hidden sm:table-cell"}>Winner notices</th>
              <th className="pb-2 text-start font-medium">Price</th>
            </tr>
          </thead>
          <tbody>
            {drawings.map((r) => (
              <tr key={r.key} className="border-t border-line">
                <th scope="row" className={cell + " text-start font-normal [overflow-wrap:anywhere]"}>
                  <Name l={r.listing} path={path} />
                  <span className="block text-xs text-ink-2">{retailers[r.listing.store]}</span>
                </th>
                <td className={cell}>{r.opened}</td>
                <td className={cell + " hidden sm:table-cell"}>{r.closed || "—"}</td>
                <td className={cell + " hidden sm:table-cell"}>{r.winners || "—"}</td>
                <td className="py-2 align-top">{r.price || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="max-w-3xl text-xs leading-relaxed text-ink-3">
        Reports dated {reportPeriod}, before RestockWire’s own record begins. Times are rounded to five minutes. Nobody
        verified the seller or the checkout, and several alerts can describe one sale. None counts as a restock on
        record.{" "}
        {stores.map((store) => (
          <Link key={store} href={retailerHistory(store)} className="me-3 text-accent hover:underline">
            {retailers[store]} restock dates →
          </Link>
        ))}
        {historyPath !== path && (
          <Link href={historyPath} className="me-3 text-accent hover:underline">
            Restock history →
          </Link>
        )}
        <Link href={help + "/stock-status"} className="text-accent hover:underline">
          Stock labels →
        </Link>
      </p>
    </section>
  );
}
