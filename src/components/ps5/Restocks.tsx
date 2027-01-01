import { consoles, label, models } from "@/lib/ps5/catalog";
import { regions, restockPath, scopedPath, storePath, townPath } from "@/lib/ps5/directory";
import { locationName } from "@/lib/ps5/places";
import type { Report } from "@/lib/ps5/report";
import { BLOCKS } from "@/lib/ps5/restocks";
import { History, More, Stamp } from "./Stock";

/** When in the day restocks were first seen: six four-hour parts, store time. Drawn once there are enough to say. */
function Clock({ r }: { r: Report }) {
  const shape = r.lines?.shape;
  if (!shape || shape.peak === null) return null;
  const max = Math.max(...shape.byBlock);
  return (
    <section className="ps-panel" id="times">
      <h2>When restocks were first seen</h2>
      <ol className="ps-clock" aria-label="Restocks by part of the day, local store time">
        {BLOCKS.map((name, i) => (
          <li key={name} className={i === shape.peak ? "is-peak" : undefined}>
            <div>
              {shape.byBlock[i] > 0 && <b>{shape.byBlock[i]}</b>}
              <i style={{ height: Math.max(3, Math.round((shape.byBlock[i] / max) * 108)) + "px" }} />
            </div>
            <span>{name}</span>
          </li>
        ))}
      </ol>
      <p className="ps-small">
        Each store’s local time. It shows when a store’s status was first seen to change, which can be after the change
        itself.
      </p>
    </section>
  );
}
function Stores({ r }: { r: Report }) {
  const shape = r.lines?.shape,
    g = r.p.geo!;
  if (!shape?.n) return null;
  const rows = shape.stores.slice(0, 30);
  const towns = new Map<string, { name: string; n: number }>();
  for (const t of shape.stores) {
    const path = townPath(t.place);
    towns.set(path, { name: t.place.city, n: (towns.get(path)?.n ?? 0) + t.n });
  }
  const cities = [...towns].sort((a, b) => b[1].n - a[1].n || a[1].name.localeCompare(b[1].name)).slice(0, 18);
  return (
    <section className="ps-panel" id="stores">
      <div className="ps-between">
        <h2>Stores with a restock on record</h2>
        <More href={g.path}>All stores in {g.name}</More>
      </div>
      <table className="ps-data">
        <caption className="sr-only">Stores in {g.name} with a PS5 restock on record, most restocks first</caption>
        <thead>
          <tr>
            <th>Store</th>
            <th>Restocks</th>
            <th>Consoles</th>
            <th>Latest</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.place.key}>
              <th scope="row">
                <a href={storePath(t.place)}>{locationName(t.place)}</a>
                <small>
                  {t.place.city}, {t.place.state}
                </small>
              </th>
              <td>{t.n === 1 ? "1 restock" : t.n + " restocks"}</td>
              <td>
                {models
                  .filter((m) => t.models.includes(m))
                  .map((m) => consoles[m].name)
                  .join(", ")}
              </td>
              <td>
                <Stamp at={t.last} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {shape.stores.length > rows.length && (
        <p className="ps-small">
          {shape.stores.length - rows.length} more stores have one on record. Each store page lists its own.
        </p>
      )}
      {cities.length > 1 && (
        <>
          <p className="ps-small">By city:</p>
          <nav className="ps-chips" aria-label={"Cities in " + g.name + " with a restock on record"}>
            {cities.map(([path, c]) => (
              <a key={path} href={path}>
                {c.name} · {c.n}
              </a>
            ))}
          </nav>
        </>
      )}
    </section>
  );
}
function Consoles({ r }: { r: Report }) {
  const shape = r.lines?.shape,
    g = r.p.geo!;
  if (!shape || shape.byModel.length < 2) return null;
  return (
    <section className="ps-panel" id="consoles">
      <h2>Restocks by console</h2>
      <table className="ps-data">
        <caption className="sr-only">PS5 restocks on record in {g.name} by console</caption>
        <thead>
          <tr>
            <th>Console</th>
            <th>Restocks</th>
            <th>Stores</th>
            <th>Latest</th>
          </tr>
        </thead>
        <tbody>
          {shape.byModel.map((c) => (
            <tr key={c.m}>
              <th scope="row">
                <a href={scopedPath(g.path, c.m)}>{label(c.m)}</a>
                <small>Stores in {g.name}</small>
              </th>
              <td>{c.n === 1 ? "1 restock" : c.n + " restocks"}</td>
              <td>{c.stores === 1 ? "1 store" : c.stores + " stores"}</td>
              <td>
                <Stamp at={c.last} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
/** Every state's restock record. */
export function RestockStates({ current }: { current?: string }) {
  return (
    <section className="ps-panel" id="states">
      <h2>Restocks by state</h2>
      <nav className="ps-chips" aria-label="PS5 restock record by state">
        {regions.map((g) => (
          <a key={g.path} href={restockPath(g)} aria-current={restockPath(g) === current ? "page" : undefined}>
            {g.name}
          </a>
        ))}
      </nav>
      <p className="ps-small">Each page lists the stores of one state that restocked, and when in the day.</p>
    </section>
  );
}
/** A state's restock record: when, where and which console. */
export function AreaRestocks({ r }: { r: Report }) {
  const g = r.p.geo!,
    a = r.area;
  return (
    <>
      <Clock r={r} />
      <Stores r={r} />
      <Consoles r={r} />
      <History r={r} />
      <section className="ps-panel" id="checked">
        <div className="ps-between">
          <h2>Stores in {g.name}</h2>
          <More href={g.path}>Find a PS5 in {g.name}</More>
        </div>
        <p>
          {[
            a?.targets ? a.targets.toLocaleString("en-US") + " Target " + (a.targets === 1 ? "store" : "stores") : "",
            a?.warehouses
              ? a.warehouses.toLocaleString("en-US") + " Costco " + (a.warehouses === 1 ? "warehouse" : "warehouses")
              : "",
          ]
            .filter(Boolean)
            .join(" and ")}{" "}
          in {g.name} have their own page with the current pickup or shelf status of each console.
        </p>
      </section>
      <RestockStates current={r.p.path} />
    </>
  );
}
