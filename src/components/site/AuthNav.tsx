"use client";
import { Suspense, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useAuth } from "@clerk/nextjs";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { useT } from "@/components/i18n/LangProvider";
import { useLiveView } from "./LiveView";
import { signedInFromCookie } from "@/lib/signInRoute";

const noSubscribe = () => () => {};

// The wizard updates native history on every choice. Read the live query inside this small boundary
// so the sign-in lightbox can resume the same step after an email code, even after a reload.
function SetupSignIn({ home, label }: { home: string; label: string }) {
  const query = useSearchParams().toString();
  const next = "/pokemon/setup" + (query ? "?" + query : "");
  return <a href={home + "?signin=1&next=" + encodeURIComponent(next)} className="btn btn-ghost btn-sm">{label}</a>;
}

/**
 * Signed in → "My alerts"; signed out → "Sign in", to the sign-in form on this country's home page, which then
 * sends a paying account to the dashboard and a new one to the alert setup (lib/signInRoute.ts). Until Clerk's
 * script has loaded (~400 KB, after the page), Clerk's own cookie says which, so the button is right at once;
 * the server render keeps the slot (invisible) so nothing shifts.
 */
export function AuthNav() {
  const { isLoaded, isSignedIn } = useAuth();
  const d = useT().chrome.auth;
  const pathname = usePathname() ?? "/";
  const { accountHref } = useLiveView();
  const guess = useSyncExternalStore(noSubscribe, () => signedInFromCookie(document.cookie), () => null);
  const signedIn = isLoaded ? Boolean(isSignedIn) : guess;
  if (signedIn === null) return <span className="btn btn-ghost btn-sm invisible" aria-hidden>{d.myAlerts}</span>;
  if (signedIn) return <Link href={accountHref} className="btn btn-ghost btn-sm">{d.myAlerts}</Link>;
  const home = "/";
  if (pathname === "/pokemon/setup") {
    return (
      <Suspense fallback={<span className="btn btn-ghost btn-sm invisible" aria-hidden>{d.signIn}</span>}>
        <SetupSignIn home={home} label={d.signIn} />
      </Suspense>
    );
  }
  // A plain link: no prefetch of the home page from every page a signed-out visitor opens.
  return <a href={`${home}?signin=1&next=${encodeURIComponent(accountHref)}`} className="btn btn-ghost btn-sm">{d.signIn}</a>;
}
