import { listings, type Listing } from "../src/lib/pokemon/catalog";
import { CalendarBlocked, discoverDrawings, discoverQueues } from "../src/lib/pokemon/drawings";
import { observeEvents, previousCalendar } from "../src/lib/pokemon/eventStore";
import { archiveCalendar } from "./walmartArchive";
import { archivePoll } from "./pokemonArchive";
import { amazonInvitation } from "../src/lib/pokemon/upcoming";
import { stockCadence } from "../src/lib/pokemon/cadence";
import { walmartEventSku, type RetailEvent } from "../src/lib/pokemon/events";

const walmart = listings.filter((l) => l.store === "walmart").map((l) => l.key);
const amazon = listings.filter((l) => l.store === "amazon");
let next = 0,
  blockedUntil = 0;
let verify: Listing | undefined;

// One public directory per lane, independent of watch count. The one-second
// tick only compares timestamps. Do not poll each SKU or follow a queue.
export function walmartCalendar(kind: "drawing" | "queue") {
  const interval = (kind === "drawing" ? 30 : 15) * 60000;
  const discover = kind === "drawing" ? discoverDrawings : discoverQueues;
  let due = 0;
  let failures = 0;
  const checks = new Set<number>();
  return async () => {
    const start = Date.now();
    if (start < due) return;
    due = start + interval;
    try {
      const previous = await previousCalendar(kind).catch(() => {
        console.warn("walmart-calendar", kind, "prior schedule unavailable");
        return [];
      });
      const closed = new Set<string>(),
        boundaries = new Set<number>();
      const results = await discover({ previous, closed, boundaries, capture: archiveCalendar });
      const ended = previous.filter((e) => closed.has(walmartEventSku(e) ?? "")).map((e) => e.listing);
      // Save SKU matches even on the first appearance. A queue schedule alone
      // never proves entry, and a missing badge does not cancel a drawing.
      archivePoll({
        store: "walmart", source: `walmart-${kind}`, start, ms: Date.now() - start, status: 200,
        items: [
          ...results.map((event) => ({
            sku: event.listing.slice("walmart-".length),
            state: kind === "queue" || event.scheduledOnly || (event.startsAt ?? 0) > Date.now() ? "scheduled" : "drawing",
            price: event.price, event,
          })),
          ...ended.map((key) => ({ sku: key.slice("walmart-".length), state: "ended" })),
        ],
      });
      await observeEvents("calendar", walmart, results, Date.now(), kind, ended);
      failures = 0;
      for (const check of checks) if (check <= start) checks.delete(check);
      // Allow for a delayed switch to Active drawings on Walmart's CDN.
      // Only a new, positive observation can unlock a second notification.
      // Capture both sides of a change even when none of the products are
      // currently in our catalog. Rebuild outstanding slots after a restart.
      for (const event of [...results, ...previous]) {
        if (event.startsAt) boundaries.add(event.startsAt);
        if (kind === "drawing" && event.endsAt) boundaries.add(event.endsAt);
      }
      for (const at of boundaries) {
        const offsets = kind === "drawing" ? [-60000, 0, 60000, 180000, 600000] : [-300000, -60000, 0, 60000, 300000];
        for (const offset of offsets) {
          const check = at + offset;
          if (check > start && check < start + 32 * 86400000) checks.add(check);
        }
      }
      due = Math.max(start + 1000, Math.min(due, ...checks));
      console.log(
        "walmart-calendar",
        kind,
        "200",
        "matched",
        results.length,
        "ms",
        Date.now() - start,
        "next",
        new Date(due).toISOString(),
      );
    } catch (error) {
      failures++;
      const block = error instanceof CalendarBlocked;
      due =
        Date.now() +
        (block ? Math.max(3600000, error.retryMs) : Math.min(interval, 60000 * 2 ** Math.min(failures - 1, 5)));
      console.error(
        "walmart-calendar",
        kind,
        block ? "paused " + error.status : "unverified",
        "next",
        new Date(due).toISOString(),
      );
    }
  };
}

// The Amazon lite buy box can report no offer while a separate invitation
// request is open. Look for a public request control, never request an invite.
export async function checkInvitations() {
  if (!amazon.length || Date.now() < blockedUntil) return;
  const repeat = !!verify;
  const item = verify ?? amazon[next++ % amazon.length];
  verify = undefined;
  const start = Date.now();
  let status = 0,
    saved = false;
  let body: string | undefined, error: string | undefined, event: RetailEvent | undefined;
  try {
    const r = await fetch(item.url, {
      headers: { "user-agent": "RestockWire/1.0 (+https://restockwire.com)", "accept-language": "en-US,en;q=0.8" },
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
    });
    status = r.status;
    if (!r.ok) {
      await r.body?.cancel();
      if ([401, 403, 429].includes(r.status))
        blockedUntil = Date.now() + Math.max(3600000, (Number(r.headers.get("retry-after")) || 0) * 1000);
      throw new Error("Amazon product unavailable");
    }
    const html = await r.text();
    body = html;
    if (/<title[^>]*>[^<]*(captcha|access denied|robot check|just a moment)/i.test(html)) {
      blockedUntil = Date.now() + 3600000;
      throw new Error("Invitation check paused");
    }
    if (!html.includes('id="productTitle"') || !html.includes("/dp/" + item.sku)) return;
    const invite = amazonInvitation(item, html);
    event = invite;
    if (invite && !repeat) verify = item;
    await observeEvents("amazon", [item.key], invite ? [invite] : []);
    saved = true;
  } catch (err) {
    error = err instanceof Error ? err.name : "network";
    throw err;
  } finally {
    archivePoll({
      store: "amazon",
      source: "amazon-invitation",
      start,
      ms: Date.now() - start,
      status,
      saved,
      error,
      body,
      items: [
        { sku: item.sku, state: event ? "invitation" : saved ? "no_invitation" : "unknown", price: event?.price, event },
      ],
    });
  }
}

// Preserve the public sampling interval even when a paid selection generates
// intermediate stock checks. Polling for preorders adds no supplier requests.
const checked = new Map<string, number>();
const pending = new Set<string>();
export async function checkCatalogEvents(group: Listing[], offers: RetailEvent[], scheduledAt: number) {
  const due = group.filter((l) => scheduledAt - (checked.get(l.key) ?? -Infinity) >= stockCadence(l.store).normalMs);
  const keys: string[] = [];
  const matched: RetailEvent[] = [];
  for (const l of due) {
    checked.set(l.key, scheduledAt);
    const e = offers.find((o) => o.listing === l.key);
    if (e) {
      pending.add(l.key);
      matched.push(e);
    }
    if (pending.has(l.key)) keys.push(l.key);
  }
  if (!keys.length) return;
  await observeEvents("catalog", keys, matched);
  for (const key of keys) if (!matched.some((e) => e.listing === key)) pending.delete(key);
}
