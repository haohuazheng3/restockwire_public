"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { usePathname } from "next/navigation";
import { clearVerificationDraft, readVerificationDraft } from "@/lib/pokemon/verificationDraft";
import { pendingPokemonSetup } from "@/lib/pokemon/checkoutRequest";
import { clearPendingSignIn, readPendingSignIn } from "@/lib/signInResume";
import type { SetupAccess, SetupState } from "@/lib/pokemon/setup";
import type { SetupPanel } from "./SetupPanel";

type Visit = {
  id: string;
  page: string;
  href: string;
  opener: HTMLAnchorElement | null;
  scroll: number;
  pushed: boolean;
  entryKey?: string;
  draft?: SetupState;
};
type Ready = { Panel: typeof SetupPanel; access: SetupAccess };

// Next can replace history.state on a background stock refresh. The slot
// key stays the same even then, so closing still removes just our entry.
function entryKey() {
  return (window as Window & { navigation?: { currentEntry?: { key: string } } }).navigation?.currentEntry?.key;
}

function isCurrent(visit: Visit) {
  return visit.page === location.href && (visit.entryKey
    ? entryKey() === visit.entryKey
    : history.state?.pokemonSetup === visit.id);
}

export function PokemonSetupLightbox() {
  const pathname = usePathname();
  return <SetupHost key={pathname} />;
}

function forgetVerification(visit?: Visit | null) {
  // Back/Forward can reopen a previous dialog from memory. Keep the cart
  // editable but discard a private ZIP on an explicit exit.
  if (visit?.draft?.nearby) visit.draft = { ...visit.draft, nearby: null, local: true, step: 2 };
  clearVerificationDraft();
  if (pendingPokemonSetup(readPendingSignIn()?.href)) clearPendingSignIn();
}

function SetupHost() {
  const last = useRef<Visit | null>(null);
  const [visit, setVisit] = useState<Visit | null>(null);

  useEffect(() => {
    if (typeof HTMLDialogElement === "undefined" || !HTMLDialogElement.prototype.showModal ||
        /^\/(admin|checkout|pokemon\/(setup|sso-callback))(\/|$)/.test(location.pathname)) return;

    function clicked(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const a = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(a instanceof HTMLAnchorElement) || a.origin !== location.origin || a.pathname !== "/pokemon/setup" ||
          a.hasAttribute("download") || (a.target && a.target !== "_self") || a.closest(".pokemon-setup-dialog")) return;
      // Let search close and existing analytics observe the click.
      event.preventDefault();
      open(a.pathname + a.search, a);
    }
    function open(href: string, opener: HTMLAnchorElement | null, restored?: SetupState) {
      const previous = last.current;
      const current: Visit = {
        id: String(performance.now()), href, page: location.href, opener, scroll: window.scrollY,
        pushed: false,
        draft: restored ?? (previous?.page === location.href && previous.href === href ? previous.draft : undefined),
      };
      // No selections or account data in the landing URL. One Back closes
      // the entire dialog regardless of how many steps have been visited.
      try {
        if (!opener && history.state?.pokemonSetup) history.replaceState({ pokemonSetup: current.id }, "");
        else history.pushState({ pokemonSetup: current.id }, "");
        current.pushed = true;
        current.entryKey = entryKey();
      } catch { /* native close still works */ }
      last.current = current;
      setVisit(current);
    }

    function navigate() {
      const v = last.current;
      if (!v) return;
      const current = isCurrent(v);
      if (!current) forgetVerification(v);
      setVisit(current ? v : null);
    }

    // A mobile browser can discard this tab while the user checks email.
    // Restore the same third step without requesting a second code.
    const resume = window.setTimeout(() => {
      const pending = pendingPokemonSetup(readPendingSignIn()?.href);
      const marked = !!history.state?.pokemonSetup;
      const reloaded = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type === "reload";
      const restored = (marked || reloaded) ? readVerificationDraft(true) :
        pending ? readVerificationDraft(true, pending) : undefined;
      const href = restored?.href ?? (location.pathname.startsWith("/pokemon") || marked ? pending : undefined);
      if (href && !last.current && !document.querySelector("dialog[open]")) open(href, null, restored?.state);
    }, 0);
    document.addEventListener("click", clicked, true);
    window.addEventListener("popstate", navigate);
    return () => {
      clearTimeout(resume);
      document.removeEventListener("click", clicked, true);
      window.removeEventListener("popstate", navigate);
      last.current = null;
    };
  }, []);

  if (!visit) return null;
  function dismiss(v: Visit) {
    forgetVerification(last.current);
    setVisit(null);
    // On older browsers a traversal closes the dialog through navigate()
    // above. While a modal is open the background cannot initiate navigation.
    if (v.pushed && (isCurrent(v) || (!v.entryKey && location.href === v.page))) history.back();
  }
  function remember(draft: SetupState) {
    if (last.current && last.current.id === visit?.id) last.current = { ...last.current, draft };
  }
  return <SetupDialog key={visit.id} visit={visit} remember={remember} close={() => dismiss(visit)} />;
}

function SetupDialog({ visit, remember, close }: { visit: Visit; remember: (draft: SetupState) => void; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const drag = useRef<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState<Ready | null>(null);
  const [failed, setFailed] = useState(false);
  const [afterLogin, setAfterLogin] = useState(false);
  const [draft, setDraft] = useState<SetupState>();

  useLayoutEffect(() => {
    const dialog = ref.current!;
    const root = document.documentElement;
    root.classList.add("pokemon-setup-open");
    dialog.showModal();
    dialog.querySelector<HTMLElement>(".pokemon-dialog-head h2")?.focus({ preventScroll: true });
    const viewport = window.visualViewport;
    function resize() {
      if (!viewport || viewport.scale !== 1) return;
      // Phone keyboards can shrink the visual viewport without changing dvh.
      const keyboard = window.innerHeight - viewport.height > 110;
      dialog.toggleAttribute("data-keyboard", keyboard);
      dialog.style.setProperty("--setup-height", viewport.height + "px");
      dialog.style.setProperty("--setup-bottom", Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) + "px");
      if (keyboard && document.activeElement instanceof HTMLInputElement && dialog.contains(document.activeElement)) {
        document.activeElement.scrollIntoView({ block: "nearest" });
      }
    }
    resize();
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    return () => {
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
      dialog.close();
      root.classList.remove("pokemon-setup-open");
      if (location.href === visit.page) {
        if (visit.opener?.isConnected && !visit.opener.closest("dialog")) visit.opener.focus({ preventScroll: true });
        window.scrollTo({ top: visit.scroll, behavior: "instant" });
      }
    };
  }, [visit]);

  useLayoutEffect(() => {
    // Restore focus when account loading replaces the active step.
    if (ready || failed) {
      const dialog = ref.current!;
      if (!dialog.contains(document.activeElement)) {
        const heading = dialog.querySelector<HTMLElement>(".pokemon-dialog-head h2");
        heading?.focus({ preventScroll: true });
      }
    }
  }, [ready, failed]);

  useEffect(() => {
    const ctrl = new AbortController();
    let active = true;
    const timer = window.setTimeout(() => {
      // Also cover a stalled JavaScript download after the API has returned.
      active = false;
      ctrl.abort();
      setFailed(true);
    }, 12_000);
    Promise.all([
      import("./SetupPanel"),
      fetch("/api/pokemon/setup", { cache: "no-store", signal: ctrl.signal }).then(async (response) => {
        if (!response.ok) throw new Error("Setup unavailable");
        const data: SetupAccess = await response.json();
        if (data?.account === undefined || (afterLogin && !data.account)) throw new Error("Setup unavailable");
        return data;
      }),
    ]).then(([{ SetupPanel }, access]) => {
      if (!active) return;
      setReady({ Panel: SetupPanel, access });
    }).catch(() => {
      if (active) {
        ctrl.abort();
        setFailed(true);
      }
    }).finally(() => clearTimeout(timer));
    return () => {
      active = false;
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [attempt, afterLogin]);

  function reload(authenticated = false) {
    setReady(null);
    setFailed(false);
    setAfterLogin(authenticated);
    setAttempt((i) => i + 1);
  }

  function finishDrag(e: PointerEvent) {
    const start = drag.current;
    drag.current = null;
    if (ref.current) ref.current.style.translate = "";
    if (start !== null && e.type === "pointerup" && e.clientY - start > 84) close();
  }

  const Panel = ready?.Panel;
  const member = ready?.access.account?.subscribed;
  return (
    <dialog ref={ref} lang="en" dir="ltr" className="alert-dialog pokemon-setup-dialog"
      data-compact={failed || undefined}
      aria-label={member ? "My Pokémon alerts" : "Set up Pokémon alerts"}
      onCancel={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); close(); } }}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="flex min-h-0 flex-1 flex-col">
        <div
          className="pokemon-grip flex h-5 shrink-0 touch-none items-center justify-center sm:hidden"
          aria-hidden="true"
          onPointerDown={(e) => {
            if (!e.isPrimary) return;
            drag.current = e.clientY;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (drag.current !== null && ref.current && e.isPrimary)
              ref.current.style.translate = "0 " + Math.max(0, e.clientY - drag.current) + "px";
          }}
          onPointerUp={finishDrag} onPointerCancel={finishDrag}
        >
          <span className="h-1 w-9 rounded-full bg-ink/20" />
        </div>
        <div className="pokemon-dialog-head flex shrink-0 items-center justify-between gap-1 px-4 pb-2 sm:px-7 sm:pt-5 sm:pb-3">
          <h2 tabIndex={-1} className="display text-[1.35rem] outline-none min-[360px]:text-2xl sm:text-3xl">{member ? "My Pokémon alerts" : "Set up Pokémon alerts"}</h2>
          <button type="button" onClick={close} aria-label="Close" className="-me-2 grid size-11 shrink-0 place-items-center rounded-full text-ink-2 transition hover:bg-ink/8 hover:text-ink">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        {failed ? (
          <div role="alert" className="space-y-4 overflow-y-auto px-4 pb-6 sm:px-7">
            <p className="text-sm text-ink-2">Couldn’t load your alerts.</p>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary" type="button" onClick={() => reload(afterLogin)}>Try again</button>
              <a className="btn btn-ghost" href={visit.href}>Open full page</a>
            </div>
          </div>
        ) : Panel && ready ? (
          <Panel
            href={visit.href}
            access={ready.access}
            previous={draft ?? (!ready.access.account ? visit.draft : undefined)}
            onChange={(value) => {
              setDraft(value);
              if (!ready.access.account) remember(value);
            }}
            reload={reload}
            close={close}
          />
        ) : (
          <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-ink-2" role="status">
            <span className="spinner" aria-hidden /> Loading alerts…
          </div>
        )}
      </div>
    </dialog>
  );
}
