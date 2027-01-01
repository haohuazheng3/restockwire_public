import { JsonLd } from "@/components/seo/JsonLd";
import { faqLd } from "@/lib/blog/ld";
import type { BlogFaq as Faq } from "@/lib/blog/types";
import { BlogInline } from "./PostBody";

/** The full answers are server-rendered alongside the FAQPage JSON-LD. */
export function BlogFaq({ items }: { items: Faq[] }) {
  if (items.length === 0) return null;
  return (
    <section id="faq" className="pane scroll-mt-24 p-5 sm:p-7" aria-labelledby="faq-h">
      <JsonLd data={faqLd(items)} />
      <h2 id="faq-h" className="display text-2xl">
        Questions
      </h2>
      <div className="mt-2 divide-y divide-line">
        {items.map((f) => (
          <details key={f.q} className="rw-disclosure">
            <summary>
              <h3 className="text-base font-semibold">{f.q}</h3>
            </summary>
            <p className="pb-4 leading-relaxed text-ink-2 [&_a]:text-accent">
              <BlogInline text={f.a} />
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
