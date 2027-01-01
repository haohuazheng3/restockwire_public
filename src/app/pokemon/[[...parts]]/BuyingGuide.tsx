import { PendingLink as Link } from "@/components/ui/PendingLink";
import { StockIcon } from "@/components/stock/StockIcon";
import { JsonLd } from "@/components/seo/JsonLd";
import { Faq } from "@/components/seo/Faq";
import { ORG_ID, WEBSITE_ID } from "@/lib/seo/siteLd";
import { base, listings, plans, products, retailers } from "@/lib/pokemon/catalog";
import { buyerGuides, buyerUrl, buyingPath, type BuyerGuide, type BuyerTopic } from "@/lib/pokemon/buying";
import { buyerAdvice } from "@/lib/pokemon/buyerAdvice";
import { buyerItems, buyingOptions, singleUpc, doubleUpc, type BuyingOptions } from "@/lib/pokemon/buyerData";
import { drawingUrl } from "@/lib/pokemon/events";
import { setupEntry } from "@/lib/pokemon/entry";
import { localListing } from "@/lib/pokemon/local";
import { planTargets, publicDelayLabel } from "@/lib/pokemon/guides";
import { available, help, historyPath, pricing, timingPath } from "@/lib/pokemon/pages";
import { productMsrp, priceGuide } from "@/lib/pokemon/prices";
import { usd } from "@/lib/pokemon/retailHistory";
import { publicBoard } from "@/lib/pokemon/publicBoard";
import { offerHistory } from "@/lib/pokemon/publicRead";
import { CurrentNotices, RecentNotices, releaseFeed } from "./Releases";
import { MarketIndex } from "./OfferHistory";
import { EarlierReports } from "./EarlierReports";
import { drawingReports, groupReports, preorderReports } from "@/lib/pokemon/reportArchive";
import { action, CostcoOptions, RetailChoices, UpcCompare, SellerCheck, WarehouseLookup } from "./BuyingTools";

const checked = "2026-12-26";
const drawingRules = "https://www.walmart.com/help/article/drawing-rules-and-faqs/ca1d27dd99c74b9eafb434f9c4c5a980";
const schedule = "https://press.pokemon.com/en/Items/Schedule/Pokemon-Trading-Card-Game?types=3";
type Notices = Awaited<ReturnType<typeof releaseFeed>>["current"];

function lead(id: BuyerTopic, options: BuyingOptions, notices: Notices) {
  const n = (quantity: number, word: string) => quantity + " " + word + (quantity === 1 ? "" : "s");
  switch (id) {
    case "at-msrp":
      return (
        (options.matches.length
          ? `RestockWire observed ${n(options.matches.length, "shipping offer")} at or below US MSRP.`
          : "The last check found no confirmed shipping offers at or below US MSRP.") +
        " Compare the same sealed package, check the seller and set a 0% price limit if you want to wait for retail."
      );
    case "under-60":
      return (
        (options.under.length
          ? `RestockWire found ${n(options.under.length, "shipping offer")} below $60. The lowest was ${usd(options.under[0].price)} at ${retailers[options.under[0].l.store]}.`
          : "The last check found no confirmed online offers below $60.") +
        " For a gift this weekend, check the delivery date before choosing a set. Prices exclude shipping and tax."
      );
    case "costco-restock-alerts":
      return `Watch the exact Costco item number. RestockWire checks online ordering for ${options.rows.length} Pokémon bundles and local warehouses for item ${localListing.sku} only. A verified waiting room can prompt a separate alert. You still need to join at Costco.`;
    case "walmart-drawings":
      return (
        (notices.length
          ? `RestockWire found ${n(notices.length, "Walmart Pokémon drawing notice")}. ${notices[0].title} · ${notices[0].detail.replace(/[.]$/, "")}.`
          : "RestockWire saw no Walmart Pokémon drawing at the last check.") +
        " Sign in and enter at Walmart during the posted window. If selected, Walmart places the order automatically."
      );
    case "preorders":
      return (
        (notices.length
          ? `RestockWire observed ${n(notices.length, "preorder notice")} for sealed Pokémon products.`
          : "RestockWire saw no confirmed Pokémon preorder at the last check.") +
        " Check Walmart or Amazon for a preorder button on the exact package. An announced release date doesn’t tell you when orders open."
      );
    case "30th-celebration-upc-price":
      return `US MSRP is ${usd(priceGuide(singleUpc).cents)} for one Pokémon 30th Celebration Ultra-Premium Collection (UPC), Day or Night. RestockWire recorded a Costco reference of ${usd(priceGuide(doubleUpc).cents)} for the pair. Confirm the pack count before comparing current offers.`;
    case "restock-alerts-vs-discord":
      return `Use a local group for shelf sightings and store lines. Choose automatic alerts for a specific online product and price. RestockWire lets you check stock free without social media. Phone Push and email alerts start at $${plans[0].usd} per month for ${plans[0].limit} products.`;
  }
}

export function GuideLinks({ topics, heading = "Buying guides" }: { topics?: BuyerTopic[]; heading?: string }) {
  const list = buyerGuides.filter((g) => !topics || topics.includes(g.id));
  return (
    <nav className="space-y-3" aria-label={heading}>
      <h2 className="text-lg font-semibold">{heading}</h2>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((g) => (
          <Link
            key={g.id}
            className="pane pane-hover flex min-h-16 items-center gap-3 px-4 py-3 text-sm font-medium"
            href={buyerUrl(g.id)}
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-pane-2 text-accent">
              <StockIcon name={g.icon} className="size-5" />
            </span>
            {g.short}
            <span className="ms-auto text-accent" aria-hidden>
              →
            </span>
          </Link>
        ))}
      </div>
    </nav>
  );
}

function SocialComparison() {
  return (
    <section className="pane p-4 sm:p-6">
      <h2 className="text-lg font-semibold">What do I need to keep checking?</h2>
      <table className="mt-3 w-full table-fixed text-start text-sm">
        <thead className="text-xs text-ink-2">
          <tr>
            <th className="w-1/4 pb-2 text-start">Option</th>
            <th className="pb-2 pe-3 text-start">What you get</th>
            <th className="pb-2 text-start">Your next step</th>
          </tr>
        </thead>
        <tbody>
          {[
            ["Community", "Local reports when someone posts", "Verify the time, location and item."],
            ["Free tracker", `US shipping · ${publicDelayLabel}`, "Check stock and prices yourself."],
            ["Paid alerts", planTargets, "Open the retailer link and check out."],
          ].map(([name, info, step]) => (
            <tr key={name} className="border-t border-line align-top">
              <th className="py-3 pe-2 text-start font-medium [overflow-wrap:anywhere]">{name}</th>
              <td className="py-3 pe-3 text-ink-2">{info}</td>
              <td className="py-3 text-ink-2">{step}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-ink-2">
        Costco uses a fixed online schedule. Store reports and release notices have separate checks. Delivery times
        vary.
      </p>
      <nav className="mt-2 flex flex-wrap gap-x-5">
        <Link className={action} href="/">
          Open the free tracker →
        </Link>
        <Link className={action} href={pricing}>
          Compare monthly plans →
        </Link>
      </nav>
    </section>
  );
}

function TargetPrices({ etbsOnly = false }: { etbsOnly?: boolean }) {
  const rows = products
    .filter((p) => p.name === "Elite Trainer Box" || (!etbsOnly && p.name === "Booster Bundle"))
    .flatMap((p) => {
      const price = productMsrp(p.id);
      return price ? [{ p, price }] : [];
    });
  return (
    <section className="pane p-4 sm:p-6">
      <h2 className="text-lg font-semibold">Choose a box at its US MSRP</h2>
      <p className="mt-1 text-sm text-ink-2">
        These are watch limits, not current offers. Each alert starts with that exact product selected.
      </p>
      <ul className="mt-2 grid gap-x-6 sm:grid-cols-2">
        {rows.map(({ p, price }) => (
          <li key={p.id} className="flex items-center justify-between gap-3 border-t border-line py-2 text-sm">
            <Link href={p.path} className="font-medium hover:text-accent">
              {p.series}
              <span className="block text-xs text-ink-2">{p.name}</span>
            </Link>
            <Link
              className={action + " shrink-0"}
              href={setupEntry(p.path) + "&msrp=1"}
              aria-label={"Set " + p.title + " alert at " + usd(price)}
            >
              <StockIcon name="bell" />
              {usd(price)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export async function ShoppingHelp({ slug }: { slug: string }) {
  if (slug === "msrp-alerts") return <TargetPrices etbsOnly />;
  if (slug === "costco-before-you-drive") return <WarehouseLookup />;
  if (slug === "avoid-marketplace-sellers") return <SellerCheck market={await offerHistory()} />;
  return null;
}

function GuideIndex({ options, market }: { options: BuyingOptions; market: Awaited<ReturnType<typeof offerHistory>> }) {
  const count = new Set(options.active.map((r) => r.l.product.id)).size;
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          url: base + buyingPath,
          name: "How to buy Pokémon cards at US retailers",
          isPartOf: { "@id": WEBSITE_ID },
          mainEntity: {
            "@type": "ItemList",
            numberOfItems: buyerGuides.length,
            itemListElement: buyerGuides.map((g, i) => ({
              "@type": "ListItem",
              position: i + 1,
              name: g.short,
              url: base + buyerUrl(g.id),
            })),
          },
        }}
      />
      <p className="max-w-3xl leading-relaxed" data-pokemon-verdict="">
        Start with the exact box, then compare the seller and shipping price. RestockWire{" "}
        {count
          ? "confirmed online availability for " + count + (count === 1 ? " product" : " products")
          : "found no confirmed online offer"}{" "}
        in the US at the last check. Check the delivery date before you pay.
      </p>
      <GuideLinks heading="What do you want to buy?" />
      <SellerCheck market={market} />
      <div className="flex flex-wrap gap-x-5">
        <Link className={action} href={help + "/avoid-marketplace-sellers"}>
          Check third-party prices →
        </Link>
        <Link className={action} href={historyPath}>
          Look up a past drop →
        </Link>
        <Link className={action} href={help + "/stock-status"}>
          Verify a restock →
        </Link>
        <Link className={action} href={available}>
          All confirmed offers →
        </Link>
      </div>
      <Faq
        title="Before you place an order"
        items={[
          {
            q: "Can I buy the cards from RestockWire?",
            a: "No. RestockWire tracks stock and links to retailers. The retailer handles your payment, shipping and returns.",
          },
          {
            q: "Do I need to pay to see shipping stock?",
            a: "No. You can check the stock tracker and seller history without signing in. A paid plan adds alerts for later changes.",
          },
          {
            q: "Does a queue mean a box is available?",
            a: "No. A waiting room controls entry to a sale. Verify the buying option and price after you get through.",
          },
        ]}
      />
    </>
  );
}

export async function BuyingGuide({ guide }: { guide?: BuyerGuide }) {
  const id = guide?.id;
  const items = buyerItems(id);
  const calendar = id === "walmart-drawings" || id === "preorders";
  const [board, market, feed] = await Promise.all([
    publicBoard().catch(() => null),
    offerHistory(),
    calendar ? releaseFeed({ items }) : null,
  ]);
  const options = buyingOptions(board, items, board?.now ?? 0);
  if (!guide)
    return (
      <>
        <GuideIndex options={options} market={market} />
        <MarketIndex items={items} market={market} />
      </>
    );
  const type = id === "walmart-drawings" ? "drawing" : "preorder";
  const notices = (feed?.current ?? [])
    .filter((r) => r.event.kind === type)
    .sort((a, b) => (a.event.startsAt ?? 0) - (b.event.startsAt ?? 0));
  const past = (feed?.past ?? []).filter((r) => r.event.kind === type);
  const advice = buyerAdvice[guide.id];
  const reported =
    id === "walmart-drawings"
      ? drawingReports({ subject: "Pokémon cards at Walmart", rows: items.filter((l) => l.store === "walmart") })
      : id === "preorders"
        ? preorderReports({ subject: "Pokémon card preorders", rows: listings })
        : id === "costco-restock-alerts"
          ? groupReports({ subject: "Pokémon cards at Costco", rows: items.filter((l) => l.store === "costco") })
          : id === "30th-celebration-upc-price"
            ? groupReports({ subject: "30th Celebration Ultra-Premium Collection listings", rows: items })
            : null;
  const summary = lead(guide.id, options, notices);
  const url = base + buyerUrl(guide.id);
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Article",
          url,
          headline: guide.title,
          description: summary,
          mainEntityOfPage: url,
          datePublished: checked,
          dateModified: checked,
          inLanguage: "en-US",
          author: { "@type": "Organization", "@id": ORG_ID, name: "RestockWire", url: base },
          publisher: { "@id": ORG_ID },
          isPartOf: { "@id": WEBSITE_ID },
        }}
      />
      <p className="max-w-3xl text-base leading-relaxed sm:text-lg" data-pokemon-verdict="">
        {summary}
      </p>
      {id === "at-msrp" && <RetailChoices options={options} />}
      {id === "under-60" && <RetailChoices options={options} budget />}
      {id === "costco-restock-alerts" && <CostcoOptions options={options} market={market} />}
      {id === "30th-celebration-upc-price" && <UpcCompare options={options} />}
      {id === "restock-alerts-vs-discord" && <SocialComparison />}
      {calendar && (
        <>
          <CurrentNotices rows={notices} hideEmpty />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {type === "drawing" ? (
              <>
                <a className="btn btn-sm btn-primary" href={drawingUrl}>
                  Check Walmart drawings ↗
                </a>
                <a className={action} href={drawingRules}>
                  Walmart’s drawing rules ↗
                </a>
              </>
            ) : (
              <>
                <a className={action} href={schedule}>
                  Pokémon product schedule ↗
                </a>
                <Link className={action} href={timingPath}>
                  Check intervals →
                </Link>
              </>
            )}
          </div>
        </>
      )}
      <section className="grid gap-3 md:grid-cols-3" aria-label="Buying steps">
        {advice.advice.map(([heading, body], i) => (
          <div key={heading} className="pane p-4 sm:p-5">
            <span className="mb-2 grid size-8 place-items-center rounded-xl bg-pane-2 text-sm font-semibold text-accent">
              {i + 1}
            </span>
            <h2 className="font-semibold">{heading}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{body}</p>
          </div>
        ))}
      </section>
      {id === "at-msrp" && <SellerCheck market={market} />}
      {(id === "at-msrp" || id === "under-60") && <TargetPrices />}
      {calendar && (
        <>
          <RecentNotices rows={past} />
          <Link
            className="btn btn-primary btn-sm"
            href={type === "drawing" ? "/pokemon/setup?focus=walmart" : "/pokemon/setup"}
          >
            {type === "drawing" ? "Choose Walmart products" : "Choose products to watch"}
          </Link>
        </>
      )}
      {reported && <EarlierReports view={reported} path={buyerUrl(guide.id)} />}
      <Faq title="Before you buy" items={[...advice.faq, ...(reported?.answers ?? [])]} />
      <nav aria-label="Related buying questions" className="flex flex-wrap gap-x-5">
        {advice.next.map(([href, label]) => (
          <Link className={action} href={href} key={href}>
            {label} →
          </Link>
        ))}
        <Link className={action} href={buyingPath}>
          Buying guide →
        </Link>
      </nav>
      <p className="text-xs text-ink-2">
        Guide reviewed <time dateTime={checked}>{checked}</time> UTC · Stock and prices use their own check times.
      </p>
      <MarketIndex items={items} market={market} />
    </>
  );
}
