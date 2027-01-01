"use client";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
const Setup = lazy(() => import("./Setup"));
type Overlay = { query: string; zip: string; anchor?: HTMLAnchorElement; owned: boolean };
export function SetupHost({ live = true, local = false }: { live?: boolean; local?: boolean }) {
  const path = usePathname();
  const [modal, show] = useState<Overlay>();
  const router = useRouter();
  const visible = useRef(false);
  useEffect(() => {
    function sync() {
      const query = window.location.search;
      const setup = new URLSearchParams(query).get("setup");
      visible.current = setup === "start" || setup === "resume";
      if (visible.current) show({ query, zip: "", owned: false });
      else show(undefined);
    }
    function open(e: MouseEvent) {
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[data-ps-setup]") : null;
      if (!a || e.button || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      if (visible.current) return;
      visible.current = true;
      const url = new URL(location.href);
      url.searchParams.set("setup", "resume");
      window.history.pushState({ ps5Alert: true }, "", url);
      show({ query: a.search, zip: a.dataset.storeZip || "", anchor: a, owned: true });
    }
    const tick = window.setTimeout(sync, 0);
    window.addEventListener("popstate", sync);
    document.addEventListener("click", open);
    const reload = () => {
      if (!document.hidden && !visible.current) router.refresh();
    };
    const timer = live ? window.setInterval(reload, local ? 60000 : 30000) : undefined;
    return () => {
      window.clearTimeout(tick);
      clearInterval(timer);
      document.removeEventListener("click", open);
      window.removeEventListener("popstate", sync);
    };
  }, [path, router, live, local]);
  const close = useCallback(() => {
    visible.current = false;
    show(undefined);
    if (modal?.owned) window.history.back();
    else {
      const loc = new URL(location.href);
      for (const k of ["setup", "model", "store", "shop", "plan", "method", "area"]) loc.searchParams.delete(k);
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
      <Setup query={modal.query} zip={modal.zip} close={close} />
    </Suspense>
  );
}
