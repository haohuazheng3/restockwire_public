import type { ReactNode } from "react";
import {
  type Model,
  type Seller,
  brandNames,
  brands,
  cadence,
  cards,
  fastChecks,
  gpuAccount,
  gpuRoot,
  models,
  money,
  msrpSource,
  prices,
  routeLabel,
  routes,
  sellers,
  shopNames,
  fastSeconds,
} from "@/lib/gpu/catalog";
import { TierNote } from "@/components/site/TierNote";
import { lineBySlug, listed } from "@/lib/gpu/listings";
import { capLabel } from "@/lib/gpu/limits";
import { defaultCap } from "@/lib/gpu/rules";
import {
  type PageSpec,
  type Topic,
  brandCardPath,
  brandModels,
  cardBrands,
  cardLines,
  corePages,
  crumbs,
  founders,
  pageFor,
  theShop,
  topics,
  trio,
} from "@/lib/gpu/pages";
import { type Report, answer, naming, plural, retailList, tally } from "@/lib/gpu/report";
import { allQuestions, recordFacts, recordSubject } from "@/lib/gpu/record";
import { type Pair, allShops, guides, notChecked, pathChecks, queueShops, sellerGuide, word } from "@/lib/gpu/buyer";
import { editorialDate, editorialDay } from "@/lib/gpu/seo";
import {
  brandPath,
  brandRoot,
  brandShopPath,
  cardBrandPath,
  cardBrandShopPath,
  cardPath,
  catalogPath,
  compareModels,
  compareRoot,
  compareShops,
  helpRoot,
  historyPath,
  historyRoot,
  linePath,
  lineShopPath,
  listingPath,
  methodPath,
  skuPath,
  pricePath,
  priceRoot,
  pricing,
  retailPath,
  retailerPath,
  routeRoot,
  us,
} from "@/lib/gpu/paths";
import { CardImage, Icon, type IconName, PlanCard, type Seed, SetupLink, plans } from "./Bits";
import { SetupHost } from "./Host";
import { Reports } from "./Reports";
import {
  GroupChip,
  History,
  LimitTable,
  LineLinks,
  ListingTable,
  ModelDeck,
  ModelSpecs,
  More,
  OpenNow,
  PriceGrid,
  RetailerChecks,
  SpreadTable,
  Stamp,
  Stat,
  SummaryTable,
} from "./Stock";

const links: [string, string, IconName][] = [
  [gpuRoot, "Live", "bolt"],
  [catalogPath, "Cards", "consoles"],
  [retailPath, "Retailers", "in-store"],
  [brandRoot, "Brands", "filter"],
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
    <nav aria-label="Explore graphics cards" className="ps-browse">
      {links.map(([path, name, icon]) => {
        const active = path === p.path || (path !== gpuRoot && p.path.startsWith(path + "/"));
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
  if (p.kind === "live") return "United States";
  if (p.kind === "pricing") return "Monthly membership";
  if (p.kind === "guide" || p.kind === "guides") return "Graphics card guide";
  if (p.kind === "prices") return "Price guide · US";
  if (p.kind === "history") return "Restock history · US";
  if (p.kind === "compare") return "Graphics card comparison";
  if (p.route) return routeLabel[p.route] + " · US";
  if (p.seller) return shopNames[p.seller] + " · US";
  if (p.brand) return (p.brand === "nvidia" ? "Founders Edition" : brandNames[p.brand]) + " · US";
  return "Graphics cards · US";
}
const heroSeed = (p: PageSpec): Seed => ({
  m: p.otherModel ? undefined : p.model,
  s: p.otherSeller ? undefined : p.seller,
  route: p.route,
});
function Intro({ r }: { r: Report }) {
  const { p } = r;
  const buy = p.kind !== "guide" && p.kind !== "guides" && p.kind !== "pricing";
  const m = p.model && !p.otherModel ? p.model : null;
  const seen = buy && r.latest > 0 && p.kind !== "catalog" && p.kind !== "route-index";
  const image = m && p.kind !== "history" && p.kind !== "prices";
  return (
    <header className={"ps-intro" + (p.kind === "live" ? " is-live" : "")}>
      <div className="ps-head-copy">
        <div className="ps-eye">
          <Icon name={p.route || "consoles"} size={16} />
          {headLabel(p)}
        </div>
        <h1>{p.heading}</h1>
        <p className="ps-answer">{answer(r)}</p>
        <TierNote seconds={fastSeconds} />
        {seen && (
          <div className="ps-asof">
            Latest public check · <Stamp at={r.latest} />
          </div>
        )}
        {buy && (
          <div className="ps-buttons">
            <SetupLink seed={heroSeed(p)}>Set up alerts</SetupLink>
            <More href={pricing}>Standard · ${prices[0]}/mo</More>
            {p.kind === "live" && (
              <a href={priceRoot} className="ps-link">
                <Icon name="price" size={15} />
                Compare prices
              </a>
            )}
          </div>
        )}
      </div>
      {image && (
        <div className="ps-product">
          <CardImage model={m} priority />
          <small>
            {cards[m].name} · {retailList(m)} NVIDIA’s price
          </small>
        </div>
      )}
    </header>
  );
}
function AllRetailers({ r }: { r: Report }) {
  const one = r.p.model && !r.p.otherModel ? r.p.model : undefined;
  return (
    <section className="ps-panel" id="retailers">
      <div className="ps-between">
        <h2>Retailers &amp; buying options</h2>
        <More href={compareRoot}>Compare stores</More>
      </div>
      <div className="ps-retailers">
        {r.shops.map((shop) => {
          const good = r.available.filter((c) => c.offer.shop === shop);
          const found = new Set(good.map((c) => c.offer.model));
          const ways = queueShops.includes(shop) ? routes : routes.filter((x) => x === "shipping");
          return (
            <article className="ps-option-story" key={shop}>
              <a href={retailerPath(shop)} className="ps-between">
                <h3>{shopNames[shop]}</h3>
                <Icon name="next" size={15} />
              </a>
              <div className="ps-small">
                {ways.map((w) => routeLabel[w]).join(" · ")} ·{" "}
                {plural(r.goods.filter((o) => o.shop === shop).length, "listing")}
              </div>
              <p>{sellerGuide[shop].lead}</p>
              <div className="ps-chips">
                {(one ? [one] : r.ms)
                  .filter((m) => pageFor(listingPath(m, shop)))
                  .map((m) => (
                    <a key={m} href={listingPath(m, shop)}>
                      {found.has(m) && <i className="ps-green" />}
                      {cards[m].name}
                    </a>
                  ))}
              </div>
              <More href={historyPath(undefined, shop)}>Restock history</More>
            </article>
          );
        })}
      </div>
      <p className="ps-small">
        A green dot means at least one listing of that card is in stock from the retailer itself. Verify the seller and
        the exact model on the listing.
      </p>
    </section>
  );
}
function NotChecked() {
  return (
    <section className="ps-panel" id="not-checked">
      <div className="ps-between">
        <h2>Retailers outside this board</h2>
        <More href={helpRoot + "/tracked-retailers"}>Tracked retailers</More>
      </div>
      <div className="ps-chips">
        {notChecked.map((name) => (
          <span className="ps-chip" key={name}>
            <i />
            {name}
          </span>
        ))}
      </div>
      <p className="ps-small">
        A restock at one of these sends no alert and appears on no page of this board. RestockWire checks{" "}
        {word(sellers.length)} retailers: {allShops}.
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
        <More href={helpRoot + "/stock-checks"}>Stock checks</More>
      </div>
      <div className="ps-options-summary">
        {ids.map((route) => {
          const shops = sellers.filter((s) => (route === "queue" ? queueShops.includes(s) : true));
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
                  const m = r.p.model && !r.p.otherModel ? r.p.model : undefined;
                  const path = m && pageFor(listingPath(m, s)) ? listingPath(m, s) : retailerPath(s);
                  return (
                    <a key={s} href={path}>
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
            (queueShops.includes(s) ? routes : routes.filter((x) => x === "shipping")).map((route) => (
              <tr key={s + route}>
                <th scope="row">
                  <a href={retailerPath(s)}>{shopNames[s]}</a>
                </th>
                <td>
                  <a href={methodPath(route)}>{routeLabel[route]}</a>
                </td>
                <td>{cadence[s].paid < cadence[s].regular ? "Yes" : "No"}</td>
              </tr>
            )),
          )}
        </tbody>
      </table>
      <p className="ps-small">
        Faster checks apply to the listings of the cards a member picked. Some sources cache results. A check interval
        does not guarantee notification speed.
      </p>
    </section>
  );
}
function BrandIndex({ r }: { r: Report }) {
  return (
    <section className="ps-panel" id="brands">
      <div className="ps-between">
        <h2>Brands &amp; product lines</h2>
        <More href={helpRoot + "/founders-edition"}>Founders Edition</More>
      </div>
      <div className="ps-retailers">
        {r.makers.map((b) => {
          const own = r.goods.filter((o) => o.brand === b);
          const t = tally(r.cells.filter((c) => c.offer.brand === b));
          return (
            <article className="ps-option-story" key={b}>
              <a href={brandPath(b)} className="ps-between">
                <h3>{b === "nvidia" ? "NVIDIA Founders Edition" : brandNames[b]}</h3>
                <Icon name="next" size={15} />
              </a>
              <div className="ps-small">
                {plural(own.length, "listing")} · {plural(new Set(own.map((o) => o.line)).size, "product line")}
              </div>
              <p>
                <GroupChip t={t} />
              </p>
              <div className="ps-chips">
                {brandModels(b)
                  .filter((m) => r.ms.includes(m))
                  .map((m) => (
                    <a key={m} href={brandCardPath(m, b)}>
                      {t.open.some((c) => c.offer.model === m) && <i className="ps-green" />}
                      {cards[m].name}
                    </a>
                  ))}
              </div>
              <More href={brandPath(b)}>{b === "nvidia" ? "Founders Edition stock" : brandNames[b] + " stock"}</More>
            </article>
          );
        })}
      </div>
      <p className="ps-small">
        A green dot means at least one listing of that card from this maker is in stock from a retailer itself.
      </p>
    </section>
  );
}
/** One card: its makers and their product lines, each a page of its own. */
function CardLines({ m }: { m: Model }) {
  return (
    <section className="ps-panel" id="lines">
      <div className="ps-between">
        <h2>{cards[m].name} by brand and product line</h2>
        <More href={brandRoot}>All brands</More>
      </div>
      {cardBrands(m).map((b) => {
        const own = cardLines(m, b);
        return (
          <div className="ps-row ps-compare-choices" key={b}>
            <b>
              {own.length > 1 ? (
                <a href={brandCardPath(m, b)}>{brandNames[b]}</a>
              ) : b === "nvidia" ? (
                "NVIDIA"
              ) : (
                brandNames[b]
              )}
            </b>
            <div className="ps-chips">
              {own.map((l) => (
                <a key={l.slug} href={linePath(m, l.slug)}>
                  {founders(l) ? "Founders Edition" : l.name.slice(brandNames[b].length + 1)}
                </a>
              ))}
            </div>
          </div>
        );
      })}
      <p className="ps-small">
        {plural(listed(undefined, m).length, "listing")} of the {cards[m].name} are tracked. Each product line page
        lists every one of its listings.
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
          <h2>Compare two cards</h2>
          {models.flatMap((a, i) =>
            models.slice(i + 1).map((b) => (
              <a href={compareModels(a, b)} className="ps-row" key={a + b}>
                <span className="ps-copy">
                  <b>
                    {cards[a].name} vs {cards[b].name}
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
          <h2>Compare graphics card retailers</h2>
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
  if (model) {
    const rows: [string, (m: Model) => ReactNode][] = [
      ["NVIDIA’s price", (m) => retailList(m)],
      ["Memory", (m) => cards[m].memory],
      ["Power", (m) => cards[m].power],
      ["Launched", (m) => cards[m].launched],
      ["Default alert limit", (m) => capLabel(defaultCap(m)) + " (+" + cards[m].capPercent + "%)"],
      ["Listings tracked", (m) => r.goods.filter((o) => o.model === m).length],
      ["In stock from a retailer itself", (m) => r.available.filter((x) => x.offer.model === m).length],
      [
        "Lowest in-stock price",
        (m) => {
          const best = tally(r.shipment.filter((c) => c.offer.model === m)).best;
          return best ? money(best.data!.price!) : "—";
        },
      ],
    ];
    return (
      <>
        <ModelDeck r={r} detail />
        <section className="ps-panel">
          <h2>What changes between these cards?</h2>
          <table className="ps-rate-table">
            <caption className="sr-only">Hardware, NVIDIA’s prices and current stock side by side</caption>
            <thead>
              <tr>
                <th>Feature</th>
                {ms.map((m) => (
                  <th key={m}>{cards[m].name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([name, value]) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  {ms.map((m) => (
                    <td key={m}>{value(m)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="ps-buttons">
            <More href={msrpSource}>NVIDIA’s prices</More>
            <More href={helpRoot + "/price-limits"}>Price limits</More>
          </div>
        </section>
        <OpenNow r={r} group="model" />
        <SummaryTable r={r} by="offer" title="Both cards by retailer" id="by-retailer" />
        <History r={r} />
      </>
    );
  }
  return (
    <>
      <div className="ps-pair">
        {shops.map((s) => {
          const t = tally(r.cells.filter((c) => c.offer.shop === s));
          const records = r.returns.filter((d) => d.route === "shipping" && d.key.startsWith(s + ":"));
          return (
            <section className="ps-panel" key={s}>
              <div className="ps-between">
                <h2>{shopNames[s]}</h2>
                <More href={retailerPath(s)}>All cards</More>
              </div>
              <p>{sellerGuide[s].lead}</p>
              <div className="ps-small">{sellerGuide[s].caveat}</div>
              <dl className="ps-metrics">
                <Stat title="Listings tracked" value={t.tracked} detail="New cards only" />
                <Stat title="In stock" value={t.open.length} detail="Sold by the retailer itself" />
                <Stat title="Third-party only" value={t.market} detail="Never an alert" />
                <Stat title="Restocks" value={records.length} detail="On record" />
              </dl>
              <div className="ps-chips">
                {ms
                  .filter((m) => pageFor(listingPath(m, s)))
                  .map((m) => (
                    <a href={listingPath(m, s)} key={m}>
                      {cards[m].name}
                    </a>
                  ))}
              </div>
              <More href={historyPath(undefined, s)}>View {shopNames[s]} history</More>
            </section>
          );
        })}
      </div>
      <OpenNow r={r} group="shop" />
      <SummaryTable r={r} by="offer" title="Card by card at both retailers" id="by-card" />
      <History r={r} />
    </>
  );
}
/** Live figures for the guides that explain a number: the table shows what the answer above it states. */
function GuideData({ r }: { r: Report }) {
  const { p } = r;
  if (p.topic === "over-msrp" || p.topic === "price-limits") {
    const limits = p.topic === "price-limits";
    return (
      <section className="ps-panel" id="now">
        <div className="ps-between">
          <h2>{limits ? "Default limits against current stock" : "NVIDIA’s price against current stock"}</h2>
          <More href={priceRoot}>Prices by card</More>
        </div>
        <table className="ps-rate-table">
          <caption className="sr-only">
            Each card: NVIDIA’s price, the listings in stock from a retailer itself and the lowest in-stock price
          </caption>
          <thead>
            <tr>
              <th>Card</th>
              <th>{limits ? "Default limit" : "NVIDIA’s price"}</th>
              <th>In stock at or under it</th>
              <th>Lowest in stock</th>
            </tr>
          </thead>
          <tbody>
            {models.map((m) => {
              const t = tally(r.shipment.filter((c) => c.offer.model === m));
              const bar = limits ? defaultCap(m) : cards[m].msrp;
              const under = t.open.filter((c) => c.data!.price && c.data!.price <= bar).length;
              return (
                <tr key={m}>
                  <th scope="row">
                    <a href={pricePath(m)}>{cards[m].name}</a>
                    {limits && <small>NVIDIA’s price {retailList(m)}</small>}
                  </th>
                  <td>
                    {limits ? capLabel(bar) : retailList(m)}
                    {limits && <small>+{cards[m].capPercent}%</small>}
                  </td>
                  <td>{t.open.length ? under + " of " + t.open.length : "—"}</td>
                  <td>{t.best ? money(t.best.data!.price!) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="ps-small">
          Latest public checks. Only listings the retailer itself sells new are counted. A dash means no listing of the
          card is in stock right now.
        </p>
      </section>
    );
  }
  if (p.topic === "founders-edition")
    return (
      <ListingTable
        r={r}
        title="Founders Edition listings"
        id="founders"
        more={["Founders Edition stock", brandPath("nvidia")]}
      />
    );
  if (p.topic === "best-buy-queue")
    return (
      <ListingTable
        r={r}
        title="Best Buy queue status"
        id="queue"
        group="model"
        more={["Queue status", methodPath("queue")]}
      />
    );
  if (p.topic === "marketplace-sellers")
    return (
      <section className="ps-panel" id="now">
        <div className="ps-between">
          <h2>Third-party offers by retailer</h2>
          <More href={retailPath}>Retailers</More>
        </div>
        <table className="ps-rate-table">
          <caption className="sr-only">
            Each retailer: listings tracked, listings with only a third-party offer and listings in stock from the
            retailer itself
          </caption>
          <thead>
            <tr>
              <th>Retailer</th>
              <th>Listings tracked</th>
              <th>Third-party only</th>
              <th>In stock from the retailer</th>
            </tr>
          </thead>
          <tbody>
            {r.shops.map((s) => {
              const t = tally(r.shipment.filter((c) => c.offer.shop === s));
              return (
                <tr key={s}>
                  <th scope="row">
                    <a href={retailerPath(s)}>{shopNames[s]}</a>
                  </th>
                  <td>{t.tracked}</td>
                  <td>{t.market}</td>
                  <td>{t.open.length}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="ps-small">Latest public checks. A third-party offer never triggers an alert.</p>
      </section>
    );
  if (p.topic === "tracked-retailers")
    return (
      <>
        <AllRetailers r={r} />
        <NotChecked />
      </>
    );
  return null;
}
function Guides({ r }: { r: Report }) {
  const { p } = r;
  if (!p.topic)
    return (
      <>
        {(
          [
            ["Choosing a card", ["over-msrp", "founders-edition", "marketplace-sellers"]],
            ["Buying at the right time", ["price-limits", "best-buy-queue", "tracked-retailers", "stock-checks"]],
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
      <GuideData r={r} />
      {p.topic === "stock-checks" && <Rates />}
      {p.topic === "how-alerts-work" && (
        <div className="ps-inline">
          <SetupLink />
          <More href={pricing}>Plan details</More>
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
            <SetupLink seed={{ plan: tier }}>Choose cards</SetupLink>
          </PlanCard>
        ))}
        <article className="ps-plan">
          <div className="ps-between">
            <h3>Default price limits</h3>
            <Icon name="price" size={21} />
          </div>
          <p className="ps-small">One limit per card. Change each one in the setup or later.</p>
          <ul className="ps-includes">
            {models.map((m) => (
              <li key={m}>
                <Icon name="check" size={16} />
                {cards[m].name} · {capLabel(defaultCap(m))} (+{cards[m].capPercent}%)
              </li>
            ))}
          </ul>
          <More href={helpRoot + "/price-limits"}>How limits work</More>
        </article>
      </div>
      <section className="ps-panel">
        <h2>What the plan covers</h2>
        <div className="ps-options-summary">
          <div className="ps-option-story">
            <h3>Cards and retailers</h3>
            <p>
              One plan covers the {trio} at all {word(sellers.length)} tracked retailers: {allShops}. Pick one card or
              all three at the same price.
            </p>
          </div>
          <div className="ps-option-story">
            <h3>What triggers an alert</h3>
            <p>
              The retailer itself sells a picked card new, at or under your price limit, or Best Buy opens a queue for
              it. A third-party marketplace offer won’t trigger an alert.
            </p>
          </div>
        </div>
        <p>
          Monthly in US dollars. Cancel from{" "}
          <a href={gpuAccount} className="ps-link">
            My graphics card alerts
          </a>{" "}
          before renewal. Buying a card does not stop billing. Alerts do not place orders or guarantee stock.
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
  const m = p.model && !p.otherModel ? p.model : undefined;
  const chips: [string, string][] = [
    ["All cards", historyRoot],
    ...models.map((x): [string, string] => [cards[x].name, historyPath(x)]),
    ...sellers.map((s): [string, string] => [shopNames[s], historyPath(undefined, s)]),
    ...(m
      ? sellers
          .filter((s) => pageFor(historyPath(m, s)))
          .map((s): [string, string] => [cards[m].name + " at " + shopNames[s], historyPath(m, s)])
      : p.seller
        ? models
            .filter((x) => pageFor(historyPath(x, p.seller)))
            .map((x): [string, string] => [cards[x].name + " at " + shopNames[p.seller!], historyPath(x, p.seller)])
        : []),
  ];
  return (
    <section className="ps-panel">
      <h2>Explore restock history</h2>
      <nav className="ps-chips" aria-label="Restock history by card or retailer">
        {chips.map(([name, path]) => (
          <a href={path} key={path} aria-current={p.path === path ? "page" : undefined}>
            {name}
          </a>
        ))}
      </nav>
      <p className="ps-small">
        Look at the card, the retailer and the exact listing together. A queue opening and a shipping offer can happen
        separately.
      </p>
    </section>
  );
}
// Dated sentences from the public readings. One line alone repeats the answer above it, so the block needs two.
function OnRecord({ r }: { r: Report }) {
  const facts = recordFacts(r);
  if (facts.length < 2) return null;
  return (
    <section className="ps-panel ps-record" id="record">
      <h2>On record · {recordSubject(r)}</h2>
      <ul>
        {facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>
      <p className="ps-small">
        Public readings in Eastern time. A listed price or an earlier restock doesn’t confirm stock now.{" "}
        <a href={helpRoot + "/stock-checks"}>How these checks work</a>
      </p>
    </section>
  );
}
function CompareCards({ model }: { model?: Model }) {
  const pairs = corePages.filter(
    (q) => q.kind === "compare" && q.otherModel && (!model || q.model === model || q.otherModel === model),
  );
  return (
    <section className="ps-panel">
      <div className="ps-between">
        <h2>Compare cards</h2>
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
/** The same line on the other cards, and the maker's other lines of this card. */
function LineSiblings({ r }: { r: Report }) {
  const { p } = r;
  if (!p.model || !p.brand) return null;
  const others = p.line ? models.filter((m) => m !== p.model && pageFor(linePath(m, p.line!))) : [];
  const maker = p.brand === "nvidia" ? "Founders Edition" : brandNames[p.brand];
  return (
    <section className="ps-panel" id="lines">
      <div className="ps-between">
        <h2>
          More {maker} {cards[p.model].name} listings
        </h2>
        <More href={brandPath(p.brand)}>{p.brand === "nvidia" ? "Founders Edition" : "All " + maker}</More>
      </div>
      <LineLinks m={p.model} brand={p.brand} current={p.line} />
      {others.length > 0 && (
        <div className="ps-chips">
          {others.map((m) => (
            <a key={m} href={linePath(m, p.line!)}>
              {cards[m].name}
            </a>
          ))}
        </div>
      )}
      <p className="ps-small">
        Alerts are set per card. A picked {cards[p.model].name} covers every tracked listing of it, whatever the product
        line.
      </p>
    </section>
  );
}
/**
 * One retailer at a time. On a page that covers every retailer: the links to the same selection at each one.
 * On a page already narrowed to a retailer: the other retailers, and what else this one lists.
 */
function ByRetailer({ r }: { r: Report }) {
  const { p } = r;
  const { model: m, brand: b, line, seller: s } = p;
  if (!b) return null;
  const at = (shop: Seller) =>
    line && m ? lineShopPath(m, line, shop) : m ? cardBrandShopPath(m, b, shop) : brandShopPath(b, shop);
  const others = sellers.filter((shop) => shop !== s && pageFor(at(shop)));
  const noun = naming({ ...p, seller: undefined }).noun;
  const label = noun[0].toUpperCase() + noun.slice(1);
  if (!s) {
    if (!others.length) return null;
    return (
      <section className="ps-panel" id="by-shop">
        <h2>{label} by retailer</h2>
        <div className="ps-chips">
          {others.map((shop) => (
            <a key={shop} href={at(shop)}>
              {shopNames[shop]}
            </a>
          ))}
        </div>
        <p className="ps-small">Each link keeps to the listings of one retailer, with its own item numbers.</p>
      </section>
    );
  }
  // The cards of this maker at this retailer, each on the narrowest page that exists for it.
  const perCard = m
    ? []
    : r.ms.flatMap((card) => {
        const own = cardLines(card, b).filter((l) => listed(s, card).some((o) => o.line === l.slug));
        const path =
          [cardBrandShopPath(card, b, s), ...(own.length === 1 ? [lineShopPath(card, own[0].slug, s)] : [])].find((x) =>
            pageFor(x),
          ) ?? listingPath(card, s);
        return [[card, path] as const];
      });
  return (
    <section className="ps-panel" id="by-shop">
      <div className="ps-between">
        <h2>{label} at other retailers</h2>
        <More href={line && m ? linePath(m, line) : m ? cardBrandPath(m, b) : brandPath(b)}>All retailers</More>
      </div>
      {others.length > 0 && (
        <div className="ps-chips">
          {others.map((shop) => (
            <a key={shop} href={at(shop)}>
              {shopNames[shop]}
            </a>
          ))}
        </div>
      )}
      {m ? (
        <>
          <p className="ps-small">
            {cards[m].name} product lines at {theShop(s)}:
          </p>
          <LineLinks m={m} shop={s} current={line} />
        </>
      ) : (
        <>
          <p className="ps-small">By card at {theShop(s)}:</p>
          <div className="ps-chips">
            {perCard.map(([card, path]) => (
              <a key={card} href={path}>
                {cards[card].name}
              </a>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
/** The makers a retailer lists more than one card of: each has its own page there. */
function BrandsAt({ s }: { s: Seller }) {
  const found = brands.filter((b) => pageFor(brandShopPath(b, s)));
  if (!found.length) return null;
  return (
    <section className="ps-panel" id="makers">
      <div className="ps-between">
        <h2>Makers at {theShop(s)}</h2>
        <More href={brandRoot}>All brands</More>
      </div>
      <div className="ps-chips">
        {found.map((b) => (
          <a key={b} href={brandShopPath(b, s)}>
            {brandNames[b]}
          </a>
        ))}
      </div>
    </section>
  );
}
function MainSections({ r }: { r: Report }) {
  const { p } = r,
    m = p.model,
    s = p.seller;
  switch (p.kind) {
    case "guide":
    case "guides":
      return <Guides r={r} />;
    case "pricing":
      return <Membership />;
    case "compare":
      return <Compare r={r} />;
    case "prices":
      return m ? (
        <>
          <PriceGrid r={r} />
          <SummaryTable r={r} by="shop" title="Lowest in-stock price by retailer" id="by-retailer" />
          <LimitTable r={r} m={m} />
          <SpreadTable r={r} by="brand" title={cards[m].name + " prices by brand"} />
          <SpreadTable r={r} by="line" title={cards[m].name + " prices by product line"} />
          <History r={r} />
        </>
      ) : (
        <>
          <PriceGrid r={r} />
          <SummaryTable r={r} by="offer" title="Lowest in-stock price by card and retailer" id="by-retailer" />
          <SpreadTable r={r} by="brand" title="Prices by brand" />
          <History r={r} />
        </>
      );
    case "history":
      return (
        <>
          <HistoryLinks p={p} />
          <History r={r} />
          {m && s ? (
            <ListingTable r={r} group="brand" title="Stock right now" />
          ) : (
            <SummaryTable r={r} by={m ? "shop" : s ? "model" : "offer"} title="Stock right now" id="stock" />
          )}
        </>
      );
    case "catalog":
      return (
        <>
          <ModelDeck r={r} detail />
          <CompareCards />
          <PriceGrid r={r} />
          <SummaryTable r={r} by="model" title="Stock by card" id="stock" />
        </>
      );
    case "route-index":
      return (
        <>
          <Methods r={r} />
          <Rates />
        </>
      );
    case "retailers":
      return (
        <>
          <AllRetailers r={r} />
          <SummaryTable r={r} by="shop" title="Stock by retailer" id="stock" />
          <NotChecked />
          <Rates />
        </>
      );
    case "brands":
      return (
        <>
          <BrandIndex r={r} />
          <SummaryTable r={r} by="brand" title="Stock by brand" id="stock" more={["Retailers", retailPath]} />
          {r.ms.map((x) => (
            <CardLines m={x} key={x} />
          ))}
        </>
      );
    case "country":
      return (
        <>
          <AllRetailers r={r} />
          <ModelDeck r={r} detail />
          <Methods r={r} />
          <BrandIndex r={r} />
          <NotChecked />
        </>
      );
    case "live":
      return (
        <>
          <ModelDeck r={r} />
          <OpenNow r={r} group="model" />
          <SummaryTable r={r} by="offer" title="Every card at every retailer" id="stock" />
          <History r={r} />
        </>
      );
    case "model":
      return (
        <>
          <OpenNow r={r} group="shop" />
          <SummaryTable r={r} by="shop" title={cards[m!].name + " by retailer"} id="stock" />
          <SummaryTable
            r={r}
            by="line"
            title={cards[m!].name + " by product line"}
            id="by-line"
            more={["Brands", brandRoot]}
          />
          <ModelSpecs m={m!} />
          <CardLines m={m!} />
          <Methods r={r} />
          <AllRetailers r={r} />
          <CompareCards model={m} />
          <History r={r} />
        </>
      );
    case "seller":
      return (
        <>
          <ModelDeck r={r} />
          <OpenNow r={r} group="model" />
          <SummaryTable r={r} by="model" title={"Cards at " + theShop(s!)} id="stock" />
          <SummaryTable
            r={r}
            by="brand"
            title={"Brands at " + theShop(s!)}
            id="by-brand"
            more={["Brands", brandRoot]}
          />
          <BrandsAt s={s!} />
          <RetailerChecks seller={s!} />
          <History r={r} />
        </>
      );
    case "offer":
      return (
        <>
          <ListingTable r={r} group="brand" />
          <ModelSpecs m={m!} />
          <RetailerChecks seller={s!} model={m} />
          <LineSiblingsAt r={r} />
          <History r={r} />
        </>
      );
    case "brand":
      if (s)
        return (
          <>
            <ModelDeck r={r} />
            <OpenNow r={r} group="model" />
            <SummaryTable r={r} by="line" title={"Product lines at " + theShop(s)} id="stock" />
            <RetailerChecks seller={s} />
            <ByRetailer r={r} />
            <History r={r} />
          </>
        );
      return (
        <>
          <ModelDeck r={r} />
          <OpenNow r={r} group="model" />
          <SummaryTable r={r} by="line" title="Stock by product line" id="stock" more={["All brands", brandRoot]} />
          <SummaryTable r={r} by="shop" title="Where these cards are checked" id="by-retailer" />
          <ByRetailer r={r} />
          <History r={r} />
        </>
      );
    case "card-brand":
      if (s)
        return (
          <>
            <ListingTable r={r} group="line" />
            <ModelSpecs m={m!} />
            <RetailerChecks seller={s} model={m} />
            <ByRetailer r={r} />
            <History r={r} />
          </>
        );
      return (
        <>
          <ListingTable r={r} group="line" />
          <SummaryTable r={r} by="shop" title="Where these listings are checked" id="by-retailer" />
          <ModelSpecs m={m!} />
          <ByRetailer r={r} />
          <LineSiblings r={r} />
          <History r={r} />
        </>
      );
    case "line":
      if (p.sku)
        return (
          <>
            <ListingTable r={r} />
            <ExactListing r={r} />
            <ModelSpecs m={m!} />
            <RetailerChecks seller={s!} model={m} />
            <History r={r} />
          </>
        );
      if (s)
        return (
          <>
            <ListingTable r={r} />
            <ModelSpecs m={m!} />
            <RetailerChecks seller={s} model={m} />
            <ByRetailer r={r} />
            <History r={r} />
          </>
        );
      return (
        <>
          <ListingTable r={r} group="shop" />
          <ModelSpecs m={m!} />
          <ByRetailer r={r} />
          <LineSiblings r={r} />
          <History r={r} />
        </>
      );
    default:
      // The two ways to buy: shipping at every retailer, and the Best Buy queue.
      return p.route === "queue" ? (
        <>
          <ListingTable r={r} group="model" />
          <Methods r={r} />
          <RetailerChecks seller="best-buy" method="queue" />
          <History r={r} />
        </>
      ) : (
        <>
          <OpenNow r={r} group="model" />
          <SummaryTable r={r} by="offer" title="Shipping by card and retailer" id="stock" />
          <Methods r={r} />
          <History r={r} />
        </>
      );
  }
}
/** One exact listing: the numbers that identify it, and the other listings of its product line at the retailer. */
function ExactListing({ r }: { r: Report }) {
  const o = r.goods[0];
  if (!o) return null;
  const line = lineBySlug.get(o.line)!;
  const siblings = listed(o.shop, o.model).filter((x) => x.line === o.line && x.key !== o.key);
  const up = pageFor(lineShopPath(o.model, o.line, o.shop))
    ? lineShopPath(o.model, o.line, o.shop)
    : linePath(o.model, o.line);
  return (
    <section className="ps-panel" id="listing">
      <div className="ps-between">
        <h2>This listing</h2>
        <More href={up}>All {line.name} listings</More>
      </div>
      <dl className="ps-metrics">
        <Stat title={sellerGuide[o.shop].alias} value={o.sku} detail={"How " + theShop(o.shop) + " numbers it"} />
        <Stat
          title="Maker"
          value={o.founders ? "NVIDIA" : brandNames[o.brand]}
          detail={o.mpn ? "Part number " + o.mpn : line.name}
        />
        <Stat title="NVIDIA’s price" value={retailList(o.model)} detail={cards[o.model].name} />
        <Stat
          title="Default alert limit"
          value={capLabel(defaultCap(o.model))}
          detail={"+" + cards[o.model].capPercent + "% over NVIDIA’s price"}
        />
      </dl>
      {siblings.length > 0 && (
        <>
          <p className="ps-small">
            Other {line.name} {cards[o.model].name} listings at {theShop(o.shop)}:
          </p>
          <nav className="ps-chips" aria-label={"Other " + line.name + " listings at " + theShop(o.shop)}>
            {siblings.map((x) => (
              <a key={x.key} href={skuPath(x.model, x.line, x.shop, x.sku)}>
                {x.name} · {x.sku}
              </a>
            ))}
          </nav>
        </>
      )}
      <p className="ps-small">
        Alerts are set per card. A picked {cards[o.model].name} covers this listing and every other tracked listing of
        the card.
      </p>
    </section>
  );
}
/** One card at one retailer: the same card at the other retailers, and the product lines listed here. */
function LineSiblingsAt({ r }: { r: Report }) {
  const { p } = r;
  if (!p.model || !p.seller) return null;
  const m = p.model;
  const elsewhere = sellers.filter((s) => s !== p.seller && pageFor(listingPath(m, s)));
  return (
    <section className="ps-panel" id="lines">
      <div className="ps-between">
        <h2>
          {cards[m].name} product lines at {theShop(p.seller)}
        </h2>
        <More href={cardPath(m)}>All retailers</More>
      </div>
      <LineLinks m={m} shop={p.seller} />
      <p className="ps-small">The same card at the other tracked retailers:</p>
      <div className="ps-chips">
        {elsewhere.map((s) => (
          <a key={s} href={listingPath(m, s)}>
            {shopNames[s]}
          </a>
        ))}
      </div>
    </section>
  );
}
export function related(p: PageSpec) {
  const { model: m, seller: s, route: t, kind: k, brand: b } = p;
  const paths = [
    p.sku && s && p.line && m && lineShopPath(m, p.line, s),
    s && p.line && m && linePath(m, p.line),
    s && b && k === "card-brand" && m && cardBrandPath(m, b),
    s && b && k === "brand" && brandPath(b),
    p.line && m && b && brandCardPath(m, b),
    s && m && listingPath(m, s),
    b && m && k !== "card-brand" && k !== "line" && brandCardPath(m, b),
    b && brandPath(b),
    t && methodPath(t),
    s && retailerPath(s),
    m && cardPath(m),
    p.otherModel && cardPath(p.otherModel),
    p.otherSeller && retailerPath(p.otherSeller),
    k === "pricing" && helpRoot + "/membership",
    k === "guide" && pricing,
    k === "history" && priceRoot,
    k === "live" && us,
    k === "catalog" && priceRoot,
    k === "compare" && compareRoot,
    k === "retailers" && routeRoot,
    k === "brands" && catalogPath,
    m && pricePath(m),
    m && s && historyPath(m, s),
    m && historyPath(m),
    s && historyPath(undefined, s),
    k === "history" && historyRoot,
    k === "prices" && helpRoot + "/price-limits",
    k === "prices" && helpRoot + "/over-msrp",
    helpRoot + "/how-alerts-work",
    gpuRoot,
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
          RestockWire · US graphics card guide updated <time dateTime={editorialDate}>{editorialDay}</time>. NVIDIA’s
          prices and launch dates from <a href={msrpSource}>NVIDIA</a>.{" "}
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
/** Pages that read the public stock. The rest render from the catalog alone. */
const liveGuides: Topic[] = [
  "over-msrp",
  "price-limits",
  "founders-edition",
  "best-buy-queue",
  "marketplace-sellers",
  "tracked-retailers",
];
export function liveKind(p: PageSpec) {
  if (p.kind === "guide") return !!p.topic && liveGuides.includes(p.topic);
  return !["guides", "pricing", "route-index"].includes(p.kind);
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
      <SetupHost live={liveKind(p)} />
    </div>
  );
}
