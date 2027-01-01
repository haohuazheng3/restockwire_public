import type { ReactNode } from "react";
import { REPORT_BLOCKS, type Summary, reportDay, reportSpan } from "@/lib/earlierReports";

/** A row of the three tables. Each has a heading cell and three cells, the shape every table of these pages has. */
export type ArchiveRow = { key: string; head: ReactNode; small?: ReactNode; cells: [ReactNode, ReactNode, ReactNode] };
export type ArchiveTable = {
  title: string;
  caption: string;
  columns: [string, string, string, string];
  rows: ArchiveRow[];
};
export type ArchiveChip = { key: string; label: string; href?: string };

const count = (n: number, one: string, many = one + "s") => n.toLocaleString("en-US") + " " + (n === 1 ? one : many);
const usd = (cents: number) =>
  "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Table({ t }: { t: ArchiveTable }) {
  return (
    <>
      <h3>{t.title}</h3>
      <table className="ps-data">
        <caption className="sr-only">{t.caption}</caption>
        <thead>
          <tr>
            {t.columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {t.rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">
                {row.head}
                {row.small && <small>{row.small}</small>}
              </th>
              <td>{row.cells[0]}</td>
              <td>{row.cells[1]}</td>
              <td>{row.cells[2]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
/**
 * Earlier dated reports for what a page covers: figures, the part of the day, then up to three tables.
 * The same section on PS5 and graphics card pages, which share one sheet. Nothing when the scope has no report.
 */
export function ReportArchive({
  s,
  subject,
  more,
  tables,
  chips,
  chipsLabel,
}: {
  s: Summary;
  subject: string;
  more?: ReactNode;
  tables: ArchiveTable[];
  chips?: ArchiveChip[];
  chipsLabel?: string;
}) {
  if (!s.n || !s.first || !s.last) return null;
  const most = Math.max(...s.byBlock);
  const span = reportSpan(s.first, s.last);
  return (
    <section className="ps-panel ps-reports" id="reports">
      <div className="ps-between">
        <h2>Earlier reports · {subject}</h2>
        {more}
      </div>
      <dl className="ps-metrics">
        <div className="ps-stat">
          <dt>Reports</dt>
          <dd>{s.n.toLocaleString("en-US")}</dd>
          <dd className="ps-small">{span}</dd>
        </div>
        <div className="ps-stat">
          <dt>Days with a report</dt>
          <dd>{s.days}</dd>
          <dd className="ps-small">Latest {reportDay(s.last)}</dd>
        </div>
        {s.stock > 0 && (
          <div className="ps-stat">
            <dt>Online stock</dt>
            <dd>{s.stock.toLocaleString("en-US")}</dd>
            <dd className="ps-small">
              {s.preorders ? "Plus " + count(s.preorders, "preorder report") : "Alerts and in-stock readings"}
            </dd>
          </div>
        )}
        {s.local > 0 && (
          <div className="ps-stat">
            <dt>In stores</dt>
            <dd>{s.local.toLocaleString("en-US")}</dd>
            <dd className="ps-small">
              {count(s.stores, "store")}
              {s.states > 1 && " · " + count(s.states, "state")}
            </dd>
          </div>
        )}
        {s.low > 0 && (
          <div className="ps-stat">
            <dt>Reported price</dt>
            <dd>{s.low === s.high ? usd(s.low) : usd(s.low) + " – " + usd(s.high)}</dd>
            <dd className="ps-small">Recorded prices only</dd>
          </div>
        )}
      </dl>
      {s.peak !== null && (
        <>
          <h3>When online stock was reported</h3>
          <ol className="ps-clock" aria-label="Online stock reports by part of the day, Eastern time">
            {REPORT_BLOCKS.map((name, i) => (
              <li key={name} className={i === s.peak ? "is-peak" : undefined}>
                <div>
                  {s.byBlock[i] > 0 && <b>{s.byBlock[i]}</b>}
                  <i style={{ height: Math.max(3, Math.round((s.byBlock[i] / most) * 108)) + "px" }} />
                </div>
                <span>{name}</span>
              </li>
            ))}
          </ol>
        </>
      )}
      {tables.map((t) => t.rows.length > 0 && <Table t={t} key={t.title} />)}
      {chips && chips.length > 1 && (
        <>
          <p className="ps-small">{chipsLabel}</p>
          <nav className="ps-chips" aria-label={chipsLabel}>
            {chips.map((c) =>
              c.href ? (
                <a key={c.key} href={c.href}>
                  {c.label}
                </a>
              ) : (
                <span key={c.key} className="ps-chip">
                  {c.label}
                </span>
              ),
            )}
          </nav>
        </>
      )}
      <p className="ps-small">
        Dated reports gathered outside RestockWire’s own checks. RestockWire did not confirm them, so none counts as a
        restock on its record. Eastern time; a price appears only where one was recorded.
      </p>
    </section>
  );
}
