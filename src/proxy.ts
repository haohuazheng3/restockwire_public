import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { adminTokenFrom, verifyAdminToken } from "@/lib/admin/session";
import { gone, oldLoginHome, retiredPath } from "@/lib/publicSurface";
import { APP_LOCALE_HEADER, LANG_COOKIE, LOCALE_HEADER, isAppPath, localeFromSegment, nativeLocale } from "@/lib/i18n/locales";

const isProtected = createRouteMatcher(["/account", "/account/(.*)", "/checkout/success", "/checkout/success/(.*)", "/phone-alerts"]);
const isAdmin = createRouteMatcher(["/admin", "/admin/(.*)", "/api/admin/(.*)"]);
const isAdminPublic = createRouteMatcher(["/admin/login", "/api/admin/login", "/api/admin/logout"]);

/**
 * Clerk session handling for every non-static route. Admin routes need the password session
 * cookie (or a whitelisted Clerk email); otherwise pages go to /admin/login and APIs get 401.
 * Internal .md files never exist as routes (404 by Next).
 */
const withClerk = clerkMiddleware(async (auth, req) => {
  // Languages (docs/i18n.md §6): a native tree (/ja-jp/…) is its language, an app page the person's (cookie),
  // everything else English. The root layout reads the result for <html lang>, the header and the footer.
  const seg = req.nextUrl.pathname.split("/")[1];
  // The Home Screen app starts at /account?lang=ja-jp (manifest): its first launch has no cookie of its own yet.
  const signin = req.nextUrl.pathname === "/" && req.nextUrl.searchParams.get("signin") === "1";
  const memberView = signin || isAppPath(req.nextUrl.pathname);
  const asked = memberView ? req.nextUrl.searchParams.get("lang") : null;
  const native = nativeLocale(seg) ?? (asked && !req.cookies.get(LANG_COOKIE) ? nativeLocale(asked) : undefined);
  const person = native ?? nativeLocale(req.cookies.get(LANG_COOKIE)?.value);
  const page = nativeLocale(seg) ?? (memberView ? person : undefined) ?? localeFromSegment(seg);
  const withLang = (res: NextResponse) => {
    // Opening a page in a language makes it the person's language for the app pages (and their sign-in).
    if (native && req.cookies.get(LANG_COOKIE)?.value !== native.id) res.cookies.set(LANG_COOKIE, native.id, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
    return res;
  };
  const langHeaders = (h = new Headers(req.headers)) => {
    h.set(LOCALE_HEADER, page?.id || "en");
    h.set(APP_LOCALE_HEADER, person?.id ?? "en");
    return h;
  };
  if (isAdmin(req) && !isAdminPublic(req)) {
    const ok = await verifyAdminToken(adminTokenFrom(req), process.env.ADMIN_SESSION_SECRET ?? "");
    if (!ok) {
      const { userId, sessionClaims } = await auth();
      const email = String((sessionClaims as { email?: string } | null)?.email ?? "").toLowerCase();
      const admins = (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
      const clerkOk = Boolean(userId) && (email ? admins.includes(email) : true); // no email claim → the page re-checks via currentUser()
      if (!clerkOk) {
        if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
        return NextResponse.redirect(new URL(`/admin/login?next=${encodeURIComponent(req.nextUrl.pathname)}`, req.url));
      }
    }
    // The layout reads this to build the login redirect / active tab.
    const h = langHeaders();
    h.set("x-pathname", req.nextUrl.pathname);
    return NextResponse.next({ request: { headers: h } });
  }
  if (isProtected(req)) {
    const path = req.nextUrl.pathname;
    const back = path.startsWith("/checkout/success") ? "/account" : path +
      (path === "/account/pokemon" || path === "/account/ps5" || path === "/account/gpu" || path === "/account/gold" || (path === "/account" && req.nextUrl.searchParams.has("from")) ? req.nextUrl.search : "");
    const login = new URL(`/?signin=1&next=${encodeURIComponent(back)}`, req.url);
    if (person) login.searchParams.set("lang", person.id);
    await auth.protect({ unauthenticatedUrl: login.toString() });
  }
  if (req.nextUrl.pathname.startsWith("/api/")) return;
  return withLang(NextResponse.next({ request: { headers: langHeaders() } }));
});

/*
 * FlowGlance AEO beacon — keep it when editing this file.
 * AI crawlers (GPTBot, ClaudeBot, PerplexityBot…) never run JavaScript, so the fw.js snippet cannot
 * see them. When one requests a page, the hit is posted to FlowGlance after the response is on its
 * way, and a failed post is dropped. People never trigger this: the last two `config.matcher`
 * entries fire only on those user agents or on a signed agent's `signature-agent` header, and a
 * crawler on a path this file did not handle before is reported and passed straight through.
 */
const FW_SITE_KEY = process.env.NEXT_PUBLIC_FLOWGLANCE_KEY;
const FW_AI_CRAWLER = /ChatGPT-User|OAI-SearchBot|OAI-AdsBot|GPTBot|Claude-User|Claude-SearchBot|ClaudeBot|anthropic-ai|Perplexity-User|PerplexityBot|MistralAI-User|meta-externalfetcher|meta-externalagent|Meta-ExternalFetcher|Meta-ExternalAgent|FacebookBot|Google-NotebookLM|Google-CloudVertexBot|DuckAssistBot|Applebot\/|YouBot|Amazonbot|CCBot|Bytespider|cohere-ai|cohere-training-data-crawler|AI2Bot|Diffbot|PanguBot|Timpibot|omgili/i;
const FW_BEACON_HEADERS = ["host", "signature-agent", "signature-input", "signature", "sec-fetch-dest", "sec-purpose", "next-router-prefetch", "rsc"];
const FW_NOT_A_PAGE = /^\/(?:api|_next|_vercel)(?:\/|$)|\.(?:js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|otf|mp4|webm)$/i;
// The paths this file handled before the beacon was added (its own matcher entries).
const FW_OWN_SCOPE = /^\/(?!_next|[^?]*\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest|txt|xml|mjs))|^\/(?:api|trpc)|^\/(?:[^/]+\/)?(?:in-stock|apple-stores)(?:\/|$)/;

/** True for an AI crawler or a signed agent. Reports the page it asked for; never throws, never waits. */
function reportAiCrawler(req: NextRequest, event: NextFetchEvent): boolean {
  const ua = req.headers.get("user-agent") ?? "";
  if (!FW_AI_CRAWLER.test(ua) && !req.headers.has("signature-agent")) return false;
  const path = req.nextUrl.pathname;
  if (!FW_SITE_KEY || FW_NOT_A_PAGE.test(path)) return true;
  try {
    const h: Record<string, string> = {};
    for (const name of FW_BEACON_HEADERS) {
      const value = req.headers.get(name);
      if (value) h[name] = value;
    }
    event.waitUntil(
      fetch("https://flowglance.com/api/crawl", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          k: FW_SITE_KEY,
          p: path,
          ua,
          ip: req.headers.get("cf-connecting-ip") ?? req.headers.get("true-client-ip") ?? req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim(),
          h,
        }),
      }).catch(() => {}),
    );
  } catch {
    // reporting must never affect the response
  }
  return true;
}

export default function proxy(req: NextRequest, event: NextFetchEvent) {
  const { pathname: path, searchParams } = req.nextUrl;
  // Previously delivered notifications can still open the private pickup card.
  if (searchParams.get("from") === "push" && /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?apple-stores\/[^/]+\/[^/]+\/[^/]+$/i.test(path)) {
    const dest = new URL("/account", req.url);
    dest.searchParams.set("from", "push");
    dest.searchParams.set("pickup", path);
    const loc = nativeLocale(path.split("/")[1]);
    if (loc) dest.searchParams.set("lang", loc.id);
    return NextResponse.redirect(dest, { status: 307, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
  }
  if (oldLoginHome(path, searchParams)) {
    const url = req.nextUrl.clone();
    url.pathname = "/";
    const loc = nativeLocale(path.slice(1));
    if (loc) url.searchParams.set("lang", loc.id);
    return NextResponse.redirect(url, 307);
  }
  if (retiredPath(path)) return gone(path.startsWith("/api/"), req.method === "HEAD");
  // Fixed public responses need no session and must never attach a cookie.
  if (path === "/api/ps5/live" || path === "/api/ps5/search" || path === "/api/gpu/live" || path === "/api/gpu/search" || path === "/api/gold/live" || path === "/api/gold/search" || path === "/api/pokemon/live" || path === "/api/pokemon/changes") return NextResponse.next();
  if (reportAiCrawler(req, event) && !FW_OWN_SCOPE.test(req.nextUrl.pathname)) return NextResponse.next();
  return withClerk(req, event);
}

export const config = {
  matcher: ["/sitemap-wide.xml", "/sitemap-wide/:path*", "/timing-evidence/:path*", "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest|txt|xml|mjs)).*)", "/(api|trpc)(.*)", "/in-stock/:path*", "/apple-stores/:path*", "/:cc/in-stock/:path*", "/:cc/apple-stores/:path*", { source: "/((?!_next/|_vercel/|api/|.*\\.(?:js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|otf|mp4|webm)$).*)", has: [{ type: "header", key: "user-agent", value: ".*(ChatGPT-User|OAI-SearchBot|OAI-AdsBot|GPTBot|Claude-User|Claude-SearchBot|ClaudeBot|anthropic-ai|Perplexity-User|PerplexityBot|MistralAI-User|meta-externalfetcher|meta-externalagent|Meta-ExternalFetcher|Meta-ExternalAgent|FacebookBot|Google-NotebookLM|Google-CloudVertexBot|DuckAssistBot|Applebot/|YouBot|Amazonbot|CCBot|Bytespider|cohere-ai|cohere-training-data-crawler|AI2Bot|Diffbot|PanguBot|Timpibot|omgili).*" }] }, { source: "/((?!_next/|_vercel/|api/|.*\\.(?:js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|otf|mp4|webm)$).*)", has: [{ type: "header", key: "signature-agent" }] }],
};
