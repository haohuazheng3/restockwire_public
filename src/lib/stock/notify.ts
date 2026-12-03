/**
 * Turn restock transitions into alerts: a push notification to every device the user turned on,
 * or an email when no device has (email is the fallback, not the default). A member who switched "Alerts by email"
 * on (users.email_with_push, the dashboard, 2026-12-02) gets the email as well as the push (see emailPlan).
 *
 *  match: active, unpaused rules of the same store × exact configuration (model, storage, colour)
 *  dedupe: one notification per (watch, event) — unique index, and checked before sending
 *  one batch, one alert (2026-11-09): alerts fire only on a committed unavailable → available transition, never
 *          per check, so a listing that stays up for ten minutes is one alert. A listing that drops off for less
 *          than SAME_BATCH_GAP_MS and comes back is the same batch (Apple's page flickering, an abandoned checkout
 *          putting the unit back): members already alerted for that batch are not alerted again. Off-shelf gaps
 *          before a re-listing peak at 30–90 s and flatten out after 2 minutes (14 days, 35,713 re-listings).
 *  still listed: the alert is followed by "Still in stock" pushes (reminders.ts, 2026-11-22); those are kept apart
 *          from the notifications table, so nothing below counts them.
 *  new batches: a return after 2+ minutes off the shelf alerts again, even within 30 minutes of the last alert (the
 *          old 30-minute cool-down held back 3,386 alerts in 14 days). Backstop: at most MAX_ALERTS_PER_HOUR alerts
 *          per (watch, store, part) in any 60 minutes.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db, schema } from "../db";
import { PART_INDEX, STORE_INDEX, itemFor, modelKeyFor } from "../apple/catalog";
import { sendAlertEmail } from "../mail/resend";
import { recordError, errorMessage } from "../errors";
import { enabledSubscriptionsFor, notifyPushStopped, pushConfigured, sendPushNudge, sendPushToRows } from "../push/server";
import { logOps } from "../ops";
import { restockPayload } from "../push/payload";
import { hasMobileDevice, phonesQuiet } from "../push/platform";
import { queueQuietPhoneMail } from "./quietPhoneMail";
import { coveredWatchIds, effectivePlan } from "../plans";
import type { Transition } from "./ingest";
import { langOfUser } from "../i18n/notify";

/** Flood guard: alerts per (watch, store, part) in any rolling hour. Pairs that restock 7+ times in one hour are 0.7 % of restocks. */
export const MAX_ALERTS_PER_HOUR = 6;
const REPEAT_WINDOW_MS = 60 * 60 * 1000;

/** Pure: may one more alert go out for this (watch, store, part), given the times its alerts were sent? */
export function underHourlyCap(sentAt: (Date | string | number)[], now: Date, max = MAX_ALERTS_PER_HOUR): boolean {
  const from = now.getTime() - REPEAT_WINDOW_MS;
  return sentAt.filter((t) => new Date(t).getTime() > from).length < max;
}

/** Off the shelf for less than this and back again: still the same batch (no new alert for members already told). */
export const SAME_BATCH_GAP_MS = 2 * 60 * 1000;
/** How far back a batch is followed (events and sent alerts read for it). */
const BATCH_LOOKBACK_MS = 6 * 60 * 60 * 1000;

export interface PairEvent { kind: string; at: Date | string; seenUntil: Date | string | null }

/**
 * Pure: when the batch that a restock at `restockAt` belongs to started. Walks back over one store × part's events:
 * while the sell-out just before the current listing was off the shelf for less than `gapMs` (from its last check
 * that still saw the unit to the first check that saw it again), the listing before it is the same batch.
 */
export function batchStart(events: PairEvent[], restockAt: Date, gapMs = SAME_BATCH_GAP_MS): Date {
  const ms = (v: Date | string) => new Date(v).getTime();
  const before = events.filter((e) => ms(e.at) < restockAt.getTime()).sort((a, b) => ms(b.at) - ms(a.at));
  let start = restockAt.getTime();
  // This site records a restock twice: its own fast lane writes one (ids from 5e9) and the relay mirrors the
  // cluster's event for the same listing a few seconds apart (2026-11-10: 11 such pairs in 6 h, every member alerted
  // twice). A restock with no sell-out between it and the next one is the same listing, so it moves the start back;
  // a sell-out only continues the walk while the dip was shorter than `gapMs`. Repeated sell-outs are harmless.
  for (const e of before) {
    if (e.kind === "restock") {
      start = ms(e.at);
      continue;
    }
    if (e.kind !== "soldout") break;
    if (start - ms(e.seenUntil ?? e.at) >= gapMs) break;
  }
  return new Date(start);
}

/**
 * Pure: was this batch already alerted to the rule? Any alert it was sent at or after the batch start says so —
 * inclusive, because the two copies of one listing can carry the same `at` (the fast lane and the cluster saw it in
 * the same response), and an alert sent after a restock for the same store × part can only be for that listing or a
 * later one (an older listing is not worth a fresh alert either).
 */
export function batchAlreadyAlerted(start: Date | undefined, sentAt: Date[]): boolean {
  return !!start && sentAt.some((t) => t.getTime() >= start.getTime());
}

/**
 * Pure: which of the hits this process may send, given the alerts already recorded (sent, or claimed by another process
 * a moment ago). Runs under the per store × part advisory lock in `claimHits`, so the answer cannot go stale before the
 * winners' rows are written. One hit per (watch, store, part) at most: two copies of one listing in the same call are
 * one alert.
 */
export function pickUnalerted<H extends { watchId: string; store: string; part: string; eventId: number }>(
  hits: H[],
  recorded: { watchId: string; storeNumber: string; partNumber: string; eventId: number | null; createdAt: Date }[],
  startOf: (h: H) => Date | undefined,
): H[] {
  const sentAt = new Map<string, Date[]>();
  const alerted = new Set<string>();
  for (const r of recorded) {
    const k = `${r.watchId}|${r.storeNumber}|${r.partNumber}`;
    sentAt.set(k, [...(sentAt.get(k) ?? []), new Date(r.createdAt)]);
    if (r.eventId != null) alerted.add(`${r.watchId}|${r.eventId}`);
  }
  const taken = new Set<string>();
  return hits.filter((h) => {
    const k = `${h.watchId}|${h.store}|${h.part}`;
    if (taken.has(k) || alerted.has(`${h.watchId}|${h.eventId}`)) return false;
    if (batchAlreadyAlerted(startOf(h), sentAt.get(k) ?? [])) return false;
    taken.add(k);
    return true;
  });
}

export interface NotifyStats {
  matched: number;
  sent: number;
  failed: number;
  skipped: number;
}

/** One rule = one store × one exact configuration; a legacy-shaped row (arrays not of length 1) never matches. */
export function ruleMatches(w: { model: string; storages: string[]; colors: string[]; storeNumbers: string[] }, modelKey: string, storage: string, color: string, storeNumber: string): boolean {
  if (w.model !== modelKey) return false;
  if (w.storages.length !== 1 || w.colors.length !== 1 || w.storeNumbers.length !== 1) return false;
  return w.storages[0] === storage && w.colors[0] === color && w.storeNumbers[0] === storeNumber;
}

/**
 * Alerts being sent right now. The relay and the fast lane drain this on SIGTERM before they exit: on PickupChecker an
 * autoupdate restart 3.5 s after a confirmed restock (11-10 19:35 UTC) killed the send and three paying members got
 * nothing. systemd waits up to 90 s for a stop, so a few seconds of drain is free.
 */
const inFlight = new Set<Promise<unknown>>();

/** Track a send until it settles (exported for the test). */
export function trackInFlight<T>(p: Promise<T>): Promise<T> {
  inFlight.add(p);
  p.finally(() => inFlight.delete(p)).catch(() => undefined);
  return p;
}

/** Wait until no alert is being sent (seen empty after at least `settleMs`) or `timeoutMs` passes; returns sends still running. */
export async function drainNotifications(timeoutMs = 15_000, settleMs = 1_000): Promise<number> {
  const started = Date.now();
  for (;;) {
    const elapsed = Date.now() - started;
    if (inFlight.size === 0 && elapsed >= settleMs) return 0;
    if (elapsed >= timeoutMs) return inFlight.size;
    await Promise.race([Promise.allSettled([...inFlight]), new Promise((r) => setTimeout(r, 200))]);
  }
}

/**
 * Only rules that point at one of these stores (`store_numbers ?| array[…]`). A rule is one store × one configuration
 * (`ruleMatches` requires the store to be equal), so this drops nothing that could match.
 *
 * Why (2026-11-17, same fix as PickupChecker 404ffcf): loading every active rule of the model once per restocked
 * response ran PickupChecker's intl poller out of heap during Apple's mass listing flips; this site runs the same path
 * in its relay and fast lane, so it only asks for the restocked stores too.
 */
export function storeFilter(storeNumbers: string[]) {
  return sql`${schema.watches.storeNumbers} ?| array[${sql.join(storeNumbers.map((s) => sql`${s}`), sql`, `)}]::text[]`;
}

/**
 * Which of a member's alerts go out by email, and which of those are recorded as email notifications. Email is the
 * fallback (no device, or every push to that store failed). A member whose devices are all computers (see
 * hasMobileDevice), or who switched the email copy on themselves (users.email_with_push), is `emailToo`: every alert
 * goes by email as well, but only the fallback ones are recorded: a pushed alert already owns that rule × event's
 * notification row.
 */
export function emailPlan<T>(all: T[], fallback: T[], hasDevices: boolean, emailToo: boolean): { send: T[]; record: T[] } {
  return { send: hasDevices && emailToo ? all : fallback, record: fallback };
}

export function notifyRestocks(transitions: Transition[], eventIds: number[], now = new Date()): Promise<NotifyStats> {
  return trackInFlight(sendRestockAlerts(transitions, eventIds, now));
}

async function sendRestockAlerts(transitions: Transition[], eventIds: number[], now: Date): Promise<NotifyStats> {
  const stats: NotifyStats = { matched: 0, sent: 0, failed: 0, skipped: 0 };
  const restocks = transitions
    .map((t, i) => ({ t, eventId: eventIds[i] }))
    // First sightings (a store or part we had no status for: coverage grew, a SKU was added, rows expired
    // as stale while the poller was down) are not restocks — alerting on them would spam every watcher.
    .filter((x) => x.t.kind === "restock" && !x.t.firstSeen);
  if (restocks.length === 0) return stats;
  const d = db();

  const models = [...new Set(restocks.map((x) => modelKeyFor(PART_INDEX.get(x.t.partNumber)?.model ?? "")))];
  const candidates = await d
    .select({ watch: schema.watches, email: schema.users.email, locale: schema.users.locale, emailWithPush: schema.users.emailWithPush })
    .from(schema.watches)
    .innerJoin(schema.users, eq(schema.users.id, schema.watches.userId))
    .where(and(eq(schema.watches.active, true), eq(schema.watches.paused, false), inArray(schema.watches.model, models), storeFilter([...new Set(restocks.map((x) => x.t.storeNumber))])));

  // Plan coverage: the oldest `limit` active rules of each user send (no plan = 0, plus = 10, pro = 20).
  const userIds = [...new Set(candidates.map((c) => c.watch.userId))];
  const [allRules, subs] = userIds.length
    ? await Promise.all([
        d.select({ id: schema.watches.id, userId: schema.watches.userId, active: schema.watches.active, createdAt: schema.watches.createdAt }).from(schema.watches).where(inArray(schema.watches.userId, userIds)),
        d.select().from(schema.subscriptions).where(inArray(schema.subscriptions.userId, userIds)),
      ])
    : [[], []];
  const coveredByUser = new Map<string, Set<string>>();
  for (const uid of userIds) {
    const { plan } = effectivePlan(subs.filter((s) => s.userId === uid));
    coveredByUser.set(uid, coveredWatchIds(allRules.filter((r) => r.userId === uid), plan.limit));
  }
  const active = candidates.filter((c) => coveredByUser.get(c.watch.userId)?.has(c.watch.id));

  // Alerts these rules sent in the last hours: the flood guard counts the last hour; an event already alerted is never
  // re-sent; a batch already alerted is not alerted again.
  const watchIds = active.map((c) => c.watch.id);
  const recent =
    watchIds.length === 0
      ? []
      : await d
          .select({ watchId: schema.notifications.watchId, storeNumber: schema.notifications.storeNumber, partNumber: schema.notifications.partNumber, eventId: schema.notifications.eventId, createdAt: schema.notifications.createdAt })
          .from(schema.notifications)
          .where(
            and(
              inArray(schema.notifications.watchId, watchIds),
              eq(schema.notifications.status, "sent"),
              sql`${schema.notifications.createdAt} > ${new Date(now.getTime() - BATCH_LOOKBACK_MS)}`,
            ),
          );
  const sentAt = new Map<string, Date[]>();
  const alerted = new Set<string>();
  for (const r of recent) {
    const k = `${r.watchId}|${r.storeNumber}|${r.partNumber}`;
    sentAt.set(k, [...(sentAt.get(k) ?? []), r.createdAt]);
    if (r.eventId != null) alerted.add(`${r.watchId}|${r.eventId}`);
  }
  const capped: { watchId: string; store: string; part: string }[] = [];
  // Each restocked pair's recent events: where its batch started (a short dip and back is the same batch).
  const pairKeys = [...new Set(restocks.map((x) => `${x.t.storeNumber}|${x.t.partNumber}`))];
  const pairEvents = new Map<string, PairEvent[]>();
  if (watchIds.length && pairKeys.length) {
    const rows = await d
      .select({ store: schema.availabilityEvents.storeNumber, part: schema.availabilityEvents.partNumber, kind: schema.availabilityEvents.kind, at: schema.availabilityEvents.at, seenUntil: schema.availabilityEvents.seenUntil })
      .from(schema.availabilityEvents)
      .where(and(
        inArray(schema.availabilityEvents.storeNumber, [...new Set(restocks.map((x) => x.t.storeNumber))]),
        inArray(schema.availabilityEvents.partNumber, [...new Set(restocks.map((x) => x.t.partNumber))]),
        eq(schema.availabilityEvents.firstSeen, false),
        sql`${schema.availabilityEvents.at} > ${new Date(now.getTime() - BATCH_LOOKBACK_MS)}`,
      ));
    for (const r of rows) {
      const k = `${r.store}|${r.part}`;
      if (pairKeys.includes(k)) pairEvents.set(k, [...(pairEvents.get(k) ?? []), r]);
    }
  }
  const startOf = new Map<string, Date>();
  for (const x of restocks) {
    const k = `${x.t.storeNumber}|${x.t.partNumber}`;
    startOf.set(`${k}|${x.eventId}`, batchStart(pairEvents.get(k) ?? [], new Date(x.t.at)));
  }
  const pushByUser = pushConfigured() ? await enabledSubscriptionsFor(active.map((c) => c.watch.userId)) : new Map<string, never[]>();

  // Group per member: every rule of theirs that a restock of this sweep matched. One e-mail carries all of it; pushes go
  // out one banner per store, naming every configuration that came back there (two banners a second apart for the
  // same store read as one, 11-05 Apple Somerset).
  type Hit = { watch: (typeof active)[number]["watch"]; t: Transition; eventId: number };
  const perUser = new Map<string, { c: (typeof active)[number]; hits: Hit[] }>();
  for (const x of restocks) {
    const item = PART_INDEX.get(x.t.partNumber);
    const store = STORE_INDEX.get(x.t.storeNumber);
    if (!item || !store) continue;
    const modelKey = modelKeyFor(item.model);
    for (const c of active) {
      const w = c.watch;
      if (!ruleMatches(w, modelKey, item.storage, item.color, store.storeNumber)) continue;
      stats.matched++;
      if (alerted.has(`${w.id}|${x.eventId}`)) {
        stats.skipped++;
        continue;
      }
      // Same batch as one this rule was already alerted for (a second copy of the listing, or it dipped off the shelf
      // for under 2 minutes): no new alert.
      const start = startOf.get(`${store.storeNumber}|${item.partNumber}|${x.eventId}`);
      if (batchAlreadyAlerted(start, sentAt.get(`${w.id}|${store.storeNumber}|${item.partNumber}`) ?? [])) {
        stats.skipped++;
        continue;
      }
      if (!underHourlyCap(sentAt.get(`${w.id}|${store.storeNumber}|${item.partNumber}`) ?? [], now)) {
        stats.skipped++;
        capped.push({ watchId: w.id, store: store.storeNumber, part: item.partNumber });
        continue;
      }
      const g = perUser.get(w.userId) ?? { c, hits: [] };
      g.hits.push({ watch: w, t: x.t, eventId: x.eventId });
      perUser.set(w.userId, g);
    }
  }

  if (capped.length) await logOps("poller", "info", `alert flood guard: ${capped.length} alert(s) held (${MAX_ALERTS_PER_HOUR} per rule × store × configuration per hour already sent)`, { capped: capped.slice(0, 10) }).catch(() => undefined);

  const lineOf = (h: Hit) => {
    const store = STORE_INDEX.get(h.t.storeNumber)!;
    // The item as the store's country sells it (a ZD/A part at an Austrian store: the Austrian price).
    const item = itemFor(h.t.partNumber, store.country)!;
    return { item, store, quote: h.t.quote };
  };
  // Claim before sending (2026-11-12). This site has two writers for one listing — its own fast lane (linode-2/3) and
  // the relay's copy of the cluster's event (linode-4) — and both call this within a second of each other. Each read
  // the other's alerts before the other had recorded them (rows were written after the push went out), so a member got
  // the same restock twice (11-11 15:11:20.655/.735, 11-12 14:31:12.126/.308). Now, under a transaction-scoped
  // advisory lock per store × part, the alerts are re-read and this process's rows are written first (status "sent",
  // fixed up after the send); the other process waits a few milliseconds, sees them, and skips.
  const hitKey = (h: Hit) => `${h.watch.id}|${h.eventId}`;
  const allHits = [...perUser.values()].flatMap((g) => g.hits);
  const won = new Set<string>();
  if (allHits.length) {
    const lockPairs = [...new Set(allHits.map((h) => `${h.t.storeNumber}|${h.t.partNumber}`))].sort();
    const winners = await d.transaction(async (tx) => {
      // Sorted, so two processes locking overlapping pairs never deadlock.
      for (const p of lockPairs) await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`notify|${p}`}, 0))`);
      const recorded = await tx
        .select({ watchId: schema.notifications.watchId, storeNumber: schema.notifications.storeNumber, partNumber: schema.notifications.partNumber, eventId: schema.notifications.eventId, createdAt: schema.notifications.createdAt })
        .from(schema.notifications)
        .where(and(
          inArray(schema.notifications.watchId, [...new Set(allHits.map((h) => h.watch.id))]),
          eq(schema.notifications.status, "sent"),
          sql`${schema.notifications.createdAt} > ${new Date(now.getTime() - BATCH_LOOKBACK_MS)}`,
        ));
      const picked = pickUnalerted(
        allHits.map((h) => ({ h, watchId: h.watch.id, store: h.t.storeNumber, part: h.t.partNumber, eventId: h.eventId })),
        recorded,
        (x) => startOf.get(`${x.store}|${x.part}|${x.eventId}`),
      ).map((x) => x.h);
      if (picked.length) {
        await tx.insert(schema.notifications).values(picked.map((h) => ({
          watchId: h.watch.id, userId: h.watch.userId, eventId: h.eventId, storeNumber: h.t.storeNumber, partNumber: h.t.partNumber,
          channel: (pushByUser.get(h.watch.userId) ?? []).length ? "push" : "email", status: "sent", createdAt: now,
        }))).onConflictDoNothing();
      }
      return picked;
    });
    for (const h of winners) won.add(hitKey(h));
    for (const [uid, g] of perUser) {
      const kept = g.hits.filter((h) => won.has(hitKey(h)));
      stats.skipped += g.hits.length - kept.length;
      if (kept.length) g.hits = kept;
      else perUser.delete(uid);
    }
  }
  // The claimed rows get the outcome: provider id and latency, the channel that actually carried it, or "failed".
  const record = (hits: Hit[], channel: "push" | "email", status: "sent" | "failed", extra: { providerId?: string | null; latencyMs?: number; error?: string }) =>
    Promise.all(hits.map((h) =>
      d.update(schema.notifications)
        .set({ channel, status, providerId: extra.providerId ?? null, latencyMs: extra.latencyMs ?? null, error: extra.error })
        .where(and(eq(schema.notifications.watchId, h.watch.id), eq(schema.notifications.eventId, h.eventId))),
    ));

  // Every member is served concurrently: one slow push service never serialises the others.
  await Promise.all([...perUser.values()].map(async (g) => {
    const userId = g.c.watch.userId;
    const devices = pushByUser.get(userId) ?? [];
    // The person's language (their account's, set when they signed up in it or chose it): text, store names, the page the push opens.
    const lang = langOfUser(g.c.locale);
    const started = Date.now();
    let byEmail: Hit[] = devices.length ? [] : g.hits;
    if (devices.length) {
      // One banner per store, in parallel; a store whose push reached no device falls back to e-mail below.
      const byStore = new Map<string, Hit[]>();
      for (const h of g.hits) byStore.set(h.t.storeNumber, [...(byStore.get(h.t.storeNumber) ?? []), h]);
      await Promise.all([...byStore.values()].map(async (hits) => {
        try {
          const r = await sendPushToRows(devices, restockPayload(hits.map(lineOf), hits[0].watch.id, now, lang), { source: "poller", events: [...new Set(hits.map((h) => h.eventId).filter((n): n is number => n != null))] });
          // Only when nothing reached the user: a device the push service dropped (410) while another
          // device received the alert is a rotation, not an outage.
          if (r.sent === 0 && r.disabledRows.length) await notifyPushStopped(userId, g.c.email, r.disabledRows, now, lang).catch(() => undefined);
          if (r.sent > 0) {
            await record(hits, "push", "sent", { providerId: r.firstId, latencyMs: Date.now() - started });
            stats.sent += hits.length;
          } else {
            // Every device failed: the alert still goes out, by email, instead of being lost.
            await logOps("poller", "warn", `push to ${devices.length} device(s) failed, falling back to email`, { watchId: hits[0].watch.id, errors: r.errors.slice(0, 3) });
            byEmail = [...byEmail, ...hits];
          }
        } catch (e) {
          stats.failed += hits.length;
          await recordError("poller", `alert push failed: ${errorMessage(e)}`, { watchId: hits[0].watch.id });
          await record(hits, "push", "failed", { error: errorMessage(e).slice(0, 500) });
        }
      }));
    }
    // Computers only (no phone or tablet among the live devices): every alert also goes by email (owner, 2026-11-18).
    // So does every alert of a member who switched "Alerts by email" on in the dashboard (owner, 2026-12-02).
    const emailToo = g.c.emailWithPush || !hasMobileDevice(devices);
    // Phones that confirmed no push for a week (platform.ts phonesQuiet): the push service still answers 201 for an
    // app that was deleted or silenced, so the member got nothing at all. The alerts that were pushed are queued for
    // one merged "in stock" email, sent a few minutes later and only for a new store (quietPhoneMail.ts, owner
    // 2026-11-25). Not the ones whose push failed outright: those go by email below, as the fallback always did.
    if (!emailToo && phonesQuiet(devices, now)) {
      const pushed = g.hits.filter((h) => !byEmail.includes(h));
      await queueQuietPhoneMail(pushed.map((h) => ({ userId, watchId: h.watch.id, eventId: h.eventId ?? null, storeNumber: h.t.storeNumber, partNumber: h.t.partNumber, quote: h.t.quote })), now)
        .catch((e) => recordError("poller", `quiet-phone email not queued: ${errorMessage(e)}`, { userId }));
    }
    const mail = emailPlan(g.hits, byEmail, devices.length > 0, emailToo);
    if (mail.send.length === 0) return;
    try {
      const providerId = await sendAlertEmail(g.c.email, mail.send.map(lineOf), mail.send[0].watch.id, lang);
      if (mail.record.length) {
        await record(mail.record, "email", "sent", { providerId, latencyMs: Date.now() - started });
        stats.sent += mail.record.length;
      }
      if (mail.send.length > mail.record.length) {
        await logOps("poller", "debug", `alert email copy sent with push (${mail.send.length - mail.record.length} alert(s))`, { userId, providerId }).catch(() => undefined);
      }
      // No device at all: once in a while, the e-mail that says the phone banner exists (never blocks the alert).
      if (devices.length === 0) sendPushNudge(userId, g.c.email, now, lang).catch(() => undefined);
    } catch (e) {
      stats.failed += mail.record.length;
      await recordError("poller", `alert email failed: ${errorMessage(e)}`, { watchId: mail.send[0].watch.id });
      if (mail.record.length) await record(mail.record, "email", "failed", { error: errorMessage(e).slice(0, 500) });
    }
  }));
  if (eventIds.length) {
    await d.update(schema.availabilityEvents).set({ notifiedAt: now }).where(inArray(schema.availabilityEvents.id, eventIds));
  }
  return stats;
}

export function newId(): string {
  return randomUUID();
}
