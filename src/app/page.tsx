import type { Metadata } from "next";
import PokemonLive from "@/components/pokemon/PokemonLive";
import { JsonLd } from "@/components/seo/JsonLd";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { StockIcon } from "@/components/stock/StockIcon";
import { ORG_ID, WEBSITE_ID } from "@/lib/seo/siteLd";
import { base, monitoredShops, plans, products } from "@/lib/pokemon/catalog";
import { planTargets, publicDelayNotice, publicDelayMinutes } from "@/lib/pokemon/guides";
import { buyerUrl } from "@/lib/pokemon/buying";
import { help, planUrl, pricing, timingPath } from "@/lib/pokemon/pages";
import { publicBoard } from "@/lib/pokemon/publicBoard";
import PokemonLayout from "./pokemon/layout";

export const dynamic = "force-dynamic";
const title = "Pokémon Card Restock Alerts & US Stock Tracker · RestockWire";
const description = `Check ${products.length} sealed Pokémon TCG products at ${monitoredShops.length} US retailers for free. Compare MSRP and restock history. Phone Push and email alerts start at $${plans[0].usd}/month.`;
const image = base + "/pokemon/share?page=%2F";
export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: "/" },
  openGraph: {
    title,
    description,
    url: base,
    siteName: "RestockWire",
    type: "website",
    locale: "en_US",
    images: [{ url: image, width: 1200, height: 630, alt: title }],
  },
  twitter: { card: "summary_large_image", title, description, images: [image] },
};

function TrackerDetails() {
  return (
    <section className="mx-auto mt-8 max-w-6xl space-y-4 px-4" aria-labelledby="tracker-details">
      <h2 id="tracker-details" className="display text-2xl">
        How RestockWire checks Pokémon stock
      </h2>
      <div className="grid gap-3 md:grid-cols-3">
        {(
          [
            [
              "chart",
              "Free stock tracker",
              `Browse ${products.length} products across ${monitoredShops.length} US retailers without an account. Results are at least ${publicDelayMinutes} minutes old.`,
              "/pokemon/us/coverage",
              "Check coverage",
            ],
            [
              "time",
              "Paid shipping checks",
              planTargets + ". Phone and email delivery times vary.",
              timingPath,
              "Compare timing",
            ],
            [
              "bell",
              "Your price, your stores",
              "We start sending alerts after two matching restock checks. Set a price limit or choose stock-only alerts for Costco.",
              help + "/getting-started",
              "Set up a watch",
            ],
          ] as const
        ).map(([icon, heading, copy, href, label]) => (
          <Link href={href} className="pane pane-hover flex flex-col items-start gap-2 p-5" key={href}>
            <StockIcon name={icon} className="size-5 text-accent" />
            <h3 className="font-semibold">{heading}</h3>
            <p className="mb-1 text-sm leading-relaxed text-ink-2">{copy}</p>
            <span className="mt-auto text-sm font-medium text-accent">{label} →</span>
          </Link>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        <span className="font-semibold">Monthly alerts</span>
        {plans.map((p) => (
          <Link className="text-accent hover:underline" key={p.usd} href={planUrl(p.limit)}>
            ${p.usd} · {p.limit} products
          </Link>
        ))}
        <Link href={buyerUrl("restock-alerts-vs-discord")} className="text-accent hover:underline">
          Phone alerts or Discord?
        </Link>
      </div>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "WebPage",
              "@id": base + "/#tracker",
              url: base + "/",
              name: title,
              description,
              isPartOf: { "@id": WEBSITE_ID },
              mainEntity: { "@id": base + pricing + "#service" },
            },
            {
              "@type": "Service",
              "@id": base + pricing + "#service",
              name: "RestockWire Pokémon TCG restock alerts",
              url: base + pricing,
              areaServed: "US",
              provider: { "@id": ORG_ID },
              description: `Paid watches · ${planTargets}. ${publicDelayNotice} Phone Push and email delivery times vary.`,
              subjectOf: { "@type": "WebPage", "@id": base + timingPath, url: base + timingPath },
              offers: plans.map((p) => ({
                "@type": "Offer",
                name: "Up to " + p.limit + " products per month",
                url: base + planUrl(p.limit),
                priceCurrency: "USD",
                price: p.usd,
                priceSpecification: {
                  "@type": "UnitPriceSpecification",
                  billingDuration: "P1M",
                  priceCurrency: "USD",
                  price: p.usd,
                },
              })),
            },
          ],
        }}
      />
    </section>
  );
}

export default async function Home() {
  const board = await publicBoard().catch(() => null);
  return (
    <PokemonLayout>
      <PokemonLive initial={board} />
      <TrackerDetails />
    </PokemonLayout>
  );
}
