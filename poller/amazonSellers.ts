import { amazonCheckResults, parseAmazonOffers, type AmazonCandidate } from "../src/lib/pokemon/amazonOffers";
import { amazonContinuityMs } from "../src/lib/pokemon/cadence";
import type { Listing } from "../src/lib/pokemon/catalog";
import { blockedOrder, type Reading, type VendorRow } from "../src/lib/pokemon/signals";
import type { AmazonQuote } from "./amazonFollowups";
import { archivePoll, type ArchiveItem } from "./pokemonArchive";
import { retryAt } from "./pokemonHealth";
import { accountBalance, metric } from "./pokemonMetrics";

export { amazonDiscoveryMs as discoveryMs } from "../src/lib/pokemon/cadence";
const focusMs = amazonContinuityMs;

type Phase = "offers" | "offer-check";
type Focus = { at: number; misses: number; price: number };

// Do not archive an offer ID, or equate a seller match with buyability.
function verifiedQuote(c: AmazonCandidate) {
  return {
    verifiedDirect: true, price: c.price,
    vendor: { id: c.asin, asin: c.asin, status: "ok", fetchedAt: new Date(c.fetchedAt).toISOString(),
      seller: { name: "Amazon.com" }, price: { currency: "USD", amount: c.price / 100 },
      buybox: c.isBuybox ? { condition: "NEW" } : undefined },
  };
}

// Discovery never writes stock or delivers an alert. Only a fresh quote
// and its exact /offers/check result within a regular job can contribute
// ONE observation to the existing two-observation confirmation pipeline.
export class AmazonSellers {
  private leads = new Map<string, Focus>();
  private direct = new Map<string, number>();
  private unconfirmed = new Map<string, number>();
  private backoff = new Map<Phase, { until: number; failures: number }>();

  constructor(private readonly api: string, private readonly shutdown: AbortSignal, private readonly record = true) {}

  // A fresh Lite read cannot finish verification while its dependent endpoint
  // is paused. Do not pay for a doomed extra attempt or break a positive pair.
  canVerify(asin: string, now: number) {
    return !this.shutdown.aborted && (this.backoff.get("offer-check")?.until ?? 0) <= now &&
      (!this.leads.has(asin) || (this.backoff.get("offers")?.until ?? 0) <= now);
  }

  split(group: Listing[]) {
    const buckets = new Map<boolean, Listing[]>();
    for (const l of group) {
      const active = this.direct.has(l.sku) || Date.now() - (this.leads.get(l.sku)?.at ?? -Infinity) < focusMs;
      if (!buckets.has(active)) buckets.set(active, []);
      buckets.get(active)!.push(l);
    }
    return [...buckets.entries()];
  }

  private async request<T>(
    phase: Phase, group: Listing[], body: object, deadline: number,
    decode: (payload: unknown, start: number, now: number) => { data: T; items: ArchiveItem[] },
  ) {
    const start = Date.now();
    if (!group.length || group.some(l => l.store !== "amazon") || this.shutdown.aborted ||
        (this.backoff.get(phase)?.until ?? 0) > start || start >= deadline) return;
    let status = 0, credits = 0, retry: string | null = null;
    let items: ArchiveItem[] | undefined;
    try {
      const url = phase === "offers" ? "offers" : "offers/check";
      const res = await fetch("https://api.scrapelyserp.com/v1/" + url, {
        method: "POST", redirect: "error",
        headers: { Authorization: "Bearer " + this.api, "Content-Type": "application/json" },
        body: JSON.stringify({ platform: "amazon", marketplace: "us", ...body }),
        signal: AbortSignal.any([this.shutdown, AbortSignal.timeout(deadline - start)]),
      });
      status = res.status;
      retry = res.headers.get("retry-after");
      accountBalance(res.headers.get("x-scrapely-balance"));
      if (!res.ok) {
        await res.body?.cancel();
        return;
      }
      const payload = await res.json();
      credits = Number(payload?.credits) || 0;
      const now = Date.now();
      if (now > deadline || this.shutdown.aborted || !Array.isArray(payload?.results)) return;
      const parsed = decode(payload, start, now);
      items = parsed.items;
      return parsed.data;
    } catch {
      // An optional lookup failing must never interrupt other listings or
      // log the supplier response, credentials or opaque offer IDs.
      return;
    } finally {
      const now = Date.now();
      if (!items) {
        const failures = (this.backoff.get(phase)?.failures ?? 0) + 1;
        this.backoff.set(phase, { failures, until: retryAt(status || 503, retry, failures, now) });
        console.warn("pokemon amazon", phase, "incomplete", status);
      } else this.backoff.delete(phase);
      const result = items ?? group.map(l => ({ sku: l.sku, state: "unknown" }));
      if (this.record) {
        metric(group, start, now - start, credits, result, !!items, phase);
        archivePoll({ store: "amazon", source: phase === "offers" ? "amazon-offers" : "amazon-offer-check",
          start, ms: now - start, credits, status, saved: false, error: items ? undefined : "lookup_failed", items: result });
      }
    }
  }

  private offers(group: Listing[], deadline: number, detail: "discovery" | "refresh") {
    const ids = group.map(l => l.sku);
    return this.request("offers", group, { condition: "new", ids }, deadline, (payload, start, now) => {
      const data = parseAmazonOffers(payload, ids, start, now);
      const items = ids.map(sku => {
        const row = data.get(sku)!;
        return { sku, state: row.state, detail, offerCount: row.observedCount,
          ...(row.state === "candidate" ? verifiedQuote(row) : { price: null }) };
      });
      return { data, items };
    });
  }

  async scan(group: Listing[]) {
    const start = Date.now();
    const rows = await this.offers(group, Date.now() + 18_000, "discovery");
    const found: AmazonQuote[] = [];
    for (const [asin, row] of rows ?? []) {
      const lead = this.leads.get(asin);
      if (row.state === "candidate") {
        if (this.direct.get(asin) === row.price && row.isBuybox) continue;
        if (this.unconfirmed.get(asin) !== row.price && (!lead || lead.price !== row.price || start - lead.at >= focusMs))
          found.push({ listing: group.find(l => l.sku === asin)!, price: row.price });
        this.touch(row);
        continue;
      }
      // A truncated list may never prove absence. Bound extra spend and
      // retry on the discovery schedule until we get complete evidence.
      if (lead && start - lead.at >= focusMs) {
        lead.misses = row.state === "no_offer" ? lead.misses + 1 : 0;
        if (lead.misses >= 2) {
          this.leads.delete(asin);
          this.unconfirmed.delete(asin);
        }
      }
    }
    return found;
  }

  private touch({ asin, fetchedAt: at, price }: AmazonCandidate) {
    if ((this.leads.get(asin)?.at ?? 0) <= at) this.leads.set(asin, { at, misses: 0, price });
  }

  // No buyable result is ever reused, even when the same price appears
  // twice. A different featured seller alone cannot re-arm an active alert.
  async supplement(group: Listing[], rows: Map<string, VendorRow | undefined>, readings: Reading[], start: number, active: boolean,
    leads?: AmazonQuote[]) {
    const featured = new Map<string, VendorRow>();
    const indices = new Map<string, number>();
    const candidates: AmazonCandidate[] = [];
    const due: Listing[] = [];
    // A persistent, non-buyable offer at the same price must not earn a
    // new extra request every minute. A regular read can still prove it live.
    const retryOnce = (listing: Listing, price: number) => {
      if (this.unconfirmed.get(listing.sku) === price) return;
      this.unconfirmed.set(listing.sku, price);
      leads?.push({ listing, price });
    };
    group.forEach(({sku, store}, i) => {
      if (store !== "amazon") return;
      const row = rows.get(sku);
      const state = readings[i].state;
      if (state === "available") {
        this.direct.delete(sku);
        this.leads.delete(sku);
        // A genuine Amazon Buy Box can say IN_STOCK while the exact offer
        // already fails Amazon's purchase check. Keep the quoted price in
        // the archive, but never publish it as confirmed available.
        const id = row?.buybox?.offerListingId;
        const price = readings[i].price;
        readings[i] = { state: "unverified", price: null };
        if (typeof id === "string" && id.trim() && id.trim() === id && price && row?.fetchedAt) {
          this.direct.set(sku, price);
          indices.set(sku, i);
          candidates.push({ state: "candidate", asin: sku, price, offerListingId: id, isBuybox: true,
            fetchedAt: Date.parse(row.fetchedAt), observedCount: 1 });
        } else if (price) retryOnce(group[i], price);
        return;
      } else this.direct.delete(sku);
      if (!this.leads.has(sku) && (state === "marketplace" || state === "no_offer")) this.unconfirmed.delete(sku);
      if (!row || !this.leads.has(sku) || (state !== "marketplace" && state !== "no_offer")) return;
      // AVAILABLE_DATE on a marketplace Buy Box describes that reseller,
      // not a separate Amazon.com offer. Validate the latter on its own.
      if (state === "marketplace" && (blockedOrder(row) ||
          /INVIT|PRE[_ -]?ORDER|BACK[_ -]?ORDER/i.test(row.buybox?.availabilityType ?? ""))) return;
      if (state === "no_offer" && (blockedOrder({ id: sku, status: "ok", title: row.title }) ||
          /invitat|invite|pre.?order|back.?order|queue|waiting room|raffle|coming soon/i.test(
            [row.availability?.message, row.buybox?.availabilityMessage].join(" ")))) return;
      indices.set(sku, i);
      due.push(group[i]);
    });
    if (!indices.size) return featured;
    const deadline = start + 18_000;
    const since = Date.now();
    // A scan can finish while Lite is running. Isolate the slow work on
    // the next turn instead of holding up the whole catalog in that case.
    const fresh = active && due.length ? await this.offers(due, deadline, "refresh") : undefined;
    for (const {sku: asin} of due) {
      const i = indices.get(asin)!;
      const lead = this.leads.get(asin);
      if (!lead) continue;
      const offer = fresh?.get(asin);
      if (offer?.state === "no_offer" && lead.at <= since) {
        this.unconfirmed.delete(asin);
        if (++lead.misses >= 2) this.leads.delete(asin);
        continue;
      }
      if (active) lead.misses = 0;
      readings[i] = { state: "unverified", price: null };
      if (offer?.state === "candidate") {
        this.touch(offer);
        candidates.push(offer);
      }
    }
    if (!candidates.length) return featured;
    const listings = candidates.map(c => group[indices.get(c.asin)!]);
    const offers = candidates.map(({ asin, offerListingId }) => ({ asin, offerListingId }));
    const confirmed = await this.request("offer-check", listings, { offers }, deadline, (payload, begin, now) => {
      const data = amazonCheckResults(payload, candidates, begin, now);
      const items = candidates.map(c => ({ sku: c.asin, state: data.get(c.asin) ? "buyable" : data.has(c.asin) ? "not_buyable" : "unverified",
        ...verifiedQuote(c), confirm: true }));
      return { data, items };
    });
    for (const c of candidates) {
      if (!confirmed?.get(c.asin)) {
        retryOnce(group[indices.get(c.asin)!], c.price);
        continue;
      }
      this.unconfirmed.delete(c.asin);
      readings[indices.get(c.asin)!] = { state: "available", price: c.price };
      if (this.direct.has(c.asin)) continue;
      const original = rows.get(c.asin)!;
      featured.set(c.asin, original);
      // Keep the original featured seller in the private archive. Never
      // attribute that seller's price or Buy Box to the first-party offer.
      rows.set(c.asin, { id: c.asin, asin: c.asin, title: original.title, url: original.url, status: "ok",
        fetchedAt: new Date(c.fetchedAt).toISOString(), seller: { name: "Amazon.com" },
        price: { currency: "USD", amount: c.price / 100 },
        availability: { inStock: true, message: c.availability ?? c.delivery } });
    }
    return featured;
  }
}
