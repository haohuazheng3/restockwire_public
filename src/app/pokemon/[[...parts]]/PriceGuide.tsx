import { type HistorySnapshot, forListings } from "@/lib/pokemon/history";
import { listings } from "@/lib/pokemon/catalog";
import { help, historyPath } from "@/lib/pokemon/pages";
import { Stamp } from "./History";
import { Faq } from "@/components/seo/Faq";
import { JsonLd } from "@/components/seo/JsonLd";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { base, products, sets, slug } from "@/lib/pokemon/catalog";
import { timingFaq } from "@/lib/pokemon/guides";
import { priceText } from "@/lib/pokemon/options";
import { priceGuide, priceGuideDate, priceGuidePath } from "@/lib/pokemon/prices";
import { setupPath } from "@/lib/pokemon/setup";
import { buyerUrl } from "@/lib/pokemon/buying";

const reviewed = new Date(priceGuideDate).toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "long" });
const rows = products.map((product) => {
  const price = priceGuide(product.id);
  const label = price.kind === "msrp" ? "US MSRP" :
    price.kind === "variant" ? "5 packs · Target reference" : "Costco online reference";
  return { product, price, label, usd: "$" + priceText(price.cents) };
});
const groups = [
  ...sets.map((name) => ({
    id: slug(name),
    name,
    items: rows.filter(({ product, price }) => product.series === name && price.kind !== "retail"),
  })),
  { id: "costco", name: "Costco multipacks", items: rows.filter(({ price }) => price.kind === "retail") },
].filter((group) => group.items.length);

const publishers: Record<string, string> = {
  "pokeguardian.com": "PokeGuardian",
  "phdgames.com": "PHD Games",
  "pocketmonsters.net": "PocketMonsters",
  "icv2.com": "ICv2",
  "pokebeach.com": "PokéBeach",
  "potomacdist.com": "Potomac Distribution",
  "costco.com": "Costco",
  "target.com": "Target",
  "setpulls.com": "SetPulls",
};

function Source({ url }: { url: string }) {
  const domain = new URL(url).hostname.replace(/^www\./, "");
  return (
    <a
      className="underline decoration-line-2 underline-offset-4 hover:text-accent"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
    >
      {publishers[domain] ?? domain}
    </a>
  );
}

const faq = [
  {
    q: "What does MSRP mean for Pokémon cards?",
    a: "MSRP is the manufacturer’s suggested retail price. We check US distributor catalogs and product announcements for each package. Stores set their own prices. Open a product name to see recent offers and check times.",
  },
  {
    q: "What price triggers a restock alert?",
    a: "A paid alert with a price limit requires a confirmed online restock at or below your saved item price in USD, before tax and shipping. We also alert you when an in-stock offer drops from above your limit to your limit or less on two matching checks. If the retailer price is missing, we wait for a confirmed price.",
  },
  {
    q: "Why do Costco bundles have a separate price?",
    a: "We use the observed Costco.com price for each full bundle because those combinations carry no manufacturer’s MSRP. These are historical references. Costco alerts don’t have price limits. Check the current price before buying.",
  },
  timingFaq,
];

export function PriceGuide({archive}:{archive?:HistorySnapshot}={}) {
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          url: base + priceGuidePath,
          name: "US Pokémon TCG suggested retail prices and store references",
          numberOfItems: rows.length,
          itemListElement: groups
            .flatMap((group) => group.items)
            .map(({ product, label, usd, price }, i) => ({
              "@type": "ListItem",
              position: i + 1,
              name: product.title,
              url: base + product.path,
              description: label + " " + usd + " USD. " + price.note +
                (price.kind === "variant" ? " 4 packs · US MSRP $" + priceText(price.fourPackMsrp) + "." : ""),
            })),
        }}
      />
      <div className="space-y-4">
        <p className="max-w-3xl leading-relaxed" data-pokemon-verdict="">Use the US MSRP for a standard box and match the pack count for tins or bundles.{" "}
          <a className="font-semibold text-accent hover:underline" href="#offer-history">Compare recorded listing prices ↓</a></p>
        <nav className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-accent">
          <Link href={buyerUrl("at-msrp")}>In stock at MSRP →</Link>
          <Link href={buyerUrl("under-60")}>Shop under $60 →</Link>
          <Link href={buyerUrl("30th-celebration-upc-price")}>Compare UPC prices →</Link>
        </nav>
        <dl className="grid grid-cols-2 gap-2 sm:gap-4">
          {[
            ["Standard Elite Trainer Box", "$49.99"],
            ["Booster Bundle (6 packs)", "$26.94"],
          ].map(([name, amount]) => (
            <div key={name} className="pane flex flex-col justify-between gap-3 p-4 sm:p-6">
              <dt className="text-sm font-medium sm:text-base">{name}</dt>
              <dd className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="display text-2xl tabular-nums sm:text-3xl">{amount}</span>
                <span className="text-xs font-medium text-ink-2">US MSRP</span>
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-ink-2">
          <Link className="font-medium text-accent" href={help+"/msrp-alerts"}>Set an MSRP limit →</Link>{" · "}
          <Link className="font-medium text-accent" href={historyPath}>Recent restocks →</Link>{" · "}
          Reference prices in USD before tax and shipping. Reviewed <time dateTime={priceGuideDate}>{reviewed}</time>.
        </p>
        <nav className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium text-accent" aria-label="Jump to a Pokémon price list">
          {groups.map(({ id, name }) => (
            <a key={id} className="inline-flex min-h-9 items-center hover:underline" href={"#" + id}>
              {name}
            </a>
          ))}
        </nav>
      </div>
      {groups.map(({ id, name, items }) => (
        <section key={id} id={id} aria-labelledby={id + "-heading"} className="pane scroll-mt-28 px-5 py-2 sm:px-7">
          <div className="space-y-1 py-4">
            <h2 id={id + "-heading"} className="text-xl font-semibold">
              {name}
            </h2>
            {id === "costco" && (
              <Link href="/pokemon/us/retailers/costco" className="text-sm text-accent hover:underline">
                Check {items.length} Costco {items.length === 1 ? "bundle" : "bundles"} →
              </Link>
            )}
          </div>
          <ul className="divide-y divide-line border-t border-line">
            {items.map(({ product, price, label, usd }) => {
              const last=forListings(archive?.events??[],listings.filter(l=>l.product.id===product.id)).find(r=>r.msrp===true);
              return (
              <li
                key={product.id}
                id={product.id}
                className="grid scroll-mt-28 items-center gap-3 py-5 sm:grid-cols-[1fr_auto] sm:gap-5"
              >
                <div className="space-y-1">
                  <Link className="font-semibold hover:text-accent hover:underline" href={product.path}>
                    {id === "costco" ? product.title : product.name}{" "}
                    <span aria-hidden className="text-accent">
                      →
                    </span>
                  </Link>
                  <p className="text-sm text-ink-2">
                    {price.kind === "variant" && <strong>4 packs · US MSRP ${priceText(price.fourPackMsrp)}. </strong>}
                    {price.note}
                  </p>
                  {last&&<Link href={last.l.path} className="text-xs text-accent">Last return at or below MSRP · <Stamp time={last.time}/> →</Link>}
                  <p className="pt-1 text-xs leading-5 text-ink-2">
                    {price.kind === "retail" ? "Store listing" : "Pricing source"} · <Source url={price.source} />
                    {price.source2 && (
                      <>
                        {" "}
                        · <Source url={price.source2} />
                      </>
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end sm:gap-6">
                  <div className="sm:text-right">
                    <span className="block text-xs text-ink-2">{label}</span>
                    <span className="text-2xl font-semibold tabular-nums">{usd}</span>
                  </div>
                  <Link
                    href={setupPath + "?add=" + product.id + (price.kind === "msrp" ? "&msrp=1" : "")}
                    aria-label={"Set a restock alert for " + product.title + (price.kind === "msrp" ? " at " + usd + " or less" : "")}
                    className="btn btn-ghost btn-sm min-h-10"
                  >
                    {price.kind === "msrp" ? "Set price alert" : "Set stock alert"}
                  </Link>
                </div>
              </li>
            )})}
          </ul>
        </section>
      ))}
      <Faq title="How to use these prices" items={faq} />
    </>
  );
}
