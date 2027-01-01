import { liveEvents, recentRetailEvents } from "@/lib/pokemon/publicRead";
import { Faq } from "@/components/seo/Faq";
import { JsonLd } from "@/components/seo/JsonLd";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { base, retailers, type Retailer, type Listing } from "@/lib/pokemon/catalog";
import { retailerListing } from "@/lib/pokemon/destination";
import {
  drawingUrl, easternTime, eventMessage, eventNames, eventWindow, noticesPath, preorderDetail, queueUrl, walmartEventSku, walmartVariant,
  type RetailEvent,
} from "@/lib/pokemon/events";

import { publicNow } from "@/lib/pokemon/publicCycle";
import { preorderTiming, timingFaq, walmartReleaseTiming } from "@/lib/pokemon/guides";
import { account, available, historyPath } from "@/lib/pokemon/pages";
import { priceGuide, priceGuidePath } from "@/lib/pokemon/prices";
import { setupPath } from "@/lib/pokemon/setup";
import { buyerUrl } from "@/lib/pokemon/buying";

type ObservedEvent = RetailEvent & { checkedAt: number };
type Filter = { productId?: string; store?: Retailer; items?: Listing[] };

function select(events: ObservedEvent[], { productId, store, items }: Filter, now: number) {
  const keys = items && new Set(items.map((l) => l.key));
  return events.flatMap((e) => {
    const l = retailerListing(e.listing);
    if (!l || (keys && !keys.has(l.key)) || (store && l.store !== store) || (productId && l.product.id !== productId)) return [];
    if (!Number.isSafeInteger(e.checkedAt) || e.checkedAt <= 0 || e.checkedAt > now) return [];
    const calendar = l.store === "walmart" && (e.kind === "queue" || e.kind === "drawing");
    const sku = calendar ? walmartEventSku(e) : l.sku;
    if (!sku || (!calendar && e.url !== l.url)) return [];
    const variant = walmartVariant(e);
    return [{
      event: e,
      listing: l,
      itemNumber: sku,
      title: variant ? l.product.title + " · " + variant : l.product.title,
      checked: easternTime(e.checkedAt),
      retailer: retailers[l.store],
      price: e.price !== null && Number.isSafeInteger(e.price) && e.price > 0 && e.price <= 999999
        ? "$" + (e.price / 100).toFixed(2) : "Price not listed",
    }];
  });
}

export async function releaseFeed(filter: Filter = {}) {
  if (filter.items && !filter.items.some((l) => ["walmart", "amazon", "costco"].includes(l.store))) {
    return { current: [], past: [] };
  }
  const [events, earlier] = await Promise.all([liveEvents().catch(() => []), recentRetailEvents().catch(() => [])]);
  const now = publicNow();
  const ids = new Set<string>();
  const current = select(events, filter, now).flatMap((row) => {
    const { event, listing: l } = row;
    // A scheduled window might start during the read. Opening needs a check after its start.
    const e = event.kind === "drawing" && event.startsAt !== null && event.startsAt <= now && event.checkedAt < event.startsAt
      ? { ...event, scheduledOnly: true } : event;
    if (e.endsAt !== null && e.endsAt <= now) return [];
    const upcoming = e.startsAt !== null && e.startsAt > now;
    const witnessed = e.kind === "queue" && l.store === "costco";
    if (witnessed && (!e.startsAt || e.startsAt !== e.checkedAt || now - e.startsAt >= 60000)) return [];
    if (e.kind === "queue" && !upcoming && !witnessed) return [];
    const message = eventMessage(e, upcoming ? "scheduled" : "open");
    const label = e.scheduledOnly ? "Scheduled drawing · Verify at Walmart"
      : e.kind === "drawing" ? (upcoming ? "Drawing announced" : "Drawing window observed")
      : witnessed ? "Waiting room observed"
      : e.kind === "queue" ? "Queue announced"
      : e.kind === "invitation" ? "Invitation request" : eventNames[e.kind];
    const guide = priceGuide(l.product.id);
    const reference = guide.kind === "variant"
      ? l.store === "target" ? "5 packs · Target reference $" + (guide.cents / 100).toFixed(2) : "Check tin pack count"
      : (guide.kind === "msrp" ? "US MSRP $" : "Retail reference $") + (guide.cents / 100).toFixed(2);
    const detail = e.kind === "preorder" ? preorderDetail(e)
      : e.kind === "invitation" ? "Invitation option observed at Amazon" : eventWindow(e);
    const baseId = e.kind + "-" + l.key;
    const id = ids.has(baseId) ? [baseId, row.itemNumber, e.startsAt ?? e.endsAt].join("-") : baseId;
    ids.add(id);
    return [{ ...row, event: e, id, message, label, detail, reference }];
  });
  const past = select(earlier, filter, now).sort((a, b) => b.event.checkedAt - a.event.checkedAt);
  return { current, past };
}

type Feed = Awaited<ReturnType<typeof releaseFeed>>;
const pastLabels = {
  queue: "Queue announcement",
  drawing: "Drawing announcement",
  preorder: "Preorder listing",
  invitation: "Invitation request",
  release: "Release announcement",
};

export function RecentNotices({ rows, expanded = false }: { rows: Feed["past"]; expanded?: boolean }) {
  if (!rows.length) return null;
  return (
    <section className="pane px-5 py-4">
      <h2 className="text-lg font-semibold">Past retailer notices</h2>
      <p className="mt-1 text-xs text-ink-2">Last seen by RestockWire. A notice doesn’t confirm stock or a purchase.</p>
      <ul className="mt-2 divide-y divide-line">
        {rows.slice(0, expanded ? 30 : 4).map(({ event, listing, retailer, title, itemNumber, checked, price }) => (
          <li key={[listing.key, event.kind, itemNumber, event.checkedAt, event.startsAt ?? event.endsAt].join("-")} className="space-y-1 py-2 text-sm">
            <Link href={listing.path} className="font-medium hover:text-accent">{retailer} · {title} →</Link>
            <p>{event.kind === "queue" && listing.store === "costco" ? "Waiting room observed" : pastLabels[event.kind]}{event.price !== null && " · " + price}</p>
            {listing.store === "walmart" && (event.kind === "queue" || event.kind === "drawing") && (
              <p className="text-xs">Advertised · {eventWindow(event)}</p>
            )}
            <p className="text-xs text-ink-2">
              Item {itemNumber} · Last seen <time dateTime={new Date(event.checkedAt).toISOString()}>{checked}</time>
            </p>
          </li>
        ))}
      </ul>
      {!expanded && rows.length > 4 && (
        <Link href={noticesPath + "#past-notices"} className="text-sm font-medium text-accent">More past notices →</Link>
      )}
    </section>
  );
}

export async function UpcomingStrip(filter: Filter & { hideEmpty?: boolean } = {}) {
  const { current } = await releaseFeed(filter);
  return CurrentNotices({ rows: current, hideEmpty: filter.hideEmpty });
}

export function CurrentNotices({ rows, hideEmpty }: { rows: Feed["current"]; hideEmpty?: boolean }) {
  if (!rows.length && hideEmpty) return null;
  if (!rows.length)
    return (
      <Link href={noticesPath} className="inline-flex min-h-10 items-center text-sm font-medium text-accent hover:underline">
        Drawings, queues, invitations and preorders →
      </Link>
    );
  return (
    <aside className="pane px-5 py-4" aria-label="Retailer notices">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Retailer notices</h2>
        <Link href={noticesPath} className="text-sm font-medium text-accent hover:underline">
          View all notices →
        </Link>
      </div>
      <ul className="mt-2 divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id}>
            <Link href={noticesPath + "#" + r.id} className="block space-y-1 py-2 text-sm hover:text-accent">
              <span className="block font-medium">
                {r.label} · {r.retailer} · {r.title}
              </span>
              <span className="block text-ink-2">
                {r.detail} · {r.price}
              </span>
              <span className="block text-xs text-ink-2">
                Item {r.itemNumber} · Checked <time dateTime={new Date(r.event.checkedAt).toISOString()}>{r.checked}</time>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </aside>
  );
}

export async function Releases() {
  const { current: rows, past } = await releaseFeed();
  return (
    <>
      <section aria-labelledby="current-notices" className="space-y-3">
        <p className="max-w-3xl leading-relaxed" data-pokemon-verdict="">{rows.length ?
          "RestockWire observed "+rows.length+" "+(rows.length===1?"notice":"notices")+" at the last check. Confirm the entry window with the retailer." :
          "RestockWire found no verified release at the last check."} A scheduled drop does not confirm shipping stock.</p>
        <nav className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-accent">
          <Link href={buyerUrl("walmart-drawings")}>Enter a Walmart drawing →</Link>
          <Link href={buyerUrl("preorders")}>Find preorders →</Link>
          <Link href={buyerUrl("costco-restock-alerts")}>Costco waiting rooms →</Link>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="current-notices" className="text-xl font-semibold">
              Latest notices
            </h2>
            <p className="text-sm text-ink-2">All times US Eastern</p>
          </div>
          <Link href={available} className="btn btn-ghost btn-sm min-h-10">
            See confirmed stock →
          </Link>
        </div>
        {rows.length ? (
          <>
            <JsonLd
              data={{
                "@context": "https://schema.org",
                "@type": "ItemList",
                name: "US Pokémon card drawings, queues, invitations and preorders",
                url: base + noticesPath,
                numberOfItems: rows.length,
                itemListElement: rows.map((r, i) => ({
                  "@type": "ListItem",
                  position: i + 1,
                  name: r.label + " · " + r.title + " at " + r.retailer,
                  url: base + noticesPath + "#" + r.id,
                  description: [r.detail, r.price, r.reference, "Item " + r.itemNumber, "Checked " + r.checked, r.message.note].join(" · "),
                })),
              }}
            />
            <div className="grid gap-4 md:grid-cols-2">
              {rows.map((r) => (
                <article id={r.id} key={r.id} className="pane flex scroll-mt-28 flex-col gap-3 p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full bg-accent/10 px-3 py-1 text-sm font-semibold text-accent">{r.label}</span>
                    <span className="text-sm font-semibold tabular-nums">
                      {r.retailer} · {r.price}
                    </span>
                  </div>
                  <h3 className="text-xl font-semibold leading-snug">
                    <Link href={r.listing.path} className="hover:underline">
                      {r.title}
                    </Link>
                  </h3>
                  <p className="rounded-xl bg-pane-2 px-3 py-2 font-medium tabular-nums">{r.detail}</p>
                  <p className="text-sm leading-relaxed text-ink-2">{r.message.note}</p>
                  <p className="mb-1 text-xs leading-5 text-ink-3">
                    <Link href={priceGuidePath + "#" + r.listing.product.id} className="text-accent hover:underline">
                      {r.reference}
                    </Link>{" "}
                    · Item {r.itemNumber} · Checked <time dateTime={new Date(r.event.checkedAt).toISOString()}>{r.checked}</time>
                  </p>
                  <div className="mt-auto flex flex-wrap items-center gap-3">
                    <a
                      href={r.message.link}
                      rel="noopener noreferrer"
                      target="_blank"
                      className="btn btn-primary btn-sm min-h-11"
                    >
                      {r.message.action} ↗
                    </a>
                    <Link
                      href={setupPath + "?add=" + r.listing.product.id + "&focus=" + r.listing.store}
                      className="text-sm font-medium text-accent hover:underline"
                    >
                      Set up alerts
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </>
        ) : (
          <div className="pane flex flex-wrap items-center gap-3 p-5 sm:p-6">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-pane-2 text-ink-2" aria-hidden>
              <svg
                className="size-6"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              >
                <rect x="3" y="5" width="18" height="16" rx="3" />
                <path d="M7 3v4m10-4v4M3 10h18m-11 5h4" />
              </svg>
            </span>
            <div className="sm:flex-1">
              <p className="font-medium">No verified notices at the last check.</p>
              <p className="mt-1 text-sm text-ink-2">Retailers may have other offers.</p>
            </div>
            <div className="flex flex-wrap gap-x-5 text-sm font-medium text-accent">
              <a href={drawingUrl} className="inline-flex min-h-10 items-center hover:underline" rel="noopener noreferrer" target="_blank">
                Walmart drawing calendar ↗
              </a>
              <a href={queueUrl} className="inline-flex min-h-10 items-center hover:underline" rel="noopener noreferrer" target="_blank">
                Walmart queue schedule ↗
              </a>
            </div>
          </div>
        )}
      </section>
      <section className="pane space-y-3 p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Release alerts</h2>
        <p className="max-w-3xl text-ink-2">
          Choose alert types in step 2 or My alerts. Enter or join at the retailer.
        </p>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div className="rounded-xl bg-pane-2 px-4 py-3">
            <dt className="font-semibold">Walmart drawings</dt>
            <dd className="mt-1 text-ink-2">Advance notice and a reminder once Walmart confirms entry.</dd>
          </div>
          <div className="rounded-xl bg-pane-2 px-4 py-3">
            <dt className="font-semibold">Walmart queues</dt>
            <dd className="mt-1 text-ink-2">Advance notice and a reminder 5 minutes before the scheduled sale.</dd>
          </div>
        </dl>
        <p className="text-sm text-ink-2">Check entry at Walmart. A posted time doesn’t guarantee access, stock or a place in line.</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Link href={setupPath} className="btn btn-primary">
            Set up alerts
          </Link>
          <Link
            href={account + "#pokemon-preferences"}
            className="inline-flex min-h-10 items-center text-sm font-medium text-accent hover:underline"
          >
            Manage alert types
          </Link>
        </div>
      </section>
      <div id="past-notices" className="scroll-mt-28">
        <RecentNotices rows={past} expanded />
      </div>
      <Link href={historyPath} className="inline-flex min-h-10 items-center text-sm text-accent">Looking for normal restocks? See US history →</Link>
      <Faq
        title="How retailer notices work"
        items={[
          {
            q: "How often do you check Walmart?",
            a: walmartReleaseTiming,
          },
          {
            q: "How do preorder and invitation alerts work?",
            a: `${preorderTiming} Preorder alerts require two matching checks. We check Amazon listings in rotation for invitations.`,
          },
          {
            q: "Do my price limits apply to release alerts?",
            a: "Yes. If you set a limit, we skip notices with missing or higher prices. Prices exclude tax and shipping.",
          },
          {
            q: "Can I buy the product as soon as I get a drawing or invitation alert?",
            a: "Walmart selects eligible entries at random after the drawing closes. At Amazon, you must request an invitation and wait for approval. Neither guarantees a purchase.",
          },
          timingFaq,
        ]}
      />
    </>
  );
}
