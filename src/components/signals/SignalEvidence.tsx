import { PendingLink as Link } from "@/components/ui/PendingLink";
import { pickupStatus, FRESH_SEC } from "@/lib/content/insight";
import { weekendSample } from "@/lib/content/signalData";
import { sellouts, fmtLife } from "@/lib/stock/sellouts";
import { PART_INDEX, STORE_INDEX, storePath } from "@/lib/apple/catalog";
import type { SignalGuide } from "@/content/signals/guides";
import styles from "./styles";
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const stamp = (date: string | Date) =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" }).format(new Date(date)) + " UTC";
const age = (seconds: number | null) => (seconds === null ? "Unknown" : `${Math.max(0, seconds).toLocaleString("en-US")}s`);
export async function SignalEvidence({ kind }: { kind: SignalGuide["evidence"] }) {
  if (kind === "weekends") {
    const sample = await weekendSample();
    const peak = Math.max(1, ...(sample?.rows.map((r) => r.events) ?? []));
    return (
      <section id="evidence" className={styles.evidence} aria-labelledby="evidence-title">
        <p className={styles.label}>US · iPhone Duo</p>
        <h2 id="evidence-title">Restocks by local weekday</h2>
        {!sample ? (
          <p>Weekday data unavailable. Missing dates have no inferred counts.</p>
        ) : (
          <>
            <p>
              Last 14 days · sampled <time dateTime={sample.at}>{stamp(sample.at)}</time> · cached up to 5 minutes.
            </p>
            <div className={styles.tableWrap}>
              <table className="rw-signal-days">
                <caption>
                  Confirmed restocks by store and configuration, excluding first sightings. Counts cannot show units, shipments or
                  purchase odds.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Day</th>
                    <th scope="col">Events</th>
                    <th scope="col">Dates with events</th>
                  </tr>
                </thead>
                <tbody>
                  {[1, 2, 3, 4, 5, 6, 0].map((day) => {
                    const r = sample.rows[day];
                    return (
                      <tr key={day}>
                        <th scope="row">{weekdays[day]}</th>
                        <td>
                          {r.events.toLocaleString("en-US")}
                          <span aria-hidden className="h-1.5 min-w-12 overflow-hidden rounded-full bg-accent/10">
                            <span
                              className="h-full rounded-full bg-accent"
                              style={{ width: (100 * r.events) / peak + "%", marginTop: 0 }}
                            />
                          </span>
                        </td>
                        <td>{r.dates}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className={styles.note}>
              {sample.first && sample.last
                ? `Events from ${stamp(sample.first)} to ${stamp(sample.last)}. `
                : "No qualifying events in the available window. "}
              A date needs one event. Coverage may be partial and today is incomplete. Counts cannot predict the best day to buy.
            </p>
          </>
        )}
        <Link href="/restock-reports">Weekly reports →</Link>
      </section>
    );
  }
  if (kind === "checkout") {
    const result = await sellouts({ country: "us", model: "duo", days: 14, limit: 40 });
    const closed = result.recent.filter((r) => r.lowSec !== null && r.highSec !== null).slice(0, 5);
    return (
      <section id="evidence" className={styles.evidence} aria-labelledby="evidence-title">
        <p className={styles.label}>US · iPhone Duo</p>
        <h2 id="evidence-title">Recent sell-out windows</h2>
        <p>
          Last 14 days. Intervals run from first observed availability to the estimated disappearance window. Individual checkout time is
          unknown.
        </p>
        {closed.length ? (
          <div className={styles.tableWrap}>
            <table>
              <caption>Up to five closed listings from the 40 latest restock records.</caption>
              <thead>
                <tr>
                  <th scope="col">Store / configuration</th>
                  <th scope="col">First observed (UTC)</th>
                  <th scope="col">Disappearance interval</th>
                </tr>
              </thead>
              <tbody>
                {closed.map((r) => {
                  const s = STORE_INDEX.get(r.storeNumber);
                  const item = PART_INDEX.get(r.partNumber);
                  return (
                    <tr key={r.id}>
                      <th scope="row">
                        {s ? <Link href={storePath(s)}>{s.name}</Link> : r.storeNumber}
                        <span>{item ? `${item.storage} · ${item.color}` : r.partNumber}</span>
                      </th>
                      <td>
                        <time dateTime={new Date(r.at).toISOString()}>{stamp(r.at)}</time>
                      </td>
                      <td>
                        {fmtLife(r.lowSec!, r.highSec!)}
                        <span>{r.exact ? "Two recorded bounds" : "Lower bound estimated"}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No closed listings available to sample. Sell-outs may still have occurred.</p>
        )}
        <p className={styles.note}>We may miss listings between checks. Devices sold are unknown. Cached up to a minute.</p>
        <Link href="/how-fast-does-iphone-duo-sell-out">Listing duration analysis →</Link>
      </section>
    );
  }
  const sample = await pickupStatus("us");
  return (
    <section id="evidence" className={styles.evidence} aria-labelledby="evidence-title">
      <p className={styles.label}>US stores · All tracked models</p>
      <h2 id="evidence-title">Age of each store’s latest check</h2>
      {sample.unknown ? (
        <p>Sample unavailable. Stock and delay remain unknown.</p>
      ) : (
        <>
          <p>
            Sampled <time dateTime={sample.at}>{stamp(sample.at)}</time>. Ages at sampling. Cached up to 30 seconds.
          </p>
          <dl className={styles.metrics}>
            <div>
              <dt>Checked within {FRESH_SEC}s</dt>
              <dd>
                {sample.answered} / {sample.stores}
              </dd>
            </div>
            <div>
              <dt>Median age</dt>
              <dd>{age(sample.medianAgeSec)}</dd>
            </div>
            <div>
              <dt>Oldest age</dt>
              <dd>{age(sample.oldestAgeSec)}</dd>
            </div>
            <div>
              <dt>No check recorded</dt>
              <dd>{sample.never}</dd>
            </div>
          </dl>
        </>
      )}
      <p className={styles.note}>
        {kind === "delay" ? "Alert delivery time is unmeasured. " : "This sample cannot establish accuracy. "}Individual
        configurations can be older. We exclude account, order and device delivery records.
      </p>
      <Link href="/apple-pickup-status">Pickup status report →</Link>
    </section>
  );
}
