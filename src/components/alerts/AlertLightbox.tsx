"use client";

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import { openAlertLightbox, registerAlertLightbox } from "@/lib/alertLightbox";
import { clearSignInRetry, readSignInRetry } from "@/lib/signInRetry";
import { clearPendingSignIn, readPendingSignIn } from "@/lib/signInResume";
import { afterSignInPath } from "@/lib/signInRoute";
import { useT } from "@/components/i18n/LangProvider";
import { track } from "@/lib/track";
import { pendingPokemonSetup, pokemonDestination } from "@/lib/pokemon/checkoutRequest";

const PokemonSignIn = lazy(() => import("@/components/pokemon/PokemonSignIn"));
const EmailSignIn = lazy(() => import("./EmailSignIn").then(({ EmailSignIn }) => ({ default: EmailSignIn })));

// Keep direct sign-in, installed app links and code resumption independent of
// either product catalog. The authenticated dashboard resolves memberships.
export function AlertLightbox() {
  const ref = useRef<HTMLDialogElement>(null);
  const d = useT().alerts;
  const { isLoaded, isSignedIn } = useAuth();
  const [req, setReq] = useState<{ next: string; run: number } | null>(null);
  const run = useRef(0);
  const leaving = useRef(false);
  const pokemon = pokemonDestination(req?.next);
  const resume = useCallback(() => {
    if (!req || leaving.current) return;
    leaving.current = true;
    window.location.replace(req.next);
  }, [req]);

  useEffect(() => registerAlertLightbox((href) => {
    const url = new URL(href, window.location.origin);
    const next = afterSignInPath({ next: url.searchParams.get("next") || "/account?from=home", home: "/", paid: true });
    leaving.current = false;
    setReq({ next, run: ++run.current });
    if (ref.current && !ref.current.open) {
      document.documentElement.classList.add("dialog-open");
      ref.current.showModal();
    }
    track("alert_lightbox_open", { signin: 1 });
  }), []);
  useEffect(() => {
    if (req && !pokemon && isLoaded && isSignedIn) resume();
  }, [req, pokemon, isLoaded, isSignedIn, resume]);

  const reopened = useRef(false);
  useEffect(() => {
    if (reopened.current) return;
    const retry = readSignInRetry();
    if (!isLoaded && !retry) return;
    reopened.current = true;
    if (isSignedIn) { clearPendingSignIn(); clearSignInRetry(); return; }
    const p = retry ?? readPendingSignIn();
    if (p?.href && p.href !== "/ps5?setup=resume" && p.href !== "/gpu?setup=resume" && p.href !== "/gold?setup=resume" && !pendingPokemonSetup(p.href) && !ref.current?.open) openAlertLightbox(p.href);
  }, [isLoaded, isSignedIn]);

  const hide = useCallback(() => ref.current?.close(), []);
  const onClose = () => {
    document.documentElement.classList.remove("dialog-open");
    setReq(null);
    clearSignInRetry();
    clearPendingSignIn();
    const u = new URL(window.location.href);
    if (u.searchParams.get("signin") === "1" || u.hash === "#notify") {
      u.searchParams.delete("signin"); u.searchParams.delete("next"); u.hash = "";
      window.history.replaceState(null, "", u.pathname + u.search);
    }
  };
  return (
    <dialog ref={ref} className="alert-dialog sm:!w-[26rem]" aria-label={d.editor.signIn} onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) hide(); }}>
      <div className="relative px-4 pt-4 pb-6 sm:px-7 sm:pt-6 sm:pb-7">
        <button type="button" onClick={hide} aria-label={d.plan.close}
          className="absolute end-3 top-3 grid h-9 w-9 place-items-center rounded-full text-ink-2 transition hover:bg-ink/8 hover:text-ink sm:end-4 sm:top-4">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
        <Suspense fallback={<div className="grid min-h-48 place-items-center" role="status"><span className="spinner" /></div>}>
          {req && (pokemon ? <PokemonSignIn key={req.run} next={pokemon} /> :
            <div key={req.run}>
              <h2 className="display pe-10 text-2xl sm:text-3xl">{d.editor.signIn}</h2>
              <p className="mt-1 mb-5 text-sm text-ink-2">{d.editor.signInLead}</p>
              <EmailSignIn compact onSignedIn={resume} />
            </div>)}
        </Suspense>
      </div>
    </dialog>
  );
}
