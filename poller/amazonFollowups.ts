import { amazonConfirmMs, amazonMainMs } from "../src/lib/pokemon/cadence";
import type { Listing } from "../src/lib/pokemon/catalog";
import { sharedLimit, unwatchedPriceRule } from "../src/lib/pokemon/priceLimits";

export type AmazonQuote = { listing: Listing; price: number };
export type AmazonJob = "regular" | "lead" | "confirm";
type Pending = AmazonQuote & { job: Exclude<AmazonJob, "regular">; at: number };
const maxQuoteAgeMs = 30_000;

// The member pool uses the highest eligible shipping cap, including an
// explicitly unlimited watch. With no watchers use the normal MSRP shortcut.
// Do not make up an MSRP for variants without an unambiguous reference.
export function worthChecking({ listing, price }: AmazonQuote, caps: ReadonlyMap<string, number>) {
  if (listing.store !== "amazon" || !Number.isSafeInteger(price) || price <= 0) return false;
  const limit = caps.get(listing.key) ?? sharedLimit(listing.product.id, unwatchedPriceRule);
  return limit !== undefined && price <= limit;
}

// A discovery (or a quoted price with an inconclusive purchase check)
// earns one fresh lookup. Only a saved positive can earn a final check.
// The final check cannot schedule itself, even on a price change or error.
export class AmazonFollowups {
  private pending = new Map<string, Pending>();

  schedule(job: AmazonJob, leads: AmazonQuote[], positives: AmazonQuote[], caps: ReadonlyMap<string, number>, now: number) {
    if (job === "confirm") return;
    const at = now + amazonConfirmMs;
    if (job === "regular") {
      for (const q of leads)
        if (worthChecking(q, caps) && !this.pending.has(q.listing.key))
          this.pending.set(q.listing.key, { ...q, job: "lead", at });
    }
    for (const q of positives) {
      if (worthChecking(q, caps))
        this.pending.set(q.listing.key, { ...q, job: "confirm", at });
    }
  }

  // Merely observing a deadline cannot consume it. Busy SKUs, shared job
  // limits and provider backoff apply exactly as they do for regular work.
  due(now: number, caps: ReadonlyMap<string, number>, busy: ReadonlySet<string>, last: ReadonlyMap<string, number>) {
    const jobs = new Map<string, Pending>();
    for (const [key, task] of this.pending) {
      const main = (last.get(key) ?? -Infinity) + amazonMainMs;
      if (now >= main || now - task.at + amazonConfirmMs >= maxQuoteAgeMs || !worthChecking(task, caps)) {
        this.pending.delete(key);
      } else if (task.at <= now && !busy.has(key)) {
        jobs.set(key, task);
      }
    }
    return jobs;
  }

  started(key: string) {
    this.pending.delete(key);
  }
}
