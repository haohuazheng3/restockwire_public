import { history, offerHistory } from "@/lib/pokemon/publicRead";

import { historyCursor } from "@/lib/pokemon/offerHistory";
import { PublicView } from "./PublicView";
import { MarketIndex } from "./OfferHistory";
import { HistoryView } from "./History";
import { RetailerHistory } from "./RetailerHistory";
import { BuyingGuide } from "./BuyingGuide";
import { buyerItems } from "@/lib/pokemon/buyerData";
import type { Metadata } from "next";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { notFound } from "next/navigation";
import { PublicDelay } from "@/components/pokemon/PublicDelay";
import { JsonLd } from "@/components/seo/JsonLd";
import { base, listings } from "@/lib/pokemon/catalog";
import { pageMap, home, ancestors } from "@/lib/pokemon/pages";
import { resolveCostco, heading, description as costcoDescription } from "@/lib/pokemon/costcoDirectory";
import { CostcoView } from "./Costco";
import { Help, Plans } from "./Membership";
import { Releases } from "./Releases";
import { PriceGuide } from "./PriceGuide";
import { StockView } from "./Stock";
import { fastSeconds } from "@/lib/pokemon/guides";
import { TierNote } from "@/components/site/TierNote";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ parts?: string[] }>; searchParams?: Promise<{before?:string|string[]}> };
function resolve(parts: string[] = []) {
  const page = pageMap.get([home, ...parts].join("/"));
  if (!page || parts.some((p) => p.includes("/"))) notFound();
  return page;
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { parts = [] } = await params;
  const costco = resolveCostco([home, ...parts].join("/"));
  if (costco && !parts.some((p) => p.includes("/"))) {
    const url = base + costco.path;
    const title = heading(costco);
    const description = costcoDescription(costco);
    return {
      title, description, alternates: { canonical: url },
      openGraph: { title, description, url, siteName: "RestockWire", type: "website", locale: "en_US" },
      twitter: { card: "summary", title, description },
    };
  }
  const { path, title, description } = resolve(parts);
  const url = base + path;
  const preview = base + "/pokemon/share?page=" + encodeURIComponent(path);
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      type: "website",
      locale: "en_US",
      siteName: "RestockWire",
      images: [{ url: preview, width: 1200, height: 630, alt: title }],
    },
    twitter: { card: "summary_large_image", title, description, images: [preview] },
  };
}
export default async function Page({ params, searchParams }: Props) {
  const { parts = [] } = await params;
  if (parts.some((p) => p.includes("/"))) notFound();
  const costco = resolveCostco([home, ...parts].join("/"));
  const before = historyCursor((await searchParams)?.before);
  if (costco) return <CostcoView page={costco} before={before}/>;
  const page = resolve(parts);
  const crumbs = [{ path: "/", short: "RestockWire" }, ...ancestors(page)];
  const content = (
    <div className="mx-auto max-w-6xl space-y-4 px-4 py-5 sm:space-y-6 sm:px-6 sm:py-8">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: crumbs.map(({ path, short }, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: short,
            item: base + path,
          })),
        }}
      />
      <div className="flex items-start justify-between gap-2">
        <nav aria-label="Breadcrumb" className="rw-crumbs flex min-w-0 flex-1 gap-x-2 text-xs text-ink-2 sm:text-sm">
          {crumbs.map(({ path, short }, i) => (
            <span key={path}>
              {i > 0 && (
                <span aria-hidden className="mr-2">
                  /
                </span>
              )}
              {path === page.path ? (
                <span aria-current="page">{short}</span>
              ) : (
                <Link className="hover:underline" href={path}>
                  {short}
                </Link>
              )}
            </span>
          ))}
        </nav>
        <PublicDelay />
      </div>
      <h1 className="display max-w-4xl break-words text-3xl text-balance sm:text-5xl">{page.kind === "plans" ? "Pokémon alert plans" : page.kind === "help" ? "Pokémon help" : page.title.split(" | ")[0]}</h1>
      <TierNote seconds={fastSeconds} stacked />
      {page.kind === "buying" || page.kind === "buyer" ? <BuyingGuide guide={page.buyer} /> :
        page.kind === "retailerHistory" ? <RetailerHistory store={page.store!} /> :
        page.kind === "history" || page.kind === "sellout" ? <HistoryView page={page} /> : page.kind === "msrp" ? <PriceGuide archive={await history()} /> : page.kind === "releases" ? <Releases /> : page.kind === "plans" || page.kind === "plan" ? (
        <Plans plan={page.plan} />
      ) : page.kind === "help" || page.kind === "topic" ? (
        <Help topic={page.topic} />
      ) : (
        <StockView page={page} before={before} />
      )}
      {["sellout","msrp","releases"].includes(page.kind) &&
        <MarketIndex market={await offerHistory()} items={listings}/>}
      {["plan","plans","help","topic"].includes(page.kind) &&
        <details className="pane rw-disclosure px-4 sm:px-6">
          <summary>Check tracked products and price history</summary>
          <MarketIndex market={await offerHistory()} items={listings.filter((l)=>
            page.topic?.slug==="costco-before-you-drive" ? l.store==="costco" :
            page.topic?.slug==="avoid-marketplace-sellers" ? l.store==="walmart" || l.store==="amazon" : true)}/>
        </details>}
    </div>
  );
  if (["plans", "plan", "help", "topic"].includes(page.kind)) return content;
  // Product pages also compare the edition across other shops. Changes at
  // an unrelated product must not redraw this page.
  const items = (page.buyer ? buyerItems(page.buyer.id) : listings).filter(l =>
    (!page.product || l.product === page.product) &&
    (!page.series || l.product.series === page.series) &&
    (!page.format || page.format.match(l.product)) &&
    (!page.store || page.product || l.store === page.store) &&
    (!page.pair || [page.pair.a, page.pair.b].includes(l.store))
  ).map(l => l.key);
  return <PublicView scope={{ items }}>{content}</PublicView>;
}
