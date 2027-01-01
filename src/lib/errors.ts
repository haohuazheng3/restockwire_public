import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, hasDatabase, schema } from "./db";

/**
 * Error inbox: every failure the site or poller hits is grouped by fingerprint and counted,
 * so the admin dashboard shows "what is broken, how often, since when" instead of raw logs.
 */
export async function recordError(
  source: "web" | "poller" | "worker",
  message: string,
  sample?: Record<string, unknown>,
): Promise<void> {
  try {
    console.error(`[${source}] ${message}`, sample ? JSON.stringify(sample).slice(0, 2000) : "");
    // `next build` prerenders with the production environment from a CI runner. What fails there (a page's query
    // waiting past the pool's connect timeout) is the build's, not the live site's: it stays in the build log. In the
    // inbox it turned ShelfSpring's health red at every deploy (11-16, 11-17) and failed the deploy's own health check.
    // Same rule as instrumentation's onRequestError.
    if (!hasDatabase() || process.env.NEXT_PHASE === "phase-production-build") return;
    const normalized = errorFingerprintText(message);
    const fingerprint = createHash("sha1").update(`${source}:${normalized}`).digest("hex").slice(0, 24);
    await db()
      .insert(schema.errorGroups)
      .values({ fingerprint, source, message: message.slice(0, 1000), sample: sample ?? null, count: 1 })
      .onConflictDoUpdate({
        target: schema.errorGroups.fingerprint,
        set: {
          count: sql`${schema.errorGroups.count} + 1`,
          lastSeenAt: new Date(),
          sample: sample ?? null,
          resolvedAt: null,
        },
      });
  } catch (e) {
    console.error("[errors] failed to record error", e);
  }
}

/**
 * The text an error group is keyed on. Numbers become "#", and IP addresses become "<ip>" first:
 * poller messages carry a random IPv6 source address per request, and hex groups survive the digit
 * pass, so one network blip on 2026-11-05 (≈130 requests) opened ≈130 separate error groups.
 */
export function errorFingerprintText(message: string): string {
  return message
    .replace(/(?<![\w:])[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}(?::\d+)?(?![\w:])/gi, "<ip>")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "<ip>")
    .replace(/\d+/g, "#")
    .slice(0, 300);
}

/**
 * Browser reports that say nothing about this site. The error inbox fails /api/health while a group is open and the
 * probe then mails the owner, so these must not open groups at all (2026-11-08: one visitor's Brave Wallet opened
 * five groups during checkout and the site read "down" for two hours):
 *  • "Script error." — the browser hides the message and stack of a script from another origin (extensions, wallet
 *    injections). The reporter wraps it in a new Error, so its only frame is the reporter itself.
 *  • wallet / extension globals (window.ethereum, solana, phantom…) that an injected script failed to set up.
 *  • a bare network loss with no frame of our own: Safari's "Load failed", Chrome's "Failed to fetch", Firefox's
 *    "NetworkError…" — the connection dropped or the page was left mid-request. With a frame of ours it is kept.
 *  • "ResizeObserver loop completed with undelivered notifications." / "ResizeObserver loop limit exceeded" — the
 *    browser's notice about its own layout pass; no code of ours failed.
 *  • React's DOM calls failing with "NotFoundError: Failed to execute 'insertBefore'/'removeChild' on 'Node': … not
 *    a child of this node" — a page translator (Chrome / Google Translate) or an extension rewrote the text nodes
 *    React owns. The frames are ours (React in /_next/) but the cause is the browser: 2026-11-13 one Japanese
 *    visitor on /jp opened four groups (19 hits) within an hour and the probe mailed the owner.
 */
export function isBrowserNoise(name: string, message: string, stack: string): boolean {
  const m = message.trim();
  if (/^Script error\.?$/i.test(m)) return true;
  // Nothing on this site is called ethereum/solana/…: any report naming them is a wallet extension talking to itself.
  if (/\b(ethereum|solana|phantom|keplr|tronWeb|BinanceChain|MetaMask|coinbaseWallet)\b/i.test(m)) return true;
  // Firefox for iOS injects its own scripts (window.__firefox__.reader, .refresh_youtube_quality_…) into every page;
  // when they run before the browser set the object up they throw from "global code" (2026-11-10: 3 groups at once).
  if (/__firefox__/.test(m)) return true;
  // The browser's own notice that a ResizeObserver callback changed the layout again within the same frame: it
  // reaches window.onerror as a bare message, nothing is broken and the page carries on. 2026-11-27: one visitor
  // walking three store pages opened three groups and /api/health read "not ok" for a day.
  if (/^ResizeObserver loop (completed with undelivered notifications|limit exceeded)\.?$/i.test(m)) return true;
  if (/NotFoundError/i.test(name + " " + m) && /(insertBefore|removeChild)' on 'Node'.*not a child of this node/i.test(m)) return true;
  // Microsoft's link scanner (Outlook Safe Links / Bing preview, a CefSharp headless browser) calls back into its own
  // host object and rejects with this exact text when the page has none; no code here has such a method. 2026-12-23:
  // one scan of a Pokémon page opened a group with 10 hits within a second and /api/health read "not ok".
  if (/^Object Not Found Matching Id:\d+, MethodName:\w+, ParamCount:\d+$/.test(m)) return true;
  const ownFrame = stack.split("\n").some((l) => /restockwire\.com|\/_next\//.test(l) && !/global code@/.test(l));
  if (!ownFrame && /^TypeError$/i.test(name) && /^(Load failed|Failed to fetch|NetworkError when attempting to fetch resource\.?|The network connection was lost\.?|cancelled|The request timed out\.?)$/i.test(m)) return true;
  return false;
}

/**
 * Reports sent by crawlers' headless browsers (facebookexternalhit / meta-webindexer, Googlebot, Bingbot …) are dropped
 * by the client error route: a crawler that fetched an old page after a deploy asks for a chunk that is gone, and no
 * visitor was on that page (2026-12-23: meta-webindexer ChunkLoadError opened a group, /api/health "not ok").
 */
export function isCrawlerUa(ua: string | null | undefined): boolean {
  return !!ua && /\b(bot|crawler|spider|webindexer|facebookexternalhit|headlesschrome|lighthouse)\b|bot\//i.test(ua);
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) {
    // Drizzle wraps driver errors as "Failed query: <sql>"; the reason lives in .cause — put it first.
    const cause = (e as { cause?: unknown }).cause;
    if (cause instanceof Error && cause.message && !e.message.includes(cause.message)) {
      const head = e.message.startsWith("Failed query:") ? "Failed query" : e.message;
      return `${head}: ${cause.message}${e.message.startsWith("Failed query:") ? ` — ${e.message.slice(14, 160)}` : ""}`;
    }
    return e.message;
  }
  return typeof e === "string" ? e : JSON.stringify(e);
}
