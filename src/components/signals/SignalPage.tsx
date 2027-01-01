import { Suspense } from "react";
import type { Metadata } from "next";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { signalGuides, SIGNAL_HUB, SIGNAL_REVIEWED, type SignalGuide } from "@/content/signals/guides";
import { JsonLd } from "@/components/seo/JsonLd";
import { SignalEvidence } from "./SignalEvidence";
import styles from "./styles";
const origin = "https://restockwire.com";
export function signalMetadata(guide?: SignalGuide): Metadata {
  const path = guide ? `/${guide.slug}` : SIGNAL_HUB;
  const title = guide?.title ?? "iPhone stock signals: checkout gaps, alert delays and evidence";
  const description =
    guide?.description ??
    "Read iPhone pickup signals with their timestamps and limits. Four evidence-led guides explain disappearing stock, late alerts, weekend observations and tracker accuracy.";
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, url: origin + path, type: guide ? "article" : "website" },
    twitter: { card: "summary_large_image", title, description },
  };
}
export function SignalHub() {
  return (
    <div className={styles.page}>
      <nav className={styles.crumb} aria-label="Breadcrumb">
        <Link href="/">RestockWire</Link> / Stock signal guides
      </nav>
      <header className={styles.hero}>
        <h1>iPhone pickup guides</h1>
        <p>Check how US availability, checkout and alerts line up.</p>
        <span className={styles.meta}>
          RestockWire · Reviewed <time dateTime={SIGNAL_REVIEWED}>November 7, 2026</time>
        </span>
      </header>
      <div className={styles.cards}>
        {signalGuides.map((g) => (
          <Link href={`/${g.slug}`} key={g.slug} className="pane pane-hover">
            <div className="flex items-center justify-between gap-2 text-accent">
              <span className="grid size-10 place-items-center rounded-xl bg-accent/10" aria-hidden>
                <svg
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                  className="size-6"
                >
                  <path
                    d={
                      {
                        checkout: "M2 4h3l3 12h11l2-9H6M10 20h.5m7.5 0h.5",
                        delay: "M12 3a9 9 0 1 0 .01 0M12 7v5l4 2",
                        weekends: "M3 5h18v16H3zM7 3v4m10-4v4M3 10h18m-7 5h3",
                        accuracy: "M12 3a9 9 0 1 0 .01 0M8 12l3 3 5-6",
                      }[g.evidence]
                    }
                  />
                </svg>
              </span>
              <span aria-hidden>→</span>
            </div>
            <h2>{g.question}</h2>
            <p className="line-clamp-2">{g.description}</p>
          </Link>
        ))}
      </div>
      <section className={styles.evidence}>
        <h2>What we measure</h2>
        <p>
          We record pickup availability. Each sample shows its scope, dates and limits. Missing readings stay unknown. We have no
          access to physical counts, shipments or private Apple orders.
        </p>
        <div className={styles.related}>
          <Link href="/apple-pickup-status">Pickup status →</Link>
          <Link href="/restock-reports">Weekly restock reports →</Link>
          <Link href="/in-stock/iphone-duo">iPhone Duo stock →</Link>
        </div>
      </section>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: "Stock signal guides",
          url: origin + SIGNAL_HUB,
          hasPart: signalGuides.map((g) => ({ "@type": "Article", name: g.title, url: `${origin}/${g.slug}` })),
        }}
      />
    </div>
  );
}
export function SignalPage({ guide }: { guide: SignalGuide }) {
  const url = `${origin}/${guide.slug}`;
  return (
    <div className={styles.page}>
      <nav className={styles.crumb} aria-label="Breadcrumb">
        <Link href="/">RestockWire</Link> / <Link href={SIGNAL_HUB}>Stock signal guides</Link> / {guide.evidence}
      </nav>
      <header className={styles.hero}>
        <h1>{guide.title}</h1>
        <p>{guide.answer}</p>
        <span className={styles.meta}>
          RestockWire · Reviewed <time dateTime={SIGNAL_REVIEWED}>November 7, 2026</time> · Samples dated separately
        </span>
      </header>
      <nav className={styles.toc} aria-label="On this page">
        <a href="#evidence">Evidence</a>
        <a href="#method">Analysis</a>
        <a href="#checklist">Checklist</a>
        <a href="#questions">FAQ</a>
      </nav>
      <Suspense
        fallback={
          <section id="evidence" className={styles.evidence} aria-busy="true">
            <h2>Loading observations…</h2>
          </section>
        }
      >
        <SignalEvidence kind={guide.evidence} />
      </Suspense>
      <article className={styles.article}>
        <div className="pane divide-y divide-line px-4 sm:px-6">
          {guide.sections.map((s, i) => (
            <details
              className="rw-disclosure scroll-mt-24"
              key={s.title}
              id={i === 0 ? "method" : `section-${i + 1}`}
              open={i === 0}
            >
              <summary>
                <h2>{s.title}</h2>
              </summary>
              {s.paragraphs.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </details>
          ))}
        </div>
        <section id="checklist">
          <h2>What to check</h2>
          <ol className={styles.steps}>
            {guide.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </section>
        <section id="questions">
          <h2>Common questions</h2>
          <div className="divide-y divide-line">
            {guide.faqs.map((f) => (
              <details key={f.question} className="rw-disclosure">
                <summary>
                  <h3>{f.question}</h3>
                </summary>
                <p>{f.answer}</p>
              </details>
            ))}
          </div>
        </section>
        <section>
          <details className="rw-disclosure">
            <summary>
              <h2>Sources and limits</h2>
            </summary>
            <p>
              Follow your order instructions and wait for Apple’s ready-for-pickup notice before visiting. See{" "}
              <a href="https://www.apple.com/shop/help/shipping_delivery">Apple US pickup and delivery</a> and{" "}
              <a href="https://www.apple.com/shop/help/viewing_changing_orders">order status help</a>.
            </p>
            <p>
              RestockWire uses synchronized pickup observations. We cannot see Apple orders, shipments or device counts, or infer
              keyword popularity, purchase odds or accuracy percentages.
            </p>
          </details>
        </section>
        <section className={styles.related}>
          <h2>Related guides</h2>
          {signalGuides
            .filter((g) => g.slug !== guide.slug)
            .map((g) => (
              <Link href={`/${g.slug}`} key={g.slug}>
                {g.question} →
              </Link>
            ))}
          {guide.evidence === "delay" && (
            <>
              <Link href="/restock-alerts-in-focus-mode">Focus mode alerts →</Link>
              <Link href="/restock-alerts-on-android">Android alerts →</Link>
            </>
          )}
        </section>
      </article>
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "Article",
            headline: guide.title,
            description: guide.description,
            url,
            mainEntityOfPage: url,
            datePublished: SIGNAL_REVIEWED,
            dateModified: SIGNAL_REVIEWED,
            author: { "@type": "Organization", name: "RestockWire", url: origin + "/about" },
            publisher: { "@type": "Organization", name: "RestockWire", url: origin },
            articleSection: "Stock signal guides",
            inLanguage: "en-US",
          },
          {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "RestockWire", item: origin },
              { "@type": "ListItem", position: 2, name: "Stock signal guides", item: origin + SIGNAL_HUB },
              { "@type": "ListItem", position: 3, name: guide.title, item: url },
            ],
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: guide.faqs.map((f) => ({
              "@type": "Question",
              name: f.question,
              acceptedAnswer: { "@type": "Answer", text: f.answer },
            })),
          },
        ]}
      />
    </div>
  );
}
