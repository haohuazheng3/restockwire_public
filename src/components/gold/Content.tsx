import { type Group, type Mint, fastSeconds, goldAccount, goldRoot, groupInfo, groups, mintNames, mints, prices, shop } from "@/lib/gold/catalog";
import { TierNote } from "@/components/site/TierNote";
import { capWords } from "@/lib/gold/limits";
import { defaultCap } from "@/lib/gold/rules";
import { shownWeights } from "@/lib/gold/match";
import { type PageSpec, type Topic, crumbs, mintListings, pageFor, scopeName, topics, weightLabel, weightPages } from "@/lib/gold/pages";
import { weightBySlug } from "@/lib/gold/listings";
import { type Report, answer, plural } from "@/lib/gold/report";
import { allQuestions, recordFacts } from "@/lib/gold/record";
import { type Pair, account, groupList, guides, recordDay } from "@/lib/gold/buyer";
import { editorialDate, editorialDay } from "@/lib/gold/seo";
import {
  helpRoot,
  listingsRoot,
  mintPath,
  mintRoot,
  priceHistoryPath,
  priceHistoryRoot,
  pricePath,
  priceRoot,
  pricing,
  restockPath,
  restockRoot,
  selloutPath,
  selloutRoot,
  typePath,
  typeRoot,
  us,
  weightPath,
  weightRoot,
} from "@/lib/gold/paths";
import { GroupImage, Icon, type IconName, PlanCard, type Seed, SetupLink, plans } from "./Bits";
import { SetupHost } from "./Host";
import {
  Chips,
  GroupDeck,
  ItemFacts,
  LimitTable,
  ListingTable,
  More,
  OpenNow,
  PriceMoves,
  PriceTable,
  Restocks,
  SellOuts,
  Siblings,
  Stamp,
  SummaryTable,
  groupLines,
  mintLines,
  mintWeightChips,
  weightLines,
} from "./Stock";

const links: [string, string, IconName][] = [
  [goldRoot, "Live", "bolt"],
  [listingsRoot, "Listings", "consoles"],
  [typeRoot, "Types", "filter"],
  [weightRoot, "Weights", "compare"],
  [mintRoot, "Mints", "in-store"],
  [priceRoot, "Prices", "price"],
  [restockRoot, "Restocks", "history"],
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
    <nav aria-label={"Explore " + shop + " gold"} className="ps-browse">
      {links.map(([path, name, icon]) => {
        const active = path === p.path || (path !== goldRoot && p.path.startsWith(path + "/"));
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
  if (p.kind === "guide" || p.kind === "guides") return shop + " gold guide";
  if (p.kind === "prices") return "Price guide · US";
  if (p.kind === "price-history") return "Price history · US";
  if (p.kind === "restocks") return "Restock history · US";
  if (p.kind === "sell-outs") return "Sell-out timing · US";
  if (p.kind === "item") return shop + " item " + p.sku;
  if (p.mint) return mintNames[p.mint] + " · US";
  return shop + " gold · US";
}
const seedOf = (r: Report): Seed => ({ g: r.p.group ?? (r.p.kind === "item" ? r.rows[0].l.group : undefined) });
function Intro({ r }: { r: Report }) {
  const { p } = r;
  const buy = p.kind !== "guide" && p.kind !== "guides" && p.kind !== "pricing";
  const seen = buy && r.latest > 0 && !["catalog", "types", "weights", "mints"].includes(p.kind);
  const g = seedOf(r).g;
  const image = g && ["type", "item"].includes(p.kind);
  return (
    <header className={"ps-intro" + (p.kind === "live" ? " is-live" : "")}>
      <div className="ps-head-copy">
        <div className="ps-eye">
          <Icon name="consoles" size={16} />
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
            <SetupLink seed={seedOf(r)}>Set up alerts</SetupLink>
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
          <GroupImage group={g} priority />
          <small>
            {groupInfo[g].name} · {groupInfo[g].sizes}
          </small>
        </div>
      )}
    </header>
  );
}
// Dated sentences from the public readings. One line alone repeats the answer above it, so the block needs two.
function OnRecord({ r }: { r: Report }) {
  const facts = recordFacts(r);
  if (facts.length < 2) return null;
  return (
    <section className="ps-panel ps-record" id="record">
      <h2>On record · {scopeName(r.p)}</h2>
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
const groupChips = (path: (g: Group) => string, all: [string, string]): [string, string][] => [
  all,
  ...groups.map((g): [string, string] => [groupInfo[g].name, path(g)]),
];
const weightChips = (path: (slug: string) => string): [string, string][] =>
  weightPages.flatMap((w) => (pageFor(path(w.slug)) ? [[weightLabel(w), path(w.slug)] as [string, string]] : []));
const mintChips = (path: (m: Mint) => string): [string, string][] =>
  mints.flatMap((m) => (pageFor(path(m)) ? [[mintNames[m], path(m)] as [string, string]] : []));
function Explore({ title, label, items, current, note }: { title: string; label: string; items: [string, string][]; current: string; note?: string }) {
  return (
    <section className="ps-panel">
      <h2>{title}</h2>
      <Chips label={label} items={items} current={current} />
      {note && <p className="ps-small">{note}</p>}
    </section>
  );
}
/** A group's other views: prices, price history, restocks and sell-out timing. */
function GroupViews({ g, current }: { g: Group; current: string }) {
  const name = groupInfo[g].short;
  return (
    <Explore
      title={"More on " + name.toLowerCase()}
      label={name + " views"}
      current={current}
      items={[
        [name + " stock", typePath(g)],
        ["Prices", pricePath(g)],
        ["Price history", priceHistoryPath(g)],
        ["Restock history", restockPath(g)],
        ["Sell-out timing", selloutPath(g)],
      ]}
    />
  );
}
function GuideLinks({ list, title }: { list: Topic[]; title: string }) {
  return (
    <section className="ps-panel">
      <div className="ps-between">
        <h2>{title}</h2>
        <More href={helpRoot}>All guides</More>
      </div>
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
  );
}
function Guides({ r }: { r: Report }) {
  const { p } = r;
  if (!p.topic)
    return (
      <>
        {(
          [
            ["Buying gold at " + shop, ["purchase-limits", "delivery-and-signature", "cash-back", "membership-to-buy"]],
            ["Choosing what to watch", ["price-per-ounce", "bars-or-coins", "when-it-restocks", "price-limits"]],
            ["Using your membership", ["how-alerts-work", "stock-checks", "phone-push", "membership"]],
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
      {p.topic === "price-limits" && groups.map((g) => <LimitTable key={g} r={r} g={g} />)}
      {p.topic === "price-per-ounce" && <SummaryTable r={r} id="by-weight" title="Gold by weight" head="Weight" lines={weightLines(r)} link={<More href={priceRoot}>All prices</More>} />}
      {p.topic === "bars-or-coins" && <SummaryTable r={r} id="by-type" title="Gold by type" head="Type" lines={groupLines(r)} link={<More href={typeRoot}>Types</More>} />}
      {p.topic === "when-it-restocks" && <Restocks r={r} />}
      {p.topic === "how-alerts-work" && (
        <div className="ps-inline">
          <SetupLink />
          <More href={pricing}>Plan details</More>
        </div>
      )}
    </>
  );
}
function Membership({ r }: { r: Report }) {
  return (
    <>
      <div className="ps-plans">
        {plans.map((tier) => (
          <PlanCard tier={tier} key={tier}>
            <SetupLink seed={{ plan: tier }}>Choose groups</SetupLink>
          </PlanCard>
        ))}
        <article className="ps-plan">
          <div className="ps-between">
            <h3>Default price limits</h3>
            <Icon name="price" size={21} />
          </div>
          <p className="ps-small">One limit per group, {defaultCap}% over {shop}’s lowest price for the same weight. Change each one in the setup or later.</p>
          <ul className="ps-includes">
            {groups.map((g) => {
              const w = shownWeights(g, r.base)[0];
              return (
                <li key={g}>
                  <Icon name="check" size={16} />
                  {groupInfo[g].short} · {w ? capWords(defaultCap, w.low, w.name) + " today" : "+" + defaultCap + "%"}
                </li>
              );
            })}
          </ul>
          <More href={helpRoot + "/price-limits"}>How limits work</More>
        </article>
      </div>
      <section className="ps-panel">
        <h2>What the plan covers</h2>
        <div className="ps-options-summary">
          <div className="ps-option-story">
            <h3>Gold bars and coins</h3>
            <p>
              One plan covers every gold bar and gold coin {shop} sells online, in four groups: {groupList}. Pick one
              group or all four at the same price.
            </p>
          </div>
          <div className="ps-option-story">
            <h3>What triggers an alert</h3>
            <p>
              {shop} has a listing of a picked group back to order online, at or under your price limit. The alert
              names the listing and gives {shop}’s price.
            </p>
          </div>
        </div>
        <p>
          Monthly in US dollars. Cancel from{" "}
          <a href={goldAccount} className="ps-link">
            {account}
          </a>{" "}
          before renewal. Buying gold does not stop billing. Alerts do not place orders or guarantee stock. Gold is
          bought from {shop}, not from RestockWire.
        </p>
        <div className="ps-buttons">
          <More href={helpRoot + "/membership"}>Plan changes</More>
          <More href="/refunds">Refunds</More>
          <More href="/terms">Terms</More>
        </div>
      </section>
    </>
  );
}
const liveGuides: Topic[] = ["how-alerts-work", "price-limits", "purchase-limits", "when-it-restocks"];
function MainSections({ r }: { r: Report }) {
  const { p } = r;
  const g = p.group,
    scope = p.group ?? p.weight ?? p.mint;
  switch (p.kind) {
    case "live":
      return (
        <>
          <GroupDeck r={r} />
          <OpenNow r={r} />
          <Restocks r={r} />
          <SummaryTable r={r} id="by-weight" title="Gold by weight" head="Weight" lines={weightLines(r)} link={<More href={weightRoot}>All weights</More>} />
          <GuideLinks list={liveGuides} title={"Before a " + shop + " gold restock"} />
        </>
      );
    case "country":
      return (
        <>
          <OpenNow r={r} />
          <SummaryTable r={r} id="by-type" title="Gold by type" head="Type" lines={groupLines(r)} link={<More href={typeRoot}>Types</More>} />
          <SummaryTable r={r} id="by-weight" title="Gold by weight" head="Weight" lines={weightLines(r)} link={<More href={weightRoot}>Weights</More>} />
          <SummaryTable r={r} id="by-mint" title="Gold by mint" head="Mint or refiner" lines={mintLines(r)} link={<More href={mintRoot}>Mints</More>} />
          <Restocks r={r} />
          <PriceMoves r={r} />
        </>
      );
    case "catalog":
      return (
        <>
          <ListingTable r={r} title={"Every " + shop + " gold listing"} by="group" limit={40} link={<More href={priceRoot}>Prices per ounce</More>} />
          <SummaryTable r={r} id="by-mint" title="Gold by mint" head="Mint or refiner" lines={mintLines(r)} link={<More href={mintRoot}>Mints</More>} />
        </>
      );
    case "types":
      return (
        <>
          <GroupDeck r={r} detail />
          <SummaryTable r={r} id="by-type" title="The four groups today" head="Type" lines={groupLines(r)} link={<More href={priceRoot}>Prices</More>} />
          <GuideLinks list={["bars-or-coins", "price-per-ounce"]} title="Choosing a group" />
        </>
      );
    case "type":
      return (
        <>
          <ListingTable r={r} title={groupInfo[g!].name + " at " + shop} by={new Set(r.rows.map((x) => x.l.weightSlug)).size > 1 ? "weight" : undefined} limit={16} />
          <LimitTable r={r} g={g!} />
          <Restocks r={r} root={restockPath(g!)} />
          <GroupViews g={g!} current={p.path} />
        </>
      );
    case "weights":
      return (
        <>
          <SummaryTable r={r} id="by-weight" title={"Every weight " + shop + " lists"} head="Weight" lines={weightLines(r)} link={<More href={priceRoot}>Prices per ounce</More>} />
          <GuideLinks list={["price-per-ounce", "bars-or-coins"]} title="Choosing a weight" />
        </>
      );
    case "weight": {
      const w = weightBySlug.get(p.weight!)!;
      const made = [...new Set(w.items.map((l) => l.mint))].flatMap((m) => (m === "other" ? [] : [[mintNames[m], mintPath(m)] as [string, string]]));
      return (
        <>
          <ListingTable r={r} title={weightLabel(w) + " at " + shop} limit={16} />
          <Restocks r={r} root={restockPath(w.slug)} />
          <PriceMoves r={r} />
          <Explore title={"Who makes " + shop + "’s " + w.name + " gold"} label={"Mints with " + w.name + " listings"} items={made} current={p.path} />
          <Explore title="Other weights" label="Gold by weight" items={weightChips(weightPath)} current={p.path} />
        </>
      );
    }
    case "mints":
      return (
        <>
          <SummaryTable r={r} id="by-mint" title={"Mints and refiners at " + shop} head="Mint or refiner" lines={mintLines(r)} link={<More href={listingsRoot}>All listings</More>} />
          <GuideLinks list={["bars-or-coins", "purchase-limits"]} title="Before you pick" />
        </>
      );
    case "mint":
      return (
        <>
          <ListingTable r={r} title={mintNames[p.mint!] + " gold at " + shop} by={r.rows.length > 8 ? "weight" : undefined} limit={16} />
          <Explore title={mintNames[p.mint!] + " by weight"} label={mintNames[p.mint!] + " gold by weight"} items={mintWeightChips(p.mint!)} current={p.path} />
          <Restocks r={r} root={restockPath(p.mint!)} />
          <PriceMoves r={r} />
          <Explore title="Other mints" label="Gold by mint" items={mintChips(mintPath)} current={p.path} />
        </>
      );
    case "mint-weight":
      return (
        <>
          <ListingTable r={r} title={scopeName(p).replace(/^./, (c) => c.toUpperCase()) + " at " + shop} limit={16} />
          <Restocks r={r} root={restockPath(p.mint!)} />
          <Explore
            title={"More from " + mintNames[p.mint!]}
            label={mintNames[p.mint!] + " gold by weight"}
            items={[[plural(mintListings(p.mint!).length, "listing") + " from " + mintNames[p.mint!], mintPath(p.mint!)], ...mintWeightChips(p.mint!)]}
            current={p.path}
          />
        </>
      );
    case "item":
      return (
        <>
          <ItemFacts r={r} />
          <Restocks r={r} root={restockPath(r.rows[0].l.group)} />
          <PriceMoves r={r} />
          <Siblings r={r} />
        </>
      );
    case "prices":
      return (
        <>
          <PriceTable r={r} title={g ? groupInfo[g].name + " by price per ounce" : "Every listing by price per ounce"} />
          {g ? <LimitTable r={r} g={g} /> : groups.map((x) => <LimitTable key={x} r={r} g={x} />)}
          <Explore title="Prices by group" label="Prices by group" items={groupChips(pricePath, ["All gold", priceRoot])} current={p.path} note="Each group has its own price limit in an alert." />
          {g && <GroupViews g={g} current={p.path} />}
        </>
      );
    case "price-history":
      return (
        <>
          <PriceMoves r={r} full />
          <PriceTable r={r} title="Prices now" />
          <Explore
            title="Price history by group and weight"
            label="Price history"
            items={[...groupChips(priceHistoryPath, ["All gold", priceHistoryRoot]), ...weightChips(priceHistoryPath)]}
            current={p.path}
          />
        </>
      );
    case "restocks":
      return (
        <>
          <Restocks r={r} full />
          <OpenNow r={r} />
          <Explore
            title="Restock history by group, weight and mint"
            label="Restock history"
            items={[...groupChips(restockPath, ["All gold", restockRoot]), ...weightChips(restockPath), ...mintChips(restockPath)]}
            current={p.path}
            note={"The record begins on " + recordDay + ", the day RestockWire began reading " + shop + " gold."}
          />
          {scope && g && <GroupViews g={g} current={p.path} />}
        </>
      );
    case "sell-outs":
      return (
        <>
          <SellOuts r={r} />
          <Restocks r={r} root={g ? restockPath(g) : restockRoot} />
          <Explore title="Sell-out timing by group" label="Sell-out timing" items={groupChips(selloutPath, ["All gold", selloutRoot])} current={p.path} />
          <GuideLinks list={["when-it-restocks", "how-alerts-work"]} title="Being ready for the next one" />
        </>
      );
    case "guide":
    case "guides":
      return <Guides r={r} />;
    case "pricing":
      return <Membership r={r} />;
  }
}
export function related(p: PageSpec) {
  const { group: g, kind: k } = p;
  const paths = [
    p.mint && p.weight && mintPath(p.mint),
    p.weight && weightPath(p.weight),
    g && k !== "type" && typePath(g),
    g && k !== "prices" && pricePath(g),
    g && k !== "restocks" && restockPath(g),
    p.mint && k !== "mint" && mintPath(p.mint),
    p.weight && k !== "restocks" && restockPath(p.weight),
    k === "pricing" && helpRoot + "/membership",
    k === "guide" && pricing,
    k === "live" && us,
    k === "country" && listingsRoot,
    k === "catalog" && priceRoot,
    k === "types" && weightRoot,
    k === "weights" && mintRoot,
    k === "mints" && typeRoot,
    k === "prices" && helpRoot + "/price-limits",
    k === "prices" && priceHistoryRoot,
    k === "price-history" && priceRoot,
    k === "restocks" && selloutRoot,
    k === "sell-outs" && restockRoot,
    helpRoot + "/how-alerts-work",
    goldRoot,
    us,
    restockRoot,
    helpRoot,
  ];
  return [...new Set(paths)]
    .flatMap((url) => {
      const q = url && url !== p.path ? pageFor(url) : undefined;
      return q ? [q] : [];
    })
    .slice(0, 4);
}
/** Pages that read the public stock. The rest render from the catalog alone. */
const dataGuides: Topic[] = ["price-limits", "price-per-ounce", "bars-or-coins", "when-it-restocks"];
export function liveKind(p: PageSpec) {
  if (p.kind === "guide") return !!p.topic && dataGuides.includes(p.topic);
  return p.kind !== "guides";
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
          RestockWire · {shop} gold guide updated <time dateTime={editorialDate}>{editorialDay}</time>. Listing names,
          weights and prices are {shop}’s own. RestockWire is independent, isn’t affiliated with {shop} and doesn’t sell
          gold.{" "}
          {liveKind(p) && p.kind !== "pricing" && (
            <>
              Public stock, prices and history are delayed by at least 5 minutes. Member alerts skip this delay. Stock
              tables use Eastern time. <a href={helpRoot + "/stock-checks"}>How these checks work</a>.
            </>
          )}
        </p>
      </div>
    </>
  );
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
      <End r={r} faqs={allQuestions(r)} />
      <SetupHost live={liveKind(p) && p.kind !== "pricing"} />
    </div>
  );
}
