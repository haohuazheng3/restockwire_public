import { consoles, models, item, routeLabel, shopNames, intervals } from "@/lib/ps5/catalog";
import { locationName, type Place } from "@/lib/ps5/places";
import { regions, geoIndex, scopedPath, storePath, townPath, localRetailerPath } from "@/lib/ps5/directory";
import { report, type Report, type SiteFacts, plural, status, zoneName } from "@/lib/ps5/report";
import { listingPath, localPath, methodPath, modelMethod, pricing } from "@/lib/ps5/paths";
import { sellerGuide, pathChecks } from "@/lib/ps5/buyer";
import { pageFor } from "@/lib/ps5/pages";
import { Chip, History, ModelSpecs, Stamp, StockTable, More, RetailerChecks, Stat } from "./Stock";
import { Lookup } from "./Search";
import { Icon } from "./Bits";

const address = (x: Place) => [x.address, x.city, x.state + " " + x.zip].filter(Boolean).join(", ");
const mode = (x: Place) => (x.shop === "target" ? "pickup" : "in-store");
function ModelTabs({ r }: { r: Report }) {
  const g = r.p.geo;
  if (!g && r.p.kind !== "stores") return null;
  const root = g?.path ?? localPath;
  return (
    <nav className="ps-chips" aria-label="PS5 edition at this location">
      <a href={root} aria-current={!r.p.model ? "page" : undefined}>
        All models
      </a>
      {models.map((m) => (
        <a href={scopedPath(root, m)} aria-current={m === r.p.model ? "page" : undefined} key={m}>
          {consoles[m].name}
        </a>
      ))}
    </nav>
  );
}
function LocationFilters({ r }: { r: Report }) {
  const { geo: g, model } = r.p;
  if (!g || g.store) return null;
  const choices = (["target", "costco"] as const).map((shop) => ({ shop, dest: localRetailerPath(g, shop) }));
  if (choices.some((x) => !x.dest)) return null;
  return (
    <nav className="ps-chips" aria-label="Stores by purchase option">
      <a href={scopedPath(g.basePath ?? g.path, model)} aria-current={!g.retailer ? "page" : undefined}>
        All stores
      </a>
      {choices.map(({ shop, dest }) => (
        <a href={scopedPath(dest!, model)} aria-current={g.retailer === shop ? "page" : undefined} key={shop}>
          <Icon name={shop === "target" ? "pickup" : "in-store"} size={15} />
          {shop === "target" ? "Target pickup" : "Costco walk-in"}
        </a>
      ))}
    </nav>
  );
}
export function StoreLookup({ r }: { r: Report }) {
  return (
    <section className="ps-panel ps-finder" id="stores">
      <div className="ps-between">
        <h2>Find {r.p.model ? consoles[r.p.model].name : "a PS5"} nearby</h2>
        {r.p.kind !== "stores" && <More href={scopedPath(localPath, r.p.model)}>Store directory</More>}
      </div>
      {r.p.kind === "stores" && <ModelTabs r={r} />}
      <Lookup model={r.p.model} />
      <p className="ps-small">
        Look up a specific Target for pickup or a Costco warehouse for walk-in stock. Store alerts on{" "}
        <a className="ps-link" href={pricing}>
          Plus
        </a>{" "}
        cover up to three eligible locations.
      </p>
    </section>
  );
}
function StoreCard({ facts, r }: { facts: SiteFacts & { distance?: number }; r: Report }) {
  const { site: t, open, checked, distance } = facts;
  const url = storePath(t);
  const method = mode(t),
    one = r.ms.length === 1 ? r.ms[0] : undefined;
  const latest = checked.reduce((n, a) => Math.max(n, a.data!.observed), 0);
  return (
    <article className="ps-branch">
      <a href={scopedPath(url, one)}>
        <div className="ps-between">
          <b>{locationName(t)}</b>
          <Icon name="next" size={15} />
        </div>
        <small>{address(t)}</small>
        <span className="ps-small ps-inline">
          {distance != null && <>{distance < 0.1 ? "<0.1" : distance.toFixed(1)} mi · </>}
          <Icon name={method} size={15} />
          {routeLabel[method]}
          {one && " · " + item(t.shop, one).sku}
        </span>
      </a>
      {one ? (
        <Chip now={r.s.at} data={facts.slots[0]?.data} />
      ) : (
        <div className="ps-edition-links">
          {facts.slots.map(({ offer: o, data: d }) => (
            <a
              key={o.key}
              href={scopedPath(url, o.model)}
              data-tone={open.some((x) => x.offer.model === o.model) ? "ok" : undefined}
            >
              <b>{o.model === "pro" ? "Pro" : o.model === "disc" ? "Disc" : "Digital"}</b> {status(d, r.s.at)}
            </a>
          ))}
        </div>
      )}
      {latest > 0 && (
        <small>
          Last report · <Stamp at={latest} />
        </small>
      )}
    </article>
  );
}
function Group({ rows, r }: { rows: SiteFacts[]; r: Report }) {
  return (
    <div className="ps-store-grid">
      {rows.map((x) => (
        <StoreCard key={x.site.key} facts={x} r={r} />
      ))}
    </div>
  );
}
export function RecentLocations({ r }: { r: Report }) {
  const hit = r.onShelf.slice(0, 6);
  if (!r.sites.length) return null;
  return (
    <section className="ps-panel">
      <div className="ps-between">
        <h2>{hit.length ? "Local availability" : "Local checks"}</h2>
        <More href={r.p.kind === "stores" ? "#areas" : scopedPath(localPath, r.p.otherModel ? undefined : r.p.model)}>
          All locations
        </More>
      </div>
      {hit.length ? (
        <Group rows={hit} r={r} />
      ) : (
        <p>
          No store has reported stock for this selection recently. Check the exact store and model before making a trip.
        </p>
      )}
      <p className="ps-small">
        {r.sites.some((x) => x.site.shop === "costco") && "Call Costco to verify bundle stock. "}
        {r.sites.some((x) => x.site.shop === "target") && "For Target, wait for pickup confirmation. "}A store listing
        is never a reservation.
      </p>
    </section>
  );
}
function StoreAddress({ r, place: a }: { r: Report; place: Place }) {
  const target = a.shop === "target",
    way = mode(a),
    rate = intervals(a.shop, way);
  const url =
    "https://www.google.com/maps/dir/?api=1&destination=" +
    encodeURIComponent(locationName(a).split(" #")[0] + ", " + address(a));
  const phone = a.phone?.replace(/\D/g, "");
  const label = locationName(a);
  return (
    <section className="ps-panel" id="store">
      <div className="ps-between">
        <h2>{label}</h2>
        <More href={a.url}>Store &amp; hours</More>
      </div>
      <address className="ps-address">
        <Icon name="site" />
        {address(a)}
      </address>
      <p className="ps-small">
        {a.county ? a.county + " · " : ""}
        {zoneName(a)}
      </p>
      <div className="ps-buttons">
        <a className="btn btn-secondary btn-sm" href={url} target="_blank" rel="noreferrer">
          Directions <span aria-hidden="true">↗</span>
        </a>
        {phone ? (
          <a href={"tel:+" + (phone.length === 10 ? "1" : "") + phone} className="ps-link">
            <Icon name="phone" size={15} />
            {a.phone}
          </a>
        ) : (
          <More href={a.url}>Find warehouse phone</More>
        )}
        <More href={scopedPath(townPath(a), r.p.model)}>All stores in {geoIndex.get(townPath(a))?.city ?? a.city}</More>
      </div>
      <dl className="ps-metrics">
        <Stat
          title={target ? "Target store" : "Costco warehouse"}
          value={"#" + a.id}
          detail={a.city + ", " + a.state}
        />
        <Stat
          title="Check type"
          icon={way}
          value={target ? "Pickup" : "Walk-in"}
          detail={target ? (a.pickup ? "Pickup service listed" : "Verify service with store") : "Bundle inventory"}
        />
        <Stat title="Public checks" value="Through the day" detail="Fixed schedule" />
        <Stat
          title="Plus checks"
          value={rate.paid < rate.regular ? "Faster" : "Same schedule"}
          detail="If eligible and selected"
        />
      </dl>
      <p>
        {target
          ? "Set " +
            label +
            " as your store before looking for the pickup button. " +
            (a.drive
              ? "This store lists Drive Up. Confirm the console is eligible before choosing it."
              : "Confirm the collection instructions in the order.")
          : "Ask for warehouse #" +
            a.id +
            " and " +
            (r.ms.length === 1 ? "bundle " + item("costco", r.ms[0]).sku : "the bundle number below") +
            ". The warehouse may report low stock without saying how many are left."}
      </p>
      <ModelTabs r={r} />
    </section>
  );
}
function Nearby({ r }: { r: Report }) {
  const g = r.p.geo!;
  return (
    <section className="ps-panel">
      <div className="ps-between">
        <h2>{g.store ? "Other stores nearby" : "Outside " + g.city}</h2>
        <More href={localPath}>Change location</More>
      </div>
      {r.nearby.length ? (
        <>
          <Group rows={r.nearby} r={r} />
          <p className="ps-small">
            Up to eight alternatives within 25 miles of{" "}
            {g.store ? g.name : "the center of the stores listed in " + g.city}. Straight-line estimates, with recent
            availability first.{" "}
            {g.store?.estimated || r.nearby.some((x) => x.site.estimated) ? "Some locations use a ZIP center. " : ""}
            Check driving directions before you leave.
          </p>
        </>
      ) : (
        <p>
          We found no other listed stores within 25 miles of {g.store ? g.name : g.city}. Compare the shipping listings
          below or search a different ZIP.
        </p>
      )}
    </section>
  );
}
function Branches({ r }: { r: Report }) {
  const { p, sites } = r,
    g = p.geo;
  const children = g?.children ?? regions;
  const allStates = !g;
  const index = new Map(sites.map((f) => [f.site.key, f]));
  const label = allStates
    ? "Choose a state or territory"
    : g.subdivisions
      ? (g.subdivisions === "boroughs" ? "Boroughs in " : "Neighborhoods in ") + g.city
      : g.level === "state"
        ? "Cities in " + g.name
        : "Stores in " + g.name;
  return (
    <section className="ps-panel" id="areas">
      <div className="ps-between">
        <h2>{label}</h2>
        <span className="ps-chip">{children.length}</span>
      </div>
      {g && <ModelTabs r={r} />}
      {g?.level === "city" && !g.subdivisions ? (
        <Group rows={sites} r={r} />
      ) : (
        <div className="ps-areas">
          {children.map((child) => {
            const rows = child.sites.map((t) => index.get(t.key));
            const targets = child.sites.filter((t) => t.shop === "target").length,
              costco = child.sites.length - targets;
            const has = rows.filter((x) => x?.open.length).length;
            const desc = [targets ? targets + " Target" : "", costco ? costco + " Costco" : ""]
              .filter(Boolean)
              .join(" · ");
            return (
              <a className="ps-area" key={child.path} href={scopedPath(child.path, p.model)}>
                <span className="ps-copy">
                  <b>{allStates || child.store ? child.name : child.city}</b>
                  <small>{desc}</small>
                  {has > 0 && <span className="ps-found">{plural(has, "store") + " with stock"}</span>}
                </span>
                <Icon name="next" size={14} />
              </a>
            );
          })}
        </div>
      )}
    </section>
  );
}
function AreaSummary({ r }: { r: Report }) {
  const area = r.p.geo!.name;
  return (
    <section className="ps-panel">
      <h2>Buying options in {area}</h2>
      <LocationFilters r={r} />
      <div className="ps-options-summary">
        {(["target", "costco"] as const).map((shop) => {
          const stores = r.sites.filter((x) => x.site.shop === shop);
          if (!stores.length) return null;
          const way = mode(stores[0].site);
          return (
            <div className="ps-option-story" key={shop}>
              <h3 className="ps-inline">
                <Icon name={way} />
                {shopNames[shop]} · {routeLabel[way]}
              </h3>
              <p>
                {plural(stores.length, shop === "target" ? "store" : "warehouse")} listed. {pathChecks[way].next}
              </p>
              {r.p.geo?.retailer && (
                <p>
                  {pathChecks[way].test} {pathChecks[way].tip}
                </p>
              )}
              {r.ms.map((m) => {
                const local = stores.map((x) => x.slots.find((c) => c.offer.model === m)!).filter(Boolean);
                const hits = stores.filter((x) => x.open.some((c) => c.offer.model === m));
                const count = local.filter((a) => a.data).length;
                const heading = hits.length
                  ? plural(hits.length, "store") + " with stock"
                  : count
                    ? "No confirmed stock"
                    : "Tracking";
                return (
                  <a className="ps-row" key={m} href={listingPath(m, shop)}>
                    <span className="ps-copy">
                      <b>{consoles[m].name}</b>
                      <small>
                        {sellerGuide[shop].alias} {item(shop, m).sku}
                      </small>
                    </span>
                    <span className="ps-copy ps-right">
                      <small className={hits.length ? "ps-found" : ""}>{heading}</small>
                      {count > 0 && <small>{plural(count, "report")}</small>}
                    </span>
                  </a>
                );
              })}
            </div>
          );
        })}
      </div>
      <p className="ps-small">
        An edition without a store record shows no status. An online quote cannot verify local availability.
      </p>
    </section>
  );
}
function ShippingElsewhere({ r }: { r: Report }) {
  const m = r.p.model,
    base = pageFor(m ? modelMethod(m, "shipping") : methodPath("shipping"))!;
  const full = report(base, r.s);
  // Show the best option for each selected model before leading to the full table.
  const picks = r.ms.map((id) => {
    const rows = full.shipment.filter((c) => c.offer.model === id);
    return full.available.find((c) => c.offer.model === id) ?? rows.find((c) => c.data) ?? rows[0];
  });
  const choices = m ? full.shipment : picks;
  return (
    <>
      <StockTable
        r={full}
        cells={choices}
        title={m ? "Compare US shipping" : "Shipping alternatives by edition"}
        compact
      />
      <div className="ps-footlink">
        <More href={base.path}>All US shipping listings</More>
      </div>
    </>
  );
}
export function Local({ r }: { r: Report }) {
  const g = r.p.geo,
    a = g?.store;
  if (!g)
    return (
      <>
        <StoreLookup r={r} />
        <RecentLocations r={r} />
        <Branches r={r} />
        <History r={r} />
      </>
    );
  if (!a)
    return (
      <>
        <AreaSummary r={r} />
        {(g.level === "state" || g.subdivisions) && !!r.onShelf.length && <RecentLocations r={r} />}
        <Branches r={r} />
        {g.subdivisions && (
          <section className="ps-panel">
            <h2>All stores in {g.city}</h2>
            <Group rows={r.sites} r={r} />
          </section>
        )}
        {g.level === "city" && <Nearby r={r} />}
        <History r={r} />
        <StoreLookup r={r} />
        <ShippingElsewhere r={r} />
      </>
    );
  return (
    <>
      <StoreAddress r={r} place={a} />
      <StockTable
        r={r}
        cells={r.local}
        title={a.shop === "target" ? "Pickup by item number" : "Warehouse bundle inventory"}
      />
      {r.p.model && <ModelSpecs m={r.p.model} shop={a.shop} />}
      <Nearby r={r} />
      <History r={r} />
      <RetailerChecks seller={a.shop} method={mode(a)} model={r.p.model} />
      <ShippingElsewhere r={r} />
      <StoreLookup r={r} />
    </>
  );
}
