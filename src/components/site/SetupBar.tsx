"use client";
/**
 * The floating "Set up alerts" button: one capsule fixed to the bottom of every public page. It keeps
 * its place while the page scrolls. It opens the setup with the page's own subject: a product page adds
 * that product, a retailer page its focus, a PS5 page whatever its own button carries. Left out where
 * the action is already on screen: the setup page, the account, the ops console and checkout.
 */
import { lazy, Suspense, type MouseEvent } from "react";
import { usePathname } from "next/navigation";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { track } from "@/lib/track";

const setup = "/pokemon/setup";
const off = /^\/(admin|checkout|account|pokemon\/(setup|sso-callback))(\/|$)/;
const pill = "btn btn-hero pointer-events-auto";
const bell = (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" />
  </svg>
);

function Cards({ href }: { href: string }) {
  return <Link href={href} className={pill} onClick={() => track("setup_bar", { to: "pokemon" })}>{bell}Set up alerts</Link>;
}
// Keep the Pokémon catalog out of the shared bundle. Only stock pages read it.
const PageLink = lazy(async () => {
  const { setupEntry } = await import("@/lib/pokemon/entry");
  return { default: function PageLink({ path }: { path: string }) { return <Cards href={setupEntry(path) ?? setup} />; } };
});

// A console page's own button knows its console and store, a graphics card page's its card, a gold page's its
// group. Pass the tap to it.
function Console({ gpu = false, gold = false }: { gpu?: boolean; gold?: boolean }) {
  function open(event: MouseEvent<HTMLAnchorElement>) {
    track("setup_bar", { to: gold ? "gold" : gpu ? "gpu" : "ps5" });
    const own = document.querySelector<HTMLAnchorElement>(gold ? "main a[data-gold-setup]" : gpu ? "main a[data-gpu-setup]" : "main a[data-ps-setup]");
    if (!own || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    own.click();
  }
  return <a href={gold ? "/gold?setup=start" : gpu ? "/gpu?setup=start" : "/ps5?setup=start"} className={pill} onClick={open}>{bell}Set up alerts</a>;
}

export function SetupBar() {
  const path = usePathname() ?? "/";
  if (off.test(path)) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-[max(env(safe-area-inset-bottom),1rem)]" data-name="setup-bar">
      {/^\/ps5(\/|$)/.test(path) ? <Console />
        : /^\/gpu(\/|$)/.test(path) ? <Console gpu />
        : /^\/gold(\/|$)/.test(path) ? <Console gold />
        : path.startsWith("/pokemon/") ? <Suspense fallback={<Cards href={setup} />}><PageLink path={path} /></Suspense>
        : <Cards href={setup} />}
    </div>
  );
}
