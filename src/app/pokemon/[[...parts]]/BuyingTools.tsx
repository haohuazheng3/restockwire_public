import { PendingLink as Link } from "@/components/ui/PendingLink";
import { StockIcon } from "@/components/stock/StockIcon";
import { CostcoFinder } from "@/components/pokemon/CostcoFinder";
import { retailers, type Listing } from "@/lib/pokemon/catalog";
import { budgetCeiling, doubleUpc, sellerExamples, singleUpc, type BuyingOptions } from "@/lib/pokemon/buyerData";
import { buyerUrl } from "@/lib/pokemon/buying";
import { bundles, costcoPath, directoryPath, shortNames, warehouses } from "@/lib/pokemon/costcoDirectory";
import { setupEntry } from "@/lib/pokemon/entry";
import { storeChoice } from "@/lib/pokemon/guides";
import { localListing } from "@/lib/pokemon/local";
import { recentCostcoQueues, type MarketData } from "@/lib/pokemon/offerHistory";
import { priceGuide, priceGuidePath } from "@/lib/pokemon/prices";
import { difference, usd } from "@/lib/pokemon/retailHistory";
import { Stamp } from "./History";
import { CheckClock } from "./StockRefresh";

export const action = "inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-accent hover:underline";
const costcoHelp = "https://customerservice.costco.com/app/answers/detail/a_id/8162/~/give-us-a-call";
const warehouseLocations = warehouses.map((w) => [w.label, w.region, w.path] as [string, string, string]);

export function ProductName({ l }: { l: Listing }) {
  return (
    <Link href={l.path} className="font-semibold hover:text-accent">
      {l.product.title}
      {l.variant ? " · " + l.variant : ""} →
      <span className="mt-0.5 block text-xs font-medium text-ink-2">
        {retailers[l.store]} · {l.sku}
      </span>
    </Link>
  );
}

export function ReadyToBuy({ rows, heading }: { rows: BuyingOptions["priced"]; heading: string }) {
  if (!rows.length) return null;
  return (
    <section className="pane px-4 py-3 sm:px-6">
      <h2 className="py-1 text-lg font-semibold">{heading}</h2>
      <ul className="divide-y divide-line">
        {rows.map(({ l, msrp, price, at }) => (
          <li
            key={l.key}
            className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 py-3 sm:grid-cols-[1fr_auto_10rem]"
          >
            <div className="text-sm">
              <ProductName l={l} />
              {at && <CheckClock className="block text-xs text-ink-2" at={at} item={l.key} label="Checked " />}
            </div>
            <div className="text-end tabular-nums">
              <p className="text-lg font-semibold">{usd(price)}</p>
              <p className="text-xs text-ink-2">{msrp ? difference(price, msrp) : "Check pack size"}</p>
            </div>
            <a
              href={l.url}
              target="_blank"
              rel="noopener noreferrer"
              className={action + " col-span-2 sm:col-span-1 sm:justify-end"}
            >
              Check {retailers[l.store]} ↗
            </a>
          </li>
        ))}
      </ul>
      <p className="pb-1 text-xs leading-relaxed text-ink-2">
        US item prices before tax and shipping. Confirm the seller, ZIP and arrival date in your cart.
      </p>
    </section>
  );
}

export function RetailChoices({ options, budget = false }: { options: BuyingOptions; budget?: boolean }) {
  const matches = budget ? options.under : options.matches;
  const next = budget ? [] : options.premium.slice(0, 3);
  return (
    <>
      <ReadyToBuy
        rows={matches}
        heading={budget ? "Shipping offers under " + usd(budgetCeiling) : "Shipping at or below US MSRP"}
      />
      {!!next.length && (
        <section className="pane p-4 sm:p-6">
          <h2 className="text-lg font-semibold">Closest offers above MSRP</h2>
          <p className="mt-1 text-sm text-ink-2">If you can wait, use the suggested price as your limit.</p>
          <ul className="mt-2 divide-y divide-line">
            {next.map(({ l, price, msrp, extra, at }) => (
              <li key={l.key} className="flex flex-wrap items-center justify-between gap-x-4 py-3 text-sm">
                <div>
                  <ProductName l={l} />
                  {at && <CheckClock className="block text-xs text-ink-2" at={at} item={l.key} label="Checked " />}
                </div>
                <div className="tabular-nums sm:text-end">
                  <span className="font-semibold">{usd(price)}</span> · {usd(extra)} over
                  <div>
                    <Link href={setupEntry(l.path) + "&msrp=1"} className={action}>
                      <StockIcon name="bell" />
                      Alert at {usd(msrp)}
                    </Link>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export function SellerCheck({ market }: { market: MarketData }) {
  const examples = sellerExamples(market);
  return (
    <section className="pane space-y-2 p-4 sm:p-6">
      <h2 className="text-lg font-semibold">Who is selling the box?</h2>
      <p className="max-w-2xl text-sm leading-relaxed">
        Check “Sold by” before “Ships from.” The retailer may deliver another seller’s order.
      </p>
      {examples.length > 0 && (
        <>
          <ul className="grid gap-3 sm:grid-cols-2">
            {examples.map(({ l, reference, quote }) => (
              <li key={l.key} className="rounded-xl bg-pane-2 p-4 text-sm">
                <ProductName l={l} />
                <p className="mt-2 text-xs break-words text-ink-2">Third party{quote.seller && " · " + quote.seller}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  {usd(quote.latest)}{" "}
                  <span className="text-sm font-medium text-ink-2">· {difference(quote.latest, reference)}</span>
                </p>
                <p className="text-xs text-ink-2">
                  Observed <Stamp time={quote.last} />
                </p>
                <Link className={action} href={priceGuidePath + "#" + l.product.id}>
                  Compare with {usd(reference)} MSRP →
                </Link>
              </li>
            ))}
          </ul>
          <p className="text-xs leading-relaxed text-ink-2">
            RestockWire’s latest comparable third-party shipping quotes by store. These are asking prices. Neither
            retailer stock nor a completed sale is implied.
          </p>
        </>
      )}
      <div className="flex flex-wrap gap-x-5">
        <a
          className={action}
          href="https://www.walmart.com/help/article/marketplace-sellers-on-walmart/33258c6228d94acbbcbdaf6b7b0b616b"
        >
          Walmart seller guide ↗
        </a>
        <a className={action} href="https://www.amazon.com/gp/help/customer/display.html?nodeId=GEF528GN65XSJ7V8">
          Amazon seller guide ↗
        </a>
      </div>
    </section>
  );
}

export function WarehouseLookup() {
  return (
    <section className="pane space-y-3 p-4 sm:p-6">
      <h2 className="text-lg font-semibold">Find local stock before you leave</h2>
      <p className="max-w-2xl text-sm leading-relaxed">
        Choose a city or warehouse for {shortNames[localListing.sku]} · item {localListing.sku}. Near a state line?
        Search both towns. Nearby alerts use a ZIP and {storeChoice}.
      </p>
      <CostcoFinder locations={warehouseLocations} suffix={"/in-store/" + localListing.sku} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Link href={setupEntry(localListing.path) + "&near=1&step=2"} className="btn btn-sm btn-primary">
          Set nearby alert
        </Link>
        <Link className={action} href={directoryPath}>
          All locations →
        </Link>
        <a className={action} href={costcoHelp}>
          Call a warehouse ↗
        </a>
      </div>
    </section>
  );
}

export function CostcoOptions({ options, market }: { options: BuyingOptions; market: MarketData }) {
  const queues = recentCostcoQueues(market);
  return (
    <>
      <section className="pane p-4 sm:p-6">
        <h2 className="text-lg font-semibold">Which Costco bundles can I track?</h2>
        <p className="my-2 text-sm text-ink-2">
          Check the item number on the entire multipack. The shipping check has no price.
        </p>
        <ul className="divide-y divide-line">
          {bundles.map((l) => {
            const r = options.rows.find((r) => r.l.key === l.key);
            const queue = queues.get(l.key);
            return (
              <li className="grid items-center gap-x-3 py-3 sm:grid-cols-[minmax(0,1.25fr)_1fr_auto]" key={l.key}>
                <div>
                  <Link href={l.path} className="text-sm font-semibold hover:text-accent">
                    {shortNames[l.sku]} →
                  </Link>
                  <span className="block text-xs text-ink-2">Item {l.sku}</span>
                </div>
                <div className="mt-1 text-sm sm:mt-0">
                  <Link className="hover:underline" href={costcoPath(undefined, "online", l)}>
                    {r?.confirmed ? "Shipping confirmed" : r?.ineligible ? "Sold out online" : "Check Costco shipping"}
                  </Link>
                  {r?.at && <CheckClock className="block text-xs text-ink-2" at={r.at} item={l.key} />}
                  {queue && (
                    <Link className={action} href={costcoPath(undefined, "queue", l)}>
                      Waiting room seen <Stamp time={queue.last} /> →
                    </Link>
                  )}
                </div>
                <Link
                  href={l.sku === localListing.sku ? directoryPath : costcoPath(undefined, "in-store", l)}
                  className={action}
                >
                  {l.sku === localListing.sku ? "Find a warehouse" : "Call for local stock"} →
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap gap-x-5 border-t border-line pt-2">
          <Link className={action} href={costcoPath(undefined, "online")}>
            Shipping · fixed checks →
          </Link>
          <Link className={action} href={costcoPath(undefined, "in-store")}>
            Warehouses · local checks →
          </Link>
          <Link className={action} href={costcoPath(undefined, "queue")}>
            {queues.size ? "Verified waiting rooms" : "No verified waiting room"} →
          </Link>
        </div>
      </section>
      <WarehouseLookup />
    </>
  );
}

export function UpcCompare({ options }: { options: BuyingOptions }) {
  const single = options.rows.find((r) => r.l.product.id === singleUpc)!.l.product;
  const pair = options.rows.find((r) => r.l.product.id === doubleUpc)!;
  const one = priceGuide(single.id),
    two = priceGuide(pair.l.product.id);
  const gap = one.cents * 2 - two.cents;
  return (
    <>
      <section className="grid gap-3 sm:grid-cols-2">
        <div className="pane p-5">
          <h2 className="font-semibold">One Day or Night box</h2>
          <p className="display mt-2 text-3xl">{usd(one.cents)}</p>
          <p className="mb-2 text-sm text-ink-2">US MSRP · Two singles total {usd(one.cents * 2)}</p>
          <Link className={action} href={single.path}>
            Compare sellers and stock →
          </Link>
        </div>
        <div className="pane p-5">
          <h2 className="font-semibold">Costco Day + Night · {pair.l.sku}</h2>
          <p className="display mt-2 text-3xl">{usd(two.cents)}</p>
          <p className="mb-2 text-sm text-ink-2">Past online price · About {usd(Math.round(two.cents / 2))} per box</p>
          <Link className={action} href={pair.l.path}>
            {pair.confirmed
              ? "Shipping confirmed · Verify price"
              : pair.ineligible
                ? "Sold out online · Check history"
                : "Check Costco shipping"}{" "}
            →
          </Link>
        </div>
      </section>
      <p className="text-sm leading-relaxed text-ink-2">
        RestockWire’s comparison puts the Costco reference {usd(Math.abs(gap))} {gap >= 0 ? "below" : "above"} two
        single-box MSRPs before tax and shipping. Check the{" "}
        <a className="text-accent hover:underline" href={one.source}>
          single-box release price ↗
        </a>{" "}
        and{" "}
        <Link className="text-accent hover:underline" href={priceGuidePath + "#" + pair.l.product.id}>
          Costco reference →
        </Link>
        .
      </p>
      <ReadyToBuy rows={options.priced} heading="Confirmed single-box shipping prices" />
      <nav className="flex flex-wrap gap-x-5">
        <Link href={setupEntry(single.path) + "&msrp=1"} className="btn btn-primary btn-sm">
          Alert at {usd(one.cents)}
        </Link>
        <Link className={action} href={buyerUrl("costco-restock-alerts")}>
          Track the Costco two-pack →
        </Link>
      </nav>
    </>
  );
}
