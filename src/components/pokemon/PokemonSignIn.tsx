"use client";
import { useAuth } from "@clerk/nextjs";
import { useEffect, useRef, useCallback } from "react";
import { EmailSignIn } from "@/components/alerts/EmailSignIn";
import { byId } from "@/lib/pokemon/catalog";
import { setupState } from "@/lib/pokemon/setup";
import { enabledRetailers } from "@/lib/pokemon/retailerFilter";
import { pokemonDestination } from "@/lib/pokemon/checkoutRequest";
import { track } from "@/lib/track";
import { SocialSignIn } from "./SocialSignIn";

// The same email-code form handles registration and returning accounts.
// On its own it only opens the plan picker or the member editor. Inside setup,
// where the plan was picked first, the setup flow decides what a verified address opens.
export default function PokemonSignIn({ next, onAuthenticated, onAttempt }: { next: string; onAttempt?: () => void; onAuthenticated?: () => Promise<void> | void }) {
  const { isLoaded, isSignedIn } = useAuth();
  const verifying = useRef(false);
  const leaving = useRef(false);
  const target = pokemonDestination(next) ?? "/account/pokemon";
  const url = new URL(target, "https://restockwire.com");
  const draft = setupState(Object.fromEntries(url.searchParams));
  const inline = !!onAuthenticated;
  const stores = enabledRetailers(draft.ids, draft.excludedRetailers).length;
  const n = draft.ids.length;
  const targetRef = useRef(target);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const resume = useCallback(() => {
    if (leaving.current || !active.current) return;
    leaving.current = true;
    if (onAuthenticated) return onAuthenticated();
    window.location.replace(targetRef.current);
  }, [onAuthenticated]);
  useEffect(() => {
    if (isLoaded && isSignedIn && !verifying.current) resume();
  }, [isLoaded, isSignedIn, resume]);
  useEffect(() => { track("pokemon_signin_open", { setup: inline }); }, [inline]);
  if (isSignedIn) return <div role="status" className="flex min-h-44 items-center justify-center gap-2"><span className="spinner" />Continuing…</div>;
  return (
    <div className="space-y-4 pt-1 sm:pt-0">
      {!inline && <div className="pe-8">
        <p className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4" aria-hidden="true">
            <rect x="7" y="4" width="13" height="17" rx="2.5" /><path d="M4 17 2 5q-.3-2 2-2l9-2m-3 7h7m-7 4h5"/>
          </svg>
          Pokémon alerts
        </p>
        <h2 className="display text-2xl tracking-tight">Sign in or join</h2>
        <p className="mt-1 text-sm text-ink-2">We’ll email you a 6-digit code.</p>
      </div>}
      {!inline && n > 0 && (
        <div className="rounded-2xl bg-[var(--fill-1)] px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold">{n} {n === 1 ? "product" : "products"} · {stores} {stores === 1 ? "retailer" : "retailers"}</p>
          </div>
          {n === 1 ? (
            <p className="mt-1 text-xs leading-5 text-ink-2">{byId.get(draft.ids[0])?.title}</p>
          ) : (
            <details className="mt-1 text-xs leading-5 text-ink-2">
              <summary className="cursor-pointer py-1">{byId.get(draft.ids[0])?.title} +{n - 1} more</summary>
              <ul className="divide-y divide-line">{draft.ids.slice(1).map(id => <li key={id} className="py-2">{byId.get(id)?.title}</li>)}</ul>
            </details>
          )}
        </div>
      )}
      <EmailSignIn
        compact pokemon cta="Send code" onAttempt={onAttempt}
        carry={inline ? () => ({ href: target }) : undefined}
        onVerifying={() => { verifying.current = true; }}
        onSignedIn={resume}
        alternatives={inline ? undefined : <SocialSignIn next={target} />}
      />
    </div>
  );
}
