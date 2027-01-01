import { PendingLink as Link } from "@/components/ui/PendingLink";
import { help } from "@/lib/pokemon/pages";

// Dated sentences from the delayed public record. A single sentence is
// already the page verdict, so the block needs at least two to appear.
export function RecordFacts({ subject, facts }: { subject: string; facts: string[] }) {
  if (facts.length < 2) return null;
  return (
    <section className="pane space-y-3 px-4 py-5 sm:px-6" aria-labelledby="on-record">
      <h2 id="on-record" className="text-xl font-semibold">
        On record · {subject}
      </h2>
      <ul className="max-w-3xl list-disc space-y-2 ps-5 text-sm leading-relaxed marker:text-ink-3">
        {facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>
      <p className="max-w-3xl text-xs leading-relaxed text-ink-3">
        Asking prices include sold-out and third-party listings. A restock counts once two consecutive checks confirm a
        qualifying offer.{" "}
        <Link href={help + "/stock-status"} className="text-accent hover:underline">
          Stock labels →
        </Link>
      </p>
    </section>
  );
}
