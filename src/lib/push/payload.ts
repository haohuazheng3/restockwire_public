/**
 * What a push notification carries. The service worker (public/sw.js) reads exactly these fields,
 * so keep them small: push services cap payloads at 4 KB and iOS shows ~2 lines of body.
 */
import type { AlertLine } from "../mail/resend";
import { appleBuyUrl, storePath, storeLocality, appleName } from "../apple/catalog-us";
import { COUNTRIES_WITH_PAGES, type CountryCode } from "../apple/countries";
import { baseLang, localizePath, type Lang } from "../i18n/locales";
import { appleStoreLabel, cityLabel, colorLabel, countryLabel, storageLabel } from "../i18n/places";
import { notifyText } from "../i18n/notify";
import { phoneConfirms } from "./platform";

/**
 * Apple's pickup quote, only where it is English: the US answers "Available Today", other countries answer in
 * their own language ("本日", "Heute verfügbar"), which would sit oddly in an English alert. Elsewhere the alert
 * says what it always means — in stock for pickup — and leaves the quote out.
 */
export function alertQuote(line: Pick<AlertLine, "store" | "quote">, lang: Lang = "en"): string | null {
  const cc = line.store.country ?? "us";
  if (lang === "en") return cc === "us" ? line.quote : null;
  // Another language: the quote when the store's country answers in it (a Tokyo store for a Japanese reader).
  return QUOTE_LANG[cc] && QUOTE_LANG[cc] === baseLang(lang) ? line.quote : null;
}
/** The language each country's pickup API answers in (its shop path). */
const QUOTE_LANG: Partial<Record<CountryCode, string>> = { jp: "ja", kr: "ko", tw: "zh", de: "de", at: "de", ch: "de", fr: "fr", be: "fr", it: "it", es: "es", nl: "nl", se: "sv" };

/** "iPhone Duo 256GB Night Sky" as a reader of `lang` writes it (Apple's colour names). */
export function configText(item: { model: string; storage: string; color: string }, lang: Lang = "en"): string {
  return `${item.model} ${storageLabel(item.storage, lang)} ${colorLabel(item.color, lang)}`;
}
/** "Apple SoHo · New York, NY" / "Apple 銀座 · 東京, 日本". */
export function whereText(store: AlertLine["store"], lang: Lang = "en", long = false): string {
  if (lang === "en") return `${appleName(store)} · ${storeLocality(store, long)}`;
  const cc = store.country ?? "us";
  return `${appleStoreLabel(store, lang)} · ${cc === "us" ? storeLocality(store, long) : `${cityLabel(cc, store.city, lang)}, ${countryLabel(cc, lang)}`}`;
}

export type PushKind = "restock" | "test";

export interface PushPayload {
  /** Payload schema version; bump when sw.js needs to tell old and new apart. */
  v: 1;
  kind: PushKind;
  title: string;
  body: string;
  /** Same-origin path the notification opens. */
  url: string;
  /**
   * Notifications with the same tag replace each other. A restock banner's tag names the rule, the store, the
   * configurations and the batch, so a second batch minutes later is a new banner that alerts again (Safari ignores
   * `renotify`, so a same-tag swap may stay silent on iPhone), never a quiet replacement of the first.
   * The Topic header is derived from the tag too (server.ts), so it is unique per batch: 2026-11-20 a stable
   * rule × store × configurations Topic made iPhone keep only the newest of two restocks at Apple Eton (21:05 and
   * 22:22 UTC, both delivered) in its notification list (owner: every restock its own entry, never merged).
   */
  tag: string;
  /** ISO time the restock was seen (or the test was sent). */
  at: string;
  /** Delivery receipt token, added per device by sendPushToRows (lib/push/receipt.ts); sw.js posts it back. */
  r?: string;
  data?: {
    /** apple.com buy page for exactly this storage/colour ("Buy" action on Android/desktop). */
    buyUrl?: string;
    storeNumber?: string;
    partNumber?: string;
    /** Test pushes: where this one should land, so a user with several devices can tell them apart. */
    device?: string;
  };
  /** Marks the receipt companion of a declarative banner (pushMessagesFor): sw.js shows it without sound under the banner's tag, then closes it once the banner is on screen. */
  silent?: boolean;
}

/** `MJQ34LL/A` → `MJQ34LL-A`: tags must be safe for the push service and the Topic header. */
export function sanitizePartNumber(partNumber: string): string {
  return partNumber.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/**
 * Declarative Web Push (WebKit; iOS 18.4 and later). A classic push is ciphertext that only our service worker can
 * turn into a banner, so iOS must wake the Home Screen app in the background first and allows it about 10 seconds;
 * when the app has been idle for long the push can be dropped and nothing tells us. A declarative message carries
 * the banner itself, and iOS shows it without starting the app at all.
 *
 * No worker step means no delivery receipt. So mode 2 follows the banner with a quiet classic companion (same tag,
 * `silent`, a Topic of its own) when a receipt is owed: once the app runs, sw.js posts the receipt and, seeing the
 * banner already on screen, closes the companion again (iOS does not merge the two by tag). Order and Topic
 * matter: the banner goes first so nothing holds it back, and the two never share a Topic, because the push service
 * keeps one message per Topic for a phone that is offline and the banner must not be the one it drops.
 * What the companion found on screen is reported as "push companion report" in ops_log: the one measurement of
 * whether declarative banners really appear on members' phones.
 */
export const DECLARATIVE_MAGIC = 8030;
/** The format needs iOS 18.4, and a user agent cannot tell 18.3 from 18.4: only Safari 26 and later get it. */
export const DECLARATIVE_MIN_SAFARI = 26;
/** What a row on push_mode 0 is sent. 0 = classic. Changing it moves every capable iPhone at once. */
export const DEFAULT_PUSH_MODE: 0 | 1 | 2 = 0;
/** The companion is a receipt, not an alert: the push service need not hold it for long. */
export const COMPANION_TTL_SEC = 60;
/**
 * How long a phone's last confirmation counts before a banner brings a companion again (companionDue). The companion
 * is a second notification: it closes itself, but on a phone in hand it is seen dropping in after the banner, and a
 * member should see one banner per alert. The server needs a confirmation about once a week to know a phone still
 * shows its pushes (platform.ts phoneConfirms, PHONE_QUIET_AFTER_MS), not one per alert; with three days, every alert
 * of the following four days asks again if one goes unanswered.
 */
export const COMPANION_EVERY_MS = 3 * 24 * 60 * 60 * 1000;

/** Safari's major version from a user agent ("Version/26.6.2" → 26); 0 when there is none. */
export function safariMajor(ua: string | null | undefined): number {
  const m = /\bVersion\/(\d+)/.exec(ua ?? "");
  return m ? Number(m[1]) : 0;
}

/** The fields of a push_subscriptions row the mode rules read. The three dates matter only to the quiet rule. */
export interface ModeRow {
  platform: string; standalone: boolean; userAgent?: string | null; pushMode?: number | null;
  createdAt?: Date | null; lastSentAt?: Date | null; lastDeliveredAt?: Date | null;
}

/** Pure: can this device be sent declarative pushes at all (an iPhone or iPad Home Screen app, Safari 26 or later)? */
export function declarativeCapable(row: Pick<ModeRow, "platform" | "standalone" | "userAgent">): boolean {
  return row.platform === "ios" && row.standalone && safariMajor(row.userAgent) >= DECLARATIVE_MIN_SAFARI;
}

/**
 * Each phone switches to declarative pushes on its own, when it is safe for that phone. Not all at once: a phone runs
 * the service worker it loaded the last time its app was opened, and a worker older than TIDY_WORKER leaves the
 * companion on screen as a second entry for the same alert. So:
 *  - quiet rule (pushModeFor): a phone that has confirmed nothing for a week while pushes kept going out is sent the
 *    banner alone (as mode 1). Such a phone sends no receipts either way, so nothing that reads receipts changes;
 *  - nextPushMode: a phone moves to mode 2 when a receipt shows its worker tidies up, or when its app is opened (the
 *    page fetches the current worker on every open).
 * false stops every automatic move; rows already moved keep their push_mode.
 */
export const AUTO_PUSH_MODE = true;

/** The first RestockWire service worker whose companion closes itself again (public/sw.js SW_VERSION). */
export const TIDY_WORKER = "2026-12-13.1";

/** Pure: is this worker version (sw.js SW_VERSION, "YYYY-MM-DD.n") at least `min`? Anything unreadable is not. */
export function workerAtLeast(sv: unknown, min: string = TIDY_WORKER): boolean {
  const read = (v: unknown) => {
    const m = typeof v === "string" ? /^(\d{4}-\d{2}-\d{2})\.(\d{1,3})$/.exec(v) : null;
    return m ? { day: m[1], n: Number(m[2]) } : null;
  };
  const a = read(sv), b = read(min);
  if (!a || !b) return false;
  return a.day > b.day || (a.day === b.day && a.n >= b.n);
}

/**
 * Pure: the format this device is sent: 0 classic, 1 declarative, 2 declarative with the receipt companion.
 * A row on push_mode 0 is classic unless its phone went quiet (see AUTO_PUSH_MODE): then it gets the banner alone,
 * which iOS shows without starting the app. 9 is classic whatever happens.
 */
export function pushModeFor(row: ModeRow, now: Date = new Date()): 0 | 1 | 2 {
  if (!declarativeCapable(row)) return 0;
  const asked = row.pushMode === 1 || row.pushMode === 2 ? row.pushMode : row.pushMode === 9 ? 0 : DEFAULT_PUSH_MODE;
  if (asked !== 0) return asked;
  if (!AUTO_PUSH_MODE || row.pushMode === 9 || !row.createdAt) return 0;
  const signs = { platform: row.platform, createdAt: row.createdAt, lastSentAt: row.lastSentAt ?? null, lastDeliveredAt: row.lastDeliveredAt ?? null };
  return phoneConfirms(signs, now) ? 0 : 1;
}

/** What a device just did: confirmed a push (with its worker's version), posted its subscription from the open app, or subscribed for the first time. */
export type ModeEvent = { kind: "receipt"; sv: unknown } | { kind: "sync" } | { kind: "new" };

/**
 * Pure: the push_mode a row moves to after `on`, or null when it stays put (see AUTO_PUSH_MODE).
 *  - a receipt from a worker that tidies up: a classic row (0) moves to 2;
 *  - a receipt from an older worker on a row at 2: back to 0 until its worker is current. This is what catches a
 *    phone whose worker did not update when it should have (its companion would stay on screen);
 *  - the app posted its subscription (at most once a day, PwaBoot) or the device is new: the page has just fetched
 *    the current worker, so 0 and 1 move to 2. For a row on 1 this is the only way back to receipts, since the banner
 *    alone carries none and no receipt can say which worker that phone runs.
 * Never for a device that cannot show declarative pushes, never out of 9.
 */
export function nextPushMode(row: Pick<ModeRow, "platform" | "standalone" | "userAgent" | "pushMode">, on: ModeEvent): 0 | 2 | null {
  if (!AUTO_PUSH_MODE || !declarativeCapable(row)) return null;
  const mode = row.pushMode ?? 0;
  if (on.kind === "receipt") {
    const tidy = workerAtLeast(on.sv);
    if (mode === 0 && tidy) return 2;
    if (mode === 2 && !tidy) return 0;
    return null;
  }
  return mode === 0 || mode === 1 ? 2 : null;
}

/** The banner as a declarative message: `navigate` must be an absolute URL and `title` non-empty. Not mutable, so iOS shows it at once. */
export function declarativeBody(p: PushPayload, origin: string): string {
  return JSON.stringify({
    web_push: DECLARATIVE_MAGIC,
    notification: {
      title: p.title || "RestockWire",
      body: p.body,
      navigate: new URL(p.url, origin).href,
      tag: p.tag,
      silent: false,
      data: { url: p.url, kind: p.kind, v: p.v, at: p.at, buyUrl: p.data?.buyUrl },
    },
  });
}

export interface PushMessage {
  body: string;
  /** Seconds the push service keeps it; absent = as long as the alert itself. */
  ttlSec?: number;
  /** The quiet receipt companion: sent once, and a failure changes nothing. */
  companion?: boolean;
  /** What the Topic header is made from when it is not the banner's tag (the companion's own). */
  topicTag?: string;
}

/**
 * Pure: does this banner bring the receipt companion (a device on mode 2)?
 *  - never for a test: the member is holding the phone, which is confirmation enough, and should see one banner;
 *  - otherwise only when the phone's last confirmation is older than COMPANION_EVERY_MS, or there never was one.
 * A companion that brings no receipt leaves last_delivered_at where it was, so the next alert asks again.
 */
export function companionDue(row: Pick<ModeRow, "lastDeliveredAt">, payload: Pick<PushPayload, "kind">, now: Date = new Date()): boolean {
  if (payload.kind === "test") return false;
  const last = row.lastDeliveredAt ? row.lastDeliveredAt.getTime() : null;
  return last === null || now.getTime() - last > COMPANION_EVERY_MS;
}

/** Pure: the messages one device gets for one banner, in sending order; the first is always the banner. */
export function pushMessagesFor(
  row: ModeRow, payload: PushPayload, receipt: string, origin: string, now: Date = new Date(),
): PushMessage[] {
  const mode = pushModeFor(row, now);
  const classic = (extra: Partial<PushPayload> = {}) => JSON.stringify({ ...payload, ...extra, r: receipt });
  if (mode === 0) return [{ body: classic() }];
  const banner: PushMessage = { body: declarativeBody(payload, origin) };
  if (mode !== 2 || !companionDue(row, payload, now)) return [banner];
  return [banner, { body: classic({ silent: true }), ttlSec: COMPANION_TTL_SEC, companion: true, topicTag: `${payload.tag}-c` }];
}

/**
 * The rule, the store and every configuration in the banner: two banners for the same store that list different
 * configurations never collapse into each other. Restock banners add the batch time to it (see `tag`); the Topic too.
 */
export function restockTag(watchId: string, storeNumber: string, partNumber: string | string[]): string {
  const parts = [...new Set(Array.isArray(partNumber) ? partNumber : [partNumber])].sort();
  return `restock-${watchId}-${storeNumber}-${parts.map(sanitizePartNumber).join("-")}`;
}

/**
 * The banner's first line. One configuration: "iPhone Duo 512GB Night Sky". Several of the same model and storage
 * that came back together: "iPhone Duo 512GB Night Sky & Star White" (11-05: a member watching both colours at
 * Apple Somerset got two banners a second apart and read only the second). Mixed: each configuration, joined.
 */
export function restockTitle(lines: AlertLine[], lang: Lang = "en"): string {
  const seen = new Set<string>();
  const items = lines.map((l) => l.item).filter((i) => { const k = i.partNumber; if (seen.has(k)) return false; seen.add(k); return true; });
  if (items.length <= 1) return configText(items[0] ?? lines[0].item, lang);
  const sameLine = items.every((i) => i.model === items[0].model && i.storage === items[0].storage);
  if (sameLine) return `${items[0].model} ${storageLabel(items[0].storage, lang)} ${items.map((i) => colorLabel(i.color, lang)).join(" & ")}`;
  return items.map((i) => configText(i, lang)).join(" + ");
}

/** `still`: the reminder for a listing that has not sold out (lib/stock/reminders.ts), said at the start of the body. */
export function restockPayload(lines: AlertLine | AlertLine[], watchId: string, now = new Date(), lang: Lang = "en", opts: { still?: boolean } = {}): PushPayload {
  const list = Array.isArray(lines) ? lines : [lines];
  const first = list[0];
  const T = notifyText(lang);
  const title = T.pushTitle(restockTitle(list, lang));
  // "Apple SoHo · New York, NY"; elsewhere "Apple Regent Street · London, UK"; in Japanese "Apple 銀座 · 東京, 日本".
  const where = whereText(first.store, lang);
  const quote = alertQuote(first, lang);
  const body = opts.still ? `${T.stillInStock} · ${T.pushBody(where, quote)}` : T.pushBody(where, quote);
  return {
    v: 1,
    kind: "restock",
    title: title.slice(0, 120),
    body: body.slice(0, 200),
    // The store's page where its country's pages are live; elsewhere the account page (never a 404).
    // In the reader's language where the store's country has that version (a Tokyo store for a Japanese reader: /ja-jp/…).
    url: COUNTRIES_WITH_PAGES.has(first.store.country ?? "us") ? localizePath(`${storePath(first.store)}?from=push`, lang) : "/account?from=push",
    tag: `${restockTag(watchId, first.store.storeNumber, list.map((l) => l.item.partNumber))}${opts.still ? "-still" : ""}-${now.getTime().toString(36)}`,
    at: now.toISOString(),
    data: { buyUrl: appleBuyUrl(first.item, first.store.country), storeNumber: first.store.storeNumber, partNumber: first.item.partNumber },
  };
}

/** "iPhone (Home Screen app)", "Android phone", "computer (Chrome)". */
export function deviceLabel(d: { platform: string; standalone: boolean; userAgent?: string | null }, lang: Lang = "en"): string {
  const D = notifyText(lang).device;
  const ua = d.userAgent ?? "";
  const browser = /Edg\//i.test(ua) ? "Edge" : /Firefox|FxiOS/i.test(ua) ? "Firefox" : /CriOS|Chrome\//i.test(ua) ? "Chrome" : /Safari\//i.test(ua) ? "Safari" : "";
  if (d.platform === "ios") return d.standalone ? D.iphoneApp : D.iphoneSafari;
  if (d.platform === "android") return d.standalone ? D.androidApp : D.android(browser);
  if (d.platform === "desktop") return D.computer(browser);
  return D.other;
}

/** Clock time the user can compare with the moment they pressed the button. */
export function formatSentAt(now: Date): string {
  const hh = String(now.getUTCHours()).padStart(2, "0");
  const mm = String(now.getUTCMinutes()).padStart(2, "0");
  const ss = String(now.getUTCSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss} UTC`;
}

export function testPayload(opts: { device?: string; now?: Date; lang?: Lang } = {}): PushPayload {
  const now = opts.now ?? new Date();
  const T = notifyText(opts.lang ?? "en");
  const device = opts.device ?? T.device.other;
  return {
    v: 1,
    kind: "test",
    title: T.testTitle,
    body: T.testBody(formatSentAt(now), device).slice(0, 200),
    url: "/account?from=push",
    tag: "test",
    at: now.toISOString(),
    data: { device },
  };
}

/** VAPID public keys travel as base64url; PushManager wants the raw 65-byte P-256 point. */
export function urlBase64ToBytes(s: string): Uint8Array {
  const padded = (s + "=".repeat((4 - (s.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const bin = typeof atob === "function" ? atob(padded) : Buffer.from(padded, "base64").toString("binary");
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
