/**
 * Sign-in and store-picker behaviour fixed on 2026-11-27, from what readers actually ran into:
 *
 *  1. Clerk's UI bundle rode along on every page although sign-in is our own form. A browser that missed that one
 *     script (an app waking before the network, a blocker) had no Clerk at all on the page. ClerkProvider now says
 *     prefetchUI={false}.
 *  2. A reader whose mail runs a minute late asks for a code again and again, each time typing the one the newest
 *     request just cancelled. From the second code on the form names the code that counts, and Clerk's answer is
 *     tracked (signin_error) so an unfinished sign-in is no longer a guess.
 *  3. Near me on the wrong country's list can only answer with stores across a border. The picker now offers the
 *     stores of the country the reader is in.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { CDICTS } from "@/lib/i18n/cdict/all";
import { ALL_CODES, COUNTRIES } from "@/lib/apple/countries";
import { alertHref } from "@/lib/seo/enrich";

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
});

describe("Clerk without its UI bundle", () => {
  it("the provider does not load it", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    expect(layout).toContain("prefetchUI={false}");
    expect(layout).not.toContain("appearance="); // styling for components that are never mounted
  });

  it("and nothing in the site needs it: no Clerk component, no Clerk modal", () => {
    // With prefetchUI={false} these would have nothing to draw with. Whoever adds one takes the flag out first.
    const needsUi = /<(SignIn|SignUp|UserButton|UserProfile|SignInButton|SignUpButton|OrganizationSwitcher|OrganizationProfile|CreateOrganization|PricingTable|Waitlist|GoogleOneTap|UserAvatar)\b|\b(openSignIn|openSignUp|openUserProfile|mountSignIn|mountSignUp|mountUserButton|redirectToSignIn)\b/;
    const hits = files("src").filter((p) => needsUi.test(readFileSync(p, "utf8")));
    expect(hits).toEqual([]);
    // The one name that looks like Clerk's is our own button around clerk.signOut().
    expect(readFileSync("src/app/account/page.tsx", "utf8")).toMatch(/import \{ SignOutButton \} from "@\/components\/account\/SignOutButton"/);
  });

  it("the code field keeps the element Clerk draws its bot check in", () => {
    expect(readFileSync("src/components/alerts/EmailSignIn.tsx", "utf8")).toContain('<div id="clerk-captcha"');
  });
});

describe("a second code voids the first", () => {
  const src = readFileSync("src/components/alerts/EmailSignIn.tsx", "utf8");

  it("the form counts the codes asked for by address, across its own remounts", () => {
    expect(src).toContain("const SENT = new Map<string, number>();"); // module scope: Back and Next mount the form again
    expect(src).toContain("const n = (SENT.get(addr) ?? 0) + 1;");
    expect(src).toContain('track("code_sent", { n });');
    // A sign-in picked up after a reload has had at least one code.
    expect(src).toContain("setSent(Math.max(1, SENT.get(p.email) ?? 0));");
    expect(src).toContain("SENT.delete(email.trim().toLowerCase());");
  });

  it("and says which code works from the second one on, not before", () => {
    expect(src).toContain("{mode && sent > 1 && <p className=\"mt-1 text-xs font-medium text-warn\">{d.newestCode}</p>}");
  });

  it("what Clerk answered is tracked for both steps", () => {
    expect(src).toContain('track("signin_error", { stage: "send", code: clerkCode(e) ?? "other" });');
    expect(src).toContain('track("signin_error", { stage: "verify", code: clerkCode(e) ?? "other", mode, sent });');
  });

  it("every language has the line", () => {
    for (const [lang, d] of Object.entries(CDICTS)) {
      expect(d.alerts.signIn.newestCode.length, lang).toBeGreaterThan(10);
      if (lang !== "en") expect(d.alerts.signIn.newestCode, lang).not.toBe(CDICTS.en.alerts.signIn.newestCode);
    }
  });
});

describe("the visitor is in another country this site covers", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  it("the country header's code becomes ours, or nothing", async () => {
    const { countryOfIso } = await import("@/components/alerts/StorePicker");
    expect(countryOfIso("CA")).toBe("ca");
    expect(countryOfIso("ca")).toBe("ca");
    expect(countryOfIso("GB")).toBe("uk");
    expect(countryOfIso("US")).toBe("us");
    expect(countryOfIso("BR")).toBeNull(); // no stores tracked there
    expect(countryOfIso("")).toBeNull();
    expect(countryOfIso(null)).toBeNull();
    for (const cc of ALL_CODES) expect(countryOfIso(COUNTRIES[cc].iso), cc).toBe(cc);
  });

  it("its alert setup is the link every page already writes", async () => {
    const { elsewhereHref } = await import("@/components/alerts/StorePicker");
    for (const cc of ALL_CODES) expect(elsewhereHref(cc), cc).toBe(alertHref({ country: cc }));
    expect(elsewhereHref("ca")).toBe("/ca?model=duo#notify");
    expect(elsewhereHref("us")).toBe("/?model=duo#notify");
  });

  it("asked once per page, and a lookup that fails offers nothing", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ consentRequired: false, country: "CA" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const a = await import("@/components/alerts/StorePicker");
    expect(await a.visitorCountry()).toBe("ca");
    expect(await a.visitorCountry()).toBe("ca");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/geo");

    vi.resetModules();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Load failed"); }));
    const b = await import("@/components/alerts/StorePicker");
    expect(await b.visitorCountry()).toBeNull();

    vi.resetModules();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ consentRequired: true, country: null }), { status: 200 })));
    const c = await import("@/components/alerts/StorePicker");
    expect(await c.visitorCountry()).toBeNull();
  });

  it("the picker offers it: a switch on the dashboard, a link elsewhere, never while a place is being typed", () => {
    const src = readFileSync("src/components/alerts/StorePicker.tsx", "utf8");
    expect(src).toContain("const elsewhere = home && home !== active ? home : null;");
    expect(src).toContain("{elsewhere && !q.trim() && (");
    expect(src).toContain('onClick={() => { setPicked(elsewhere); setQ(""); setState(""); }}');
    expect(src).toContain("href={elsewhereHref(elsewhere)}");
  });

  it("every language has the line, with the country in it", () => {
    for (const [lang, d] of Object.entries(CDICTS)) {
      expect(d.alerts.picker.elsewhere, lang).toMatch(lang === "en" ? /\{inCountry\}/ : /\{country\}/);
    }
    // English uses the form that carries the article: "in the UK", "in the Netherlands".
    expect(COUNTRIES.uk.inName).toBe("in the UK");
  });
});
