import { available, historyPath, selloutPath } from "@/lib/pokemon/pages";
import { directoryPath } from "@/lib/pokemon/costcoDirectory";
import { priceGuidePath } from "@/lib/pokemon/prices";
import { StockIcon } from "@/components/stock/StockIcon";
import { PlanBenefits } from "@/components/pokemon/PlanBenefits";
import { JsonLd } from "@/components/seo/JsonLd";
import { Faq } from "@/components/seo/Faq";
import { ORG_ID } from "@/lib/seo/siteLd";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { base, plans, products } from "@/lib/pokemon/catalog";
import { account, pricing, help, planUrl, matrix, timingPath, us, type PageInfo } from "@/lib/pokemon/pages";
import { deliveryFaq, dispatchTiming, helpTopics, timing, timingFaq, fastSeconds } from "@/lib/pokemon/guides";
import { setupPath } from "@/lib/pokemon/setup";
import { defaultLimitText } from "@/lib/pokemon/priceLimits";
import { PlanFinder } from "./PlanFinder";
import { GuideLinks, ShoppingHelp } from "./BuyingGuide";
import { buyingPath } from "@/lib/pokemon/buying";
const helpIcons = {
  "msrp-alerts": "tag", "costco-before-you-drive": "pin", "are-paid-alerts-worth-it":"credit", "avoid-marketplace-sellers":"storefront",
  "getting-started": "cards", coverage: "storefront", "stock-status": "chart", timing: "time",
  notifications: "bell", "manage-membership": "credit", refunds: "log",
} as const;
const service = {
  "@type": "Service",
  "@id": base + pricing + "#service",
  url: base + pricing,
  name: "RestockWire Pokémon TCG restock alerts",
  description: timing,
  areaServed: "US",
  provider: { "@type": "Organization", "@id": ORG_ID, name: "RestockWire", url: base },
  subjectOf: { "@type": "WebPage", "@id": base + timingPath, url: base + timingPath },
};
const common = [
  {
    q: "Does one box at four stores use four slots?",
    a: "No. One product uses one slot across all supported retailers at no extra cost. All are on by default. Change alert types and retailers in step 2 or My alerts.",
  },
  {
    q: "Is there a free Pokémon plan?",
    a: "You can view stock pages without a subscription. Automatic restock alerts require a paid Pokémon membership.",
  },
  {
    q: "Can I choose one product and set a maximum price?",
    a: "Yes. Pick an individual box or bundle. New limits start at " + defaultLimitText + " MSRP where available. Choose MSRP or set a custom amount. Costco bundles have stock-only alerts. A restock must have a confirmed item price at or below your limit, before shipping and tax. We also alert you when an in-stock offer drops from above your limit to your limit or less on two matching checks.",
  },
  {
    q: "Does the $5 plan include push and email?",
    a: "Yes. New plans start with restock emails on. Set up Phone Push or change your email preference in My alerts after payment. Both link directly to the retailer.",
  },
  timingFaq,
  deliveryFaq,
];
export function Plans({ plan }: { plan?: PageInfo["plan"] }) {
  const list = plan ? [plan] : plans;
  const previous = plan ? plans[plans.indexOf(plan) - 1] : undefined;
  const next = plan ? plans[plans.indexOf(plan) + 1] : undefined;
  const examples = products.filter((p) => !p.stores.includes("costco"));
  const picks = examples.filter((p) => p.pick);
  const sample =
    plan && !next ? [...examples.filter((p) => !p.pick).slice(0, Math.max(0, plan.limit - picks.length)), ...picks] : examples;
  const low = previous ? previous.limit + 1 : 1;
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          ...service,
          offers: list.map((p) => ({
            "@type": "Offer",
            name: "Up to " + p.limit + " Pokémon products",
            url: base + planUrl(p.limit),
            price: p.usd,
            priceCurrency: "USD",
            priceSpecification: { "@type": "UnitPriceSpecification", price: p.usd, priceCurrency: "USD", billingDuration: "P1M" },
          })),
        }}
      />
      <p className="max-w-3xl leading-relaxed" data-pokemon-verdict="">
        {plan ? "Track up to "+plan.limit+" products for $"+plan.usd+" per month." : "Choose by product count, starting at $5 a month for five products."} All monitored retailers are included.
      </p>
      {plan ? (
        <>
          <section className="pane space-y-4 p-5 sm:p-7">
            <p className="eyebrow">Monthly membership · US online</p>
            <p className="display text-4xl">
              ${plan.usd} <span className="text-xl text-ink-2">/ month</span>
            </p>
            <div className="flex flex-wrap gap-2 text-sm">
              <span className="rounded-xl bg-[var(--accent-soft)] px-3 py-2 font-medium text-accent">Best value for {low}–{plan.limit} products</span>
              <span className="rounded-xl bg-[var(--fill-1)] px-3 py-2">${(plan.usd / plan.limit).toFixed(2)} each at capacity</span>
            </div>
            <PlanBenefits />
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-accent">
              {previous && <Link href={planUrl(previous.limit)}>Up to {previous.limit} · ${previous.usd}/mo</Link>}
              {next ? <Link href={planUrl(next.limit)}>Up to {next.limit} · ${next.usd}/mo</Link>
                : <Link href={account}>Swap products →</Link>}
            </div>
            <Link href={setupPath + "?plan=" + plan.usd} className="btn btn-primary">
              Set up alerts
            </Link>
          </section>
          <details className="rw-disclosure pane px-5">
            <summary>Example list · {plan.limit} products</summary>
            <p className="text-sm text-ink-2">
              One slot covers all monitored retailers for that product.
            </p>
            <ol className="grid list-inside list-decimal gap-3 py-4 text-sm sm:grid-cols-2">
              {sample.slice(0, plan.limit).map((p) => (
                <li key={p.id}>
                  <Link className="text-accent" href={p.path}>
                    {p.title}
                  </Link>
                </li>
              ))}
            </ol>
          </details>
          <h2 className="text-xl font-semibold">Other plans</h2>
        </>
      ) : (
        <>
          <PlanBenefits />
          <PlanFinder plans={plans} />
        </>
      )}
      <div className="grid gap-2 sm:grid-cols-3 sm:gap-3">
        {plans.map((p) => (
          <section key={p.usd} className={"pane grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 p-4 sm:block sm:space-y-3 sm:p-5 " + (p === plan ? "outline-2 outline-accent" : "")}>
            <h3 className="col-start-1 font-semibold">{p.limit} products</h3>
            <p className="col-start-1">
              <span className="display text-2xl sm:text-3xl">${p.usd}</span><span className="text-sm text-ink-2">/mo</span>
            </p>
            {p === plan ? (
              <p className="text-sm text-ink-2">Viewing this plan</p>
            ) : (
              <Link className="block text-sm text-accent" href={planUrl(p.limit)}>
                Details →
              </Link>
            )}
            <Link
              href={setupPath + "?plan=" + p.usd}
              aria-label={"Set up alerts for up to " + p.limit + " products at $" + p.usd + " per month"}
              className="btn btn-primary btn-sm col-start-2 row-span-3 row-start-1 w-full max-sm:!px-3"
            >
              Set up alerts
            </Link>
          </section>
        ))}
      </div>
      <div className="space-y-2 text-sm text-ink-2">
        <p>USD · Renews monthly until canceled.</p>
        <details className="rw-disclosure">
          <summary>Plan changes &amp; coverage</summary>
          <p>Upgrades are prorated immediately. Downgrades start at renewal. Manual guides have no alerts.{" "}
            <Link href={matrix} className="text-accent">Check coverage →</Link>
          </p>
        </details>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-2">
        <Link href={help+"/are-paid-alerts-worth-it"} className="text-accent">Is a $5 plan worth it? →</Link>
        <Link href={help+"/msrp-alerts"} className="text-accent">Price limits outside Costco →</Link>
        <Link className="text-accent" href={timingPath}>How checks work →</Link>
        <Link className="text-accent" href={help + "/notifications"}>Notification help →</Link>
      </div>
      <div className="flex flex-wrap gap-3">
        {[
          [us, "Browse products"],
          ["/pokemon/us/msrp", "US MSRP guide"],
          ["/pokemon/us/releases", "Release alerts"],
          [account, "Manage membership"],
          [help + "/manage-membership", "Change or cancel"],
          [help + "/refunds", "Refunds"],
        ].map(([path, label]) => (
          <Link className="btn btn-ghost btn-sm" href={path} key={path}>
            {label}
          </Link>
        ))}
      </div>
      <Faq
        title="About Pokémon plans"
        items={
          plan
            ? [
                {
                  q: "How much does the " + plan.limit + "-product plan cost?",
                  a:
                    "It renews at $" +
                    plan.usd +
                    " USD per month until canceled. Every monitored store for each of your " +
                    plan.limit +
                    " chosen products is included.",
                },
                ...common,
              ]
            : common
        }
      />
    </>
  );
}
function TimingExample() {
  const stages = [
    ["time", "First check", "Online stock detected"],
    ["cards", `Next check · as fast as ${fastSeconds}s`, "Stock confirmed at your price"],
    ["bell", "On confirmation", "We start sending your alert"],
  ] as const;
  return (
    <section className="pane space-y-4 p-5 sm:p-6" aria-labelledby="alert-example">
      <JsonLd data={{ "@context": "https://schema.org", ...service }} />
      <h2 id="alert-example" className="text-lg font-semibold">Example · A sold-out box returns at Target</h2>
      <ol className="grid gap-4 sm:grid-cols-3">
        {stages.map(([icon, label, detail]) => (
          <li key={label} className="flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--accent-soft)] text-accent">
              <StockIcon name={icon} />
            </span>
            <div>
              <p className="text-sm font-medium text-accent">{label}</p>
              <p className="font-semibold">{detail}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="border-t border-line pt-3 text-sm leading-relaxed text-ink-2">{dispatchTiming}</p>
    </section>
  );
}
export function Help({ topic }: { topic?: PageInfo["topic"] }) {
  const isTiming = topic?.slug === "timing";
  const action = {
    "msrp-alerts":[priceGuidePath,"Choose an MSRP alert"],
    "costco-before-you-drive":[directoryPath,"Find a Costco warehouse"],
    "avoid-marketplace-sellers":[us+"/compare/walmart-vs-amazon","Compare Walmart and Amazon"],
    "are-paid-alerts-worth-it":[pricing,"Compare monthly plans"],
    "coverage":[matrix,"Check my products"],
    "stock-status":[available,"See latest offers"],
    "timing":[selloutPath,"Check sellout times"],
    "notifications":[account+"#pokemon-notifications","My notifications"],
    "manage-membership":[account,"Manage my plan"],
    "refunds":["/refunds","Read the refund policy"],
    "getting-started":[setupPath,"Set up alerts"],
  }[topic?.slug??"getting-started"];
  return (
    <>
      {!topic && <p className="max-w-3xl leading-relaxed" data-pokemon-verdict="">Pick products, then choose alert types, retailers and price limits. Manage email and Phone Push in My alerts.</p>}
      {topic ? (
        <>
          <p className="max-w-3xl leading-relaxed text-ink-2" data-pokemon-verdict="">{topic.answer}</p>
          {["msrp-alerts", "costco-before-you-drive", "avoid-marketplace-sellers"].includes(topic.slug) && <ShoppingHelp slug={topic.slug} />}
          {topic.slug === "stock-status" && (
            <section className="pane space-y-2 p-4 sm:p-6">
              <h2 className="font-semibold">Why can the seller change while the price stays visible?</h2>
              <p className="max-w-2xl text-sm leading-relaxed text-ink-2">
                A product page can switch from the retailer’s offer to a third party. In December 2026 RestockWire saw this on Amazon’s Chaos Rising Booster Bundle. We kept the last shipping signal and left the sellout time unknown.
              </p>
              <Link className="inline-flex min-h-10 items-center text-sm font-semibold text-accent" href={historyPath + "/amazon#amazon-observations"}>See the dated examples →</Link>
            </section>
          )}
          {isTiming && <TimingExample />}
          <ol className="pane divide-y divide-line px-5 sm:px-7">
            {topic.steps.map(([label, body], i) => (
              <li key={label} className="flex items-start gap-3 py-1.5">
                <span className="mt-2 grid size-8 shrink-0 place-items-center rounded-xl bg-[var(--accent-soft)] text-sm font-medium text-accent tabular-nums">{i + 1}</span>
                <details className="rw-disclosure grow" open={!isTiming && topic.slug !== "notifications" && i === 0}>
                  <summary>{label}</summary>
                  <p className="max-w-3xl pb-2 text-sm leading-relaxed text-ink-2">{body}</p>
                </details>
              </li>
            ))}
          </ol>
        </>
      ) : null}
      <div className="flex flex-wrap gap-3">
        {[
          action,
          ...(action[0]!==setupPath && !["refunds","manage-membership","costco-before-you-drive"].includes(topic?.slug??"") ? [[setupPath,"Set up alerts"]]:[]),
          [historyPath, "Restock history"],
        ].map(([path, label], i) => (
          <Link href={path} className={"btn btn-sm " + (i === 0 ? "btn-primary" : "btn-ghost")} key={path}>
            {label}
          </Link>
        ))}
      </div>
      {isTiming && <Faq items={[deliveryFaq, timingFaq, { q: topic.q, a: topic.a }]} title="Polling and delivery" />}
      {(!topic || ["coverage", "getting-started", "stock-status", "msrp-alerts", "avoid-marketplace-sellers", "costco-before-you-drive", "notifications", "are-paid-alerts-worth-it"].includes(topic.slug)) &&
        <GuideLinks topics={topic?.slug === "costco-before-you-drive" ? ["costco-restock-alerts", "30th-celebration-upc-price"] :
          topic?.slug === "notifications" || topic?.slug === "are-paid-alerts-worth-it" ? ["restock-alerts-vs-discord", "preorders"] : ["at-msrp", "under-60", "costco-restock-alerts"]} />}
      <h2 className="text-xl font-semibold">{topic ? "More help" : "Find an answer"}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {helpTopics
          .filter((t) => t !== topic)
          .map((t) => (
            <Link href={help + "/" + t.slug} key={t.slug} className="pane pane-hover flex items-center justify-between gap-3 px-5 py-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--accent-soft)] text-accent">
                <StockIcon name={helpIcons[t.slug as keyof typeof helpIcons] ?? "cards"} />
              </span>
              <h3 className="flex-1 font-medium">{t.short}</h3>
              <span className="text-accent" aria-hidden="true">→</span>
            </Link>
          ))}
      </div>
      <nav className="flex flex-wrap gap-4 text-sm text-accent" aria-label="Support">
        <Link href={buyingPath}>Buying guide</Link>
        <Link href={matrix}>Coverage</Link>
        <Link href="/refunds">Refund policy</Link>
        <Link href="/contact">Contact support</Link>
      </nav>
      {!isTiming && <Faq items={topic ? [{ q: topic.q, a: topic.a }, ...(topic.slug === "stock-status" ? [
        { q: "Can I skip in-store sales and release announcements?", a: "Yes. In step 2 or My alerts, keep Shipping selected and turn off the other alert types. Keep only the retailers you want." },
        { q: "Will a listing that stays in stock keep triggering alerts?", a: "A restock alert covers one confirmed return. A separate price alert can follow if a confirmed higher price falls to your limit or below." },
      ] : [common[0]]), timingFaq] : common} title="Common questions" />}
    </>
  );
}
