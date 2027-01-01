"use client";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
const Setup = lazy(() => import("./Setup"));
// Opens the alert setup over a graphics card page: from a link carrying data-gpu-setup, or from ?setup=start and
// ?setup=resume in the address (a shared link, the way back from Stripe, a reload while a code is on its way).
type Overlay = { query: string; anchor?: HTMLAnchorElement; owned: boolean };
const seeds = ["setup", "model", "shop", "plan", "method"];
export function SetupHost({ live = true }: { live?: boolean }) {
  const path = usePathname();
  const [modal, show] = useState<Overlay>();
  const router = useRouter();
  const visible = useRef(false);
  useEffect(() => {
    function sync() {
      const query = window.location.search;
      const setup = new URLSearchParams(query).get("setup");
      visible.current = setup === "start" || setup === "resume";
      if (visible.current) show({ query, owned: false });
      else show(undefined);
    }
    function open(e: MouseEvent) {
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[data-gpu-setup]") : null;
      if (!a || e.button || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      if (visible.current) return;
      visible.current = true;
      const url = new URL(location.href);
      url.searchParams.set("setup", "resume");
      window.history.pushState({ gpuAlert: true }, "", url);
      show({ query: a.search, anchor: a, owned: true });
    }
    const tick = window.setTimeout(sync, 0);
    window.addEventListener("popstate", sync);
    document.addEventListener("click", open);
    // The page under the sheet keeps its stock fresh, and waits while the sheet is open.
    const reload = () => {
      if (!document.hidden && !visible.current) router.refresh();
    };
    const timer = live ? window.setInterval(reload, 30000) : undefined;
    return () => {
      window.clearTimeout(tick);
      clearInterval(timer);
      document.removeEventListener("click", open);
      window.removeEventListener("popstate", sync);
    };
  }, [path, router, live]);
  const close = useCallback(() => {
    visible.current = false;
    show(undefined);
    if (modal?.owned) window.history.back();
    else {
      const loc = new URL(location.href);
      for (const k of seeds) loc.searchParams.delete(k);
      history.replaceState(null, "", loc);
    }
    modal?.anchor?.focus({ preventScroll: true });
  }, [modal]);
  if (!modal) return null;
  return (
    <Suspense
      fallback={
        <div className="ps-preparing" role="status">
          <span className="spinner" /> Opening alerts…
        </div>
      }
    >
      <Setup query={modal.query} close={close} />
    </Suspense>
  );
}
