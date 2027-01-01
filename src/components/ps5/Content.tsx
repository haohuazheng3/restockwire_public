import {
  consoles,
  models,
  sellers,
  shopNames,
  label,
  item,
  routeLabel,
  routes,
  intervals,
  fastChecks,
  localRoute,
  psRoot,
  psAccount,
  usPrices,
  type Model,
  fastSeconds,
} from "@/lib/ps5/catalog";
import { TierNote } from "@/components/site/TierNote";
import { corePages, crumbs, topics, type Topic, type PageSpec, pageFor } from "@/lib/ps5/pages";
import { answer, type Report, retailList, storeTime } from "@/lib/ps5/report";
import { allQuestions, recordFacts, recordSubject } from "@/lib/ps5/record";
import { Reports } from "./Reports";
import { storeModels } from "@/lib/ps5/selection";
import { guides, pathChecks, sellerGuide, type Pair } from "@/lib/ps5/buyer";
import { scopedPath, townPath, areaPath, restockPath, stateOf } from "@/lib/ps5/directory";
import {
  us,
  pricing,
  retailPath,
  catalogPath,
  helpRoot,
  compareRoot,
  consolePath,
  retailerPath,
  listingPath,
  historyPath,
  historyRoot,
  priceRoot,
  localPath,
  routeRoot,
  methodPath,
  compareModels,
  compareShops,
  modelMethod,
} from "@/lib/ps5/paths";
import { SetupLink, ConsoleImage, Icon, type IconName, type Seed, plans, PlanCard } from "./Bits";
import { SetupHost } from "./Host";
import { ModelDeck, ModelSpecs, StockTable, RetailerChecks, History, PriceGrid, Stat, Stamp, More } from "./Stock";
import { Local, RecentLocations, StoreLookup } from "./Local";
import { AreaRestocks, RestockStates } from "./Restocks";

const links: [string, string, IconName][] = [
  [psRoot, "Live", "bolt"],
  [catalogPath, "Models", "consoles"],
  [retailPath, "Retailers", "in-store"],
  [localPath, "Nearby", "site"],
  [priceRoot, "Prices", "price"],
  [historyRoot, "History", "history"],
  [compareRoot, "Compare", "compare"],
  [routeRoot, "Ways to buy", "shipping"],
  [helpRoot, "Guides", "help"],
  [pricing, "Plans", "bell"],
];
function Trail({ p }: { p: PageSpec }) {
  const parts = crumbs(p);
  return (
    <nav className="ps-crumb" aria-label="Breadcrumb">
      {parts.map(({ name, href }, i) => (
        <span key={href}>
          {i > 0 && <Icon name="next" size={12} />}
          {href === p.path ? <span aria-current="page">{name}</span> : <a href={href}>{name}</a>}
        </span>
      ))}
    </nav>
  );
}
function Browse({ p }: { p: PageSpec }) {
  return (
    <nav aria-label="Explore PS5" className="ps-browse">
      {links.map(([path, name, icon]) => {
        const active = path === p.path || (path !== psRoot && p.path.startsWith(path + "/"));
        return (
          <a key={path} href={path} aria-current={active ? (path === p.path ? "page" : "location") : undefined}>
            <Icon name={icon} size={16} />
            {name}
          </a>
        );
      })}
    </nav>
  );
}
function headLabel(p: PageSpec) {
  if (p.geo?.store) return shopNames[p.geo.store.shop] + " · #" + p.geo.store.id;
  if (p.geo) return p.geo.level === "city" ? p.geo.name : p.geo.region + " · US";
  if (p.kind === "live") return "United States";
  if (p.kind === "pricing") return "Monthly membership";
  if (p.kind === "guide" || p.kind === "guides") return "PS5 guide";
  if (p.kind === "prices") return "Price guide · US";
  if (p.kind === "history") return "Restock history · US";
  if (p.kind === "compare") return "PS5 comparison";
  if (p.route) return routeLabel[p.route] + " · US";
  return p.seller ? shopNames[p.seller] + " · US" : "PlayStation 5 · US";
}
function heroSeed(p: PageSpec, canUseStore: boolean): Seed {
  const place = p.geo?.store;
  return {
    m: p.otherModel ? undefined : p.model,
    s: p.otherSeller ? undefined : p.seller,
    local: canUseStore ? place?.key : undefined,
    zip: place?.zip,
    route: p.route,
    plan:
      p.kind === "geo" ||
      p.kind === "stores" ||
      (p.route && localRoute(p.route)) ||
      (p.seller === "costco" && !p.otherSeller)
        ? 8
        : undefined,
  };
}
function Intro({ r }: { r: Report }) {
  const { p } = r;
  const buy = p.kind !== "guide" && p.kind !== "guides" && p.kind !== "pricing";
  const m = p.model && !p.otherModel ? p.model : null;
  const local = Boolean(
    p.geo || p.kind === "stores" || (p.route && localRoute(p.route)) || (p.seller === "costco" && !p.otherSeller),
  );
  const seen =
    buy &&
    r.latest > 0 &&
    p.kind !== "catalog" &&
    p.kind !== "compare" &&
    p.kind !== "route-index" &&
    !(p.geo?.store && p.model);
  const image = m && p.kind !== "history" && p.kind !== "prices";
  // A store that can be ticked in setup, from the catalogue alone. The last stock check never decides it.
  const selectable = !!p.geo?.store && storeModels(p.geo.store).length > 0;
  return (
    <header className={"ps-intro" + (p.kind === "live" ? " is-live" : "")}>
      <div className="ps-head-copy">
        <div className="ps-eye">
          <Icon name={p.geo ? "site" : p.route || "consoles"} size={16} />
          {headLabel(p)}
        </div>
        <h1>{p.heading}</h1>
        <p className="ps-answer">{answer(r)}</p>
        <TierNote seconds={fastSeconds} />
        {seen && (
          <div className="ps-asof">
            {p.geo?.store ? (
              <>
                Local store time ·{" "}
                <time dateTime={new Date(r.latest).toISOString()}>{storeTime(p.geo.store, r.latest)}</time>
              </>
            ) : (
              <>
                Latest public check · <Stamp at={r.latest} />
              </>
            )}
          </div>
        )}
        {buy && (
          <div className="ps-buttons">
            <SetupLink seed={heroSeed(p, selectable)}>
              {p.geo?.store && !selectable ? "Check other stores" : "Set up alerts"}
            </SetupLink>
            <More href={pricing}>{local ? "Local alerts · $8/mo" : "Plans from $5/mo"}</More>
            {p.kind === "live" && (
              <a href={localPath} className="ps-link">
                <Icon name="site" size={15} />
                Find nearby
              </a>
            )}
          </div>
        )}
      </div>
      {image && (
        <div className="ps-product">
          <ConsoleImage model={m} priority />
          <small>
            {label(m)} · {retailList(m)} US list{p.seller === "costco" ? " before extras" : ""}
          </small>
        </div>
      )}
    </header>
  );
}
function AllRetailers({ r }: { r: Report }) {
  return (
    <section className="ps-panel" id="retailers">
      <div className="ps-between">
        <h2>Retailers &amp; buying options</h2>
        <More href={compareRoot}>Compare stores</More>
      </div>
      <div className="ps-retailers">
        {r.shops.map((shop) => {
          const methods = item(shop, "disc").paths;
          const good = r.available.filter((c) => c.offer.shop === shop),
            local = r.onShelf.filter((x) => x.site.shop === shop);
          const found = [
            ...new Set([...good.map((c) => c.offer.model), ...local.flatMap((x) => x.open.map((c) => c.offer.model))]),
          ];
          return (
            <article className="ps-option-story" key={shop}>
              <a href={retailerPath(shop)} className="ps-between">
                <h3>{shopNames[shop]}</h3>
                <Icon name="next" size={15} />
              </a>
              <div className="ps-small">{methods.map((r) => routeLabel[r]).join(" · ")}</div>
              <p>{sellerGuide[shop].lead}</p>
              <div className="ps-chips">
                {r.ms.map((m) => (
                  <a key={m} href={listingPath(m, shop)}>
                    {found.includes(m) && <i className="ps-green" />}
                    {consoles[m].name.replace("PS5 Slim ", "").replace("PS5 ", "")}
                  </a>
                ))}
              </div>
              <More href={historyPath(undefined, shop)}>Stock history</More>
            </article>
          );
        })}
      </div>
      <p className="ps-small">
        A green dot means a reported shipping or local option for that edition. Verify the method and seller on the
        listing.
      </p>
    </section>
  );
}
function Methods({ r }: { r: Report }) {
  const ids = r.p.route ? [r.p.route] : routes;
  return (
    <section className="ps-panel" id="methods">
      <div className="ps-between">
        <h2>{r.p.route ? "How " + routeLabel[r.p.route].toLowerCase() + " works" : "Which buying option fits?"}</h2>
        <More href={helpRoot + "/stock-checks"}>Check times</More>
      </div>
      <div className="ps-options-summary">
        {ids.map((route) => {
          const shops = r.shops.filter((s) => item(s, "disc").paths.includes(route));
          if (!shops.length) return null;
          const c = pathChecks[route];
          return (
            <div className="ps-option-story" key={route}>
              <h3 className="ps-inline">
                <Icon name={route} />
                {routeLabel[route]}
              </h3>
              <p>{c.decision}</p>
              {r.p.route && <p>{c.test}</p>}
              <p className="ps-small">{c.tip}</p>
              <div className="ps-chips">
                {shops.map((s) => {
                  const m = r.p.model;
                  const base = m ? listingPath(m, s) : retailerPath(s);
                  const path = base + (item(s, "disc").paths.length > 1 ? "/" + route : "");
                  return (
                    <a key={s} href={path === r.p.path ? base : path}>
                      {shopNames[s]}
                    </a>
                  );
                })}
              </div>
              {!r.p.route && <More href={methodPath(route)}>View {routeLabel[route].toLowerCase()} checks</More>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
function Rates() {
  return (
    <section className="ps-panel">
      <h2>Stock check schedule</h2>
      <p>Monitored member listings are checked {fastChecks}. Public listings follow a slower schedule.</p>
      <table className="ps-rate-table">
        <caption className="sr-only">Which purchase options are checked faster for members</caption>
        <thead>
          <tr>
            <th>Retailer</th>
            <th>Option</th>
            <th>Faster for members</th>
          </tr>
        </thead>
        <tbody>
          {sellers.flatMap((s) =>
            item(s, "disc").paths.map((route) => {
              const rate = intervals(s, route);
              return (
                <tr key={s + route}>
                  <th scope="row">
                    <a href={retailerPath(s)}>{shopNames[s]}</a>
                  </th>
                  <td>
                    <a href={methodPath(route)}>{routeLabel[route]}</a>
                  </td>
                  <td>{rate.paid < rate.regular ? (localRoute(route) ? "Plus" : "Yes") : "No"}</td>
                </tr>
              );
            }),
          )}
        </tbody>
      </table>
      <p className="ps-small">
        Faster checks apply to supported listings and matching stores. A store without a verified result is excluded
        from local sign-up. Best Buy Slim listings without inventory fields receive a slower coverage check only. Some
        sources cache results. A check interval does not guarantee notification speed.
      </p>
    </section>
  );
}
function Compare({ r }: { r: Report }) {
  const { p, ms, shops } = r;
  const model = p.otherModel,
    shop = p.otherSeller;
  if (!model && !shop)
    return (
      <>
        <ModelDeck r={r} detail />
        <section className="ps-panel">
          <h2>Compare two editions</h2>
          {models.flatMap((a, i) =>
            models.slice(i + 1).map((b) => (
              <a href={compareModels(a, b)} className="ps-row" key={a + b}>
                <span className="ps-copy">
                  <b>
                    {consoles[a].name} vs {consoles[b].name}
                  </b>
                  <small>
                    {retailList(a)} · {retailList(b)}
                  </small>
                </span>
                <Icon name="next" size={16} />
              </a>
            )),
          )}
        </section>
        <section className="ps-panel">
          <h2>Compare PS5 retailers</h2>
          {sellers.slice(0, -1).map((a, i) => (
            <div className="ps-row ps-compare-choices" key={a}>
              <b>{shopNames[a]}</b>
              <div className="ps-chips">
                {sellers.slice(i + 1).map((b) => (
                  <a key={b} href={compareShops(a, b)}>
                    vs {shopNames[b]}
                  </a>
                ))}
              </div>
            </div>
          ))}
        </section>
      </>
    );
  if (model)
    return (
      <>
        <ModelDeck r={r} detail />
        <section className="ps-panel">
          <h2>What changes between these editions?</h2>
          <table className="ps-rate-table">
            <caption className="sr-only">Hardware and US pricing side by side</caption>
            <thead>
              <tr>
                <th>Feature</th>
                {ms.map((m) => (
                  <th key={m}>{consoles[m].name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  "US list price",
                  "Storage",
                  "Disc drive",
                  "Sony code",
                  "Shipping listings available",
                  "Local reports",
                ] as const
              ).map((name, idx) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  {ms.map((m) => {
                    const c = consoles[m];
                    return (
                      <td key={m}>
                        {
                          [
                            retailList(m),
                            c.capacity,
                            m === "disc" ? "Included" : "Optional",
                            c.sku,
                            r.available.filter((x) => x.offer.model === m).length,
                            r.onShelf.filter((a) => a.open.some((x) => x.offer.model === m)).length,
                          ][idx]
                        }
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="ps-buttons">
            <More href={usPrices}>Sony prices</More>
            <More href={helpRoot + "/disc-drive"}>Disc drive guide</More>
          </div>
        </section>
        <StockTable r={r} />
        <RecentLocations r={r} />
        <History r={r} />
      </>
    );
  return (
    <>
      <div className="ps-pair">
        {shops.map((s) => {
          const changes = r.history.filter((d) => d.key.startsWith(s + ":"));

          const goods = r.available.filter((o) => o.offer.shop === s);
          return (
            <section className="ps-panel" key={s}>
              <div className="ps-between">
                <h2>{shopNames[s]}</h2>
                <More href={retailerPath(s)}>All editions</More>
              </div>
              <p>{sellerGuide[s].lead}</p>
              <div className="ps-small">{sellerGuide[s].caveat}</div>
              <dl className="ps-metrics">
                <Stat
                  title={s === "costco" ? "Local reports" : "Shipping offers"}
                  value={s === "costco" ? r.onShelf.filter((a) => a.site.shop === s).length : goods.length}
                  detail="Positive now"
                />
                <Stat title="History" value={changes.length} detail="Public records" />
              </dl>
              <div className="ps-chips">
                {ms.map((m) => (
                  <a href={listingPath(m, s)} key={m}>
                    {consoles[m].name}
                  </a>
                ))}
              </div>
              <More href={historyPath(undefined, s)}>View {shopNames[s]} history</More>
            </section>
          );
        })}
      </div>
      <StockTable r={r} />
      {!!r.sites.length && (
        <>
          <RecentLocations r={r} />
          <StoreLookup r={r} />
        </>
      )}
      <History r={r} />
    </>
  );
}

function Guides({ p }: { p: PageSpec }) {
  if (!p.topic)
    return (
      <>
        {(
          [
            ["Choosing a console", ["disc-drive", "bundles", "third-party-sellers"]],
            ["Buying at the right time", ["pickup-vs-in-store", "price-limits", "stock-checks"]],
            ["Using your membership", ["how-alerts-work", "phone-push", "membership"]],
          ] as [string, Topic[]][]
        ).map(([heading, list]) => (
          <section key={heading} className="ps-panel">
            <h2>{heading}</h2>
            {list.map((t) => (
              <a key={t} className="ps-row" href={helpRoot + "/" + t}>
                <span className="ps-copy">
                  <b>{topics[t]}</b>
                  <small>{guides[t].answer.split(". ")[0].replace(/\.$/, "")}.</small>
                </span>
                <Icon name="next" size={16} />
              </a>
            ))}
          </section>
        ))}
      </>
    );
  const guide = guides[p.topic];
  return (
    <>
      <article className="ps-panel ps-article">
        {guide.steps.map(([h, a]) => (
          <section key={h}>
            <h2>{h}</h2>
            <p>{a}</p>
          </section>
        ))}
        <div className="ps-buttons">
          {guide.links.map(([name, url]) => (
            <More key={url} href={url}>
              {name}
            </More>
          ))}
        </div>
      </article>
      {p.topic === "stock-checks" && <Rates />}
      {p.topic === "how-alerts-work" && (
        <div className="ps-inline">
          <SetupLink />
          <More href={pricing}>Compare plans</More>
        </div>
      )}
    </>
  );
}
function Membership() {
  return (
    <>
      <div className="ps-plans">
        {plans.map((tier) => (
          <PlanCard tier={tier} key={tier}>
            <SetupLink seed={{ plan: tier }}>{tier === 5 ? "Choose consoles" : "Check nearby stores"}</SetupLink>
          </PlanCard>
        ))}
      </div>
      <section className="ps-panel">
        <h2>Which plan fits?</h2>
        <div className="ps-options-summary">
          <div className="ps-option-story">
            <h3>Standard · $5/month</h3>
            <p>
              Choose Standard if you want a console shipped to your home. Set one price limit or a different amount for
              each edition. A third-party marketplace offer won’t trigger a retail alert.
            </p>
          </div>
          <div className="ps-option-story">
            <h3>Plus · $8/month</h3>
            <p>
              Add a ZIP to see eligible stores. Target pickup needs an online order. Costco is a walk-in alert with no
              guaranteed price. Choose Standard if you cannot travel to a store.
            </p>
          </div>
        </div>
        <p>
          Monthly in US dollars. Cancel from{" "}
          <a href={psAccount} className="ps-link">
            My PS5 alerts
          </a>{" "}
          before renewal. Buying a console does not stop billing. Alerts do not place orders or guarantee stock.
        </p>
        <div className="ps-buttons">
          <More href={helpRoot + "/membership"}>Plan changes</More>
          <More href="/refunds">Refunds</More>
          <More href="/terms">Terms</More>
        </div>
      </section>
      <Rates />
    </>
  );
}
function HistoryLinks({ p }: { p: PageSpec }) {
  return (
    <section className="ps-panel">
      <h2>Explore stock history</h2>
      <nav className="ps-chips" aria-label="Restock history by edition or retailer">
        {[
          ["All editions", historyRoot],
          ...models.map((m) => [consoles[m].name, historyPath(m)]),
          ...sellers.map((s) => [shopNames[s], historyPath(undefined, s)]),
        ].map(([name, path]) => (
          <a href={path} key={path} aria-current={p.path === path ? "page" : undefined}>
            {name}
          </a>
        ))}
      </nav>
      {(p.model || p.seller) && (
        <nav className="ps-chips" aria-label="Restock history of one edition at one retailer">
          {(p.model && p.seller
            ? [
                ...models
                  .filter((m) => m !== p.model)
                  .map((m) => [consoles[m].name + " at " + shopNames[p.seller!], historyPath(m, p.seller)]),
                ...sellers
                  .filter((s) => s !== p.seller)
                  .map((s) => [consoles[p.model!].name + " at " + shopNames[s], historyPath(p.model, s)]),
              ]
            : p.model
              ? sellers.map((s) => [consoles[p.model!].name + " at " + shopNames[s], historyPath(p.model, s)])
              : models.map((m) => [consoles[m].name + " at " + shopNames[p.seller!], historyPath(m, p.seller)])
          ).map(([name, path]) => (
            <a href={path} key={path}>
              {name}
            </a>
          ))}
        </nav>
      )}
      <p className="ps-small">
        Look at the edition, seller and purchase option together. A queue opening, pickup result and shipping offer can
        happen separately.
      </p>
    </section>
  );
}
// Dated sentences from the public readings. One line alone repeats the
// answer above it, so the block needs two.
function OnRecord({ r }: { r: Report }) {
  const facts = recordFacts(r);
  if (facts.length < 2) return null;
  // A city or store page leads on to the record of its whole state.
  const state = r.p.kind === "geo" && r.p.geo ? stateOf(r.p.geo) : undefined;
  return (
    <section className="ps-panel ps-record" id="record">
      {state ? (
        <div className="ps-between">
          <h2>On record · {recordSubject(r)}</h2>
          <More href={restockPath(state)}>{state.name} restocks</More>
        </div>
      ) : (
        <h2>On record · {recordSubject(r)}</h2>
      )}
      <ul>
        {facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>
      <p className="ps-small">
        Public readings in Eastern time. A listed price or an earlier window doesn’t confirm stock now.{" "}
        <a href={helpRoot + "/stock-checks"}>How these checks work</a>
      </p>
    </section>
  );
}
function PurchaseOptions({ r }: { r: Report }) {
  const { p } = r,
    s = p.seller,
    m = p.model;
  if (!s) return <Methods r={r} />;
  return <RetailerChecks seller={s} model={m} method={p.route} />;
}
function MainSections({ r }: { r: Report }) {
  const { p } = r,
    m = p.model,
    s = p.seller;
  switch (p.kind) {
    case "guide":
    case "guides":
      return <Guides p={p} />;
    case "pricing":
      return <Membership />;
    case "geo":
    case "stores":
      return <Local r={r} />;
    case "compare":
      return <Compare r={r} />;
    case "prices":
      return (
        <>
          <PriceGrid r={r} />
          <StockTable r={r} cells={r.shipment} />
          <History r={r} />
        </>
      );
    case "history":
      if (p.geo) return <AreaRestocks r={r} />;
      return (
        <>
          <HistoryLinks p={p} />
          <History r={r} />
          <StockTable r={r} />
          {s === "costco" && <RecentLocations r={r} />}
          {p.path === historyRoot && <RestockStates />}
        </>
      );
    case "catalog":
      return (
        <>
          <ModelDeck r={r} detail />
          <CompareCards />
          <PriceGrid r={r} />
        </>
      );
    case "route-index":
      return (
        <>
          <Methods r={r} />
          <Rates />
          <StoreLookup r={r} />
        </>
      );
    case "retailers":
      return (
        <>
          <AllRetailers r={r} />
          <Rates />
          <RecentLocations r={r} />
        </>
      );
    case "country":
      return (
        <>
          <AllRetailers r={r} />
          <ModelDeck r={r} detail />
          <Methods r={r} />
          <StoreLookup r={r} />
          <RecentLocations r={r} />
        </>
      );
    case "live":
      return (
        <>
          <ModelDeck r={r} />
          <StoreLookup r={r} />
          <RecentLocations r={r} />
          <StockTable r={r} />
          <History r={r} />
        </>
      );
    default: {
      const local = !!r.sites.length;
      return (
        <>
          {p.kind === "seller" && <ModelDeck r={r} />}
          {p.route && localRoute(p.route) && <StoreLookup r={r} />}
          <StockTable r={r} />
          {local && (
            <>
              <RecentLocations r={r} />
              {!p.route && <StoreLookup r={r} />}
            </>
          )}
          {m && <ModelSpecs m={m} shop={s} />}
          <PurchaseOptions r={r} />
          {p.kind === "method" && p.route === "shipping" && !m && !s && (
            <div className="ps-chips">
              {models.map((model) => (
                <a href={modelMethod(model, "shipping")} key={model}>
                  {consoles[model].name} shipping
                </a>
              ))}
            </div>
          )}
          {p.kind === "model" && m && (
            <>
              <AllRetailers r={r} />
              <CompareCards model={m} />
            </>
          )}
          <History r={r} />
        </>
      );
    }
  }
}
function CompareCards({ model }: { model?: Model }) {
  const pairs = corePages.filter(
    (q) => q.kind === "compare" && q.otherModel && (!model || q.model === model || q.otherModel === model),
  );
  return (
    <section className="ps-panel">
      <div className="ps-between">
        <h2>Compare editions</h2>
        <More href={compareRoot}>All comparisons</More>
      </div>
      {pairs.map((q) => (
        <a href={q.path} className="ps-row" key={q.path}>
          <span className="ps-copy">
            <b>{q.heading}</b>
            <small>
              {retailList(q.model!)} vs {retailList(q.otherModel!)}
            </small>
          </span>
          <Icon name="next" size={15} />
        </a>
      ))}
    </section>
  );
}
export function related(p: PageSpec) {
  const { model: m, seller: s, geo: g, route: t, kind: k } = p;
  const paths = [
    k === "history" && g && g.path,
    k === "history" && g && methodPath("pickup"),
    k === "history" && g && historyPath(undefined, "target"),
    k === "history" && g && historyRoot,
    g?.basePath && scopedPath(g.basePath, m),
    g?.parentDistrict && scopedPath(g.parentDistrict, m),
    g?.store && tabParent(g.store, m),
    g && g.level === "city" && scopedPath(areaPath(g.sites[0]), m),
    g && m && g.path,
    s && m && listingPath(m, s),
    t && methodPath(t),
    m && modelMethod(m, "shipping"),
    s && retailerPath(s),
    m && consolePath(m),
    k === "pricing" && helpRoot + "/membership",
    k === "guide" && pricing,
    k === "history" && priceRoot,
    k === "live" && us,
    k === "stores" && helpRoot + "/pickup-vs-in-store",
    k === "catalog" && priceRoot,
    k === "compare" && compareRoot,
    k === "retailers" && routeRoot,
    m && priceRoot + "/" + consoles[m].slug,
    s && historyPath(undefined, s),
    k === "history" && historyRoot,
    k === "prices" && helpRoot + "/price-limits",
    localPath,
    helpRoot + "/how-alerts-work",
    psRoot,
    us,
    historyRoot,
    helpRoot,
  ];
  return [...new Set(paths)]
    .flatMap((url) => {
      const q = url && url !== p.path ? pageFor(url) : undefined;
      return q ? [q] : [];
    })
    .slice(0, 4);
}
const tabParent = (store: Parameters<typeof townPath>[0], m?: Model) => scopedPath(townPath(store), m);
function End({ r, faqs }: { r: Report; faqs: Pair[] }) {
  const { p } = r;
  return (
    <>
      <section className="ps-panel ps-faq" id="faq">
        <h2>Common questions</h2>
        {faqs.map(([h, a]) => (
          <div key={h}>
            <h3>{h}</h3>
            <p>{a}</p>
          </div>
        ))}
      </section>
      <section className="ps-panel">
        <h2>Explore more</h2>
        <div className="ps-related">
          {related(p).map((q) => (
            <a key={q.path} href={q.path}>
              <span>{q.heading}</span>
              <Icon name="next" size={15} />
            </a>
          ))}
        </div>
      </section>
      <div className="ps-notes">
        <p>
          RestockWire · US console guide updated <time dateTime="2026-12-26">Dec 26, 2026</time>.{" "}
          {p.geo && (
            <>
              Store details from official directories and the{" "}
              <a href="https://www.arcgis.com/home/item.html?id=8b260f9a10b0459aa441ad8588c2251c">USDA location list</a>
              .{" "}
            </>
          )}
          {liveKind(p) && (
            <>
              Stock tables use Eastern time. <a href={helpRoot + "/stock-checks"}>How these checks work</a>.
            </>
          )}
        </p>
      </div>
    </>
  );
}
export function liveKind(p: PageSpec) {
  return !["guide", "guides", "pricing", "route-index"].includes(p.kind);
}
export function Content({ r }: { r: Report }) {
  const { p } = r;
  return (
    <div className="ps5 ps-main" lang="en-US">
      {p.kind !== "live" && <Trail p={p} />}
      <Intro r={r} />
      <Browse p={p} />
      <OnRecord r={r} />
      <MainSections r={r} />
      <Reports p={p} />
      <End r={r} faqs={allQuestions(r)} />
      <SetupHost live={liveKind(p)} local={!!p.geo || p.kind === "stores"} />
    </div>
  );
}
