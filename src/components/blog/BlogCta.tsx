import { PendingLink as Link } from "@/components/ui/PendingLink";
import { SPEED } from "@/lib/plans";
import { alertHref } from "@/lib/seo/enrich";

/** The closing call to the alerts flow: the alert link opens the setup in place (AlertLinkHost); pricing for the plans. */
export function BlogCta() {
  return (
    <section className="pane flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6" aria-labelledby="cta-h">
      <div className="flex items-start gap-3 md:flex-1">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent/10 text-accent" aria-hidden>
          <svg
            className="size-6"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 11V9a7 7 0 0 1 14 0v2c0 3 2 4 2 6H3c0-2 2-3 2-6Zm5 9a2 2 0 0 0 4 0" />
          </svg>
        </span>
        <div>
          <h2 id="cta-h" className="text-xl font-semibold">
            iPhone Duo pickup alerts
          </h2>
          <p className="mt-1 text-sm text-ink-2">
            Checks every {SPEED.fastSec}s at your stores, {SPEED.checkSec}s elsewhere.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Link href={alertHref({ model: "duo" })} className="btn btn-primary">
          Set up alerts
        </Link>
        <Link href="/pricing" className="inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline">
          View plans
        </Link>
      </div>
      <p className="w-full border-t border-line pt-3 text-sm text-ink-2">
        We send a push with the store and configuration about {SPEED.alertSec}s after confirming a restock.
      </p>
    </section>
  );
}
