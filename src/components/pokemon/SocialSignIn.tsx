"use client";

import { useEffect, useState } from "react";
import { useClerk, useSignIn } from "@clerk/nextjs";
import { availableProviders, endSocialLogin, socialNames, startSocialLogin, type PokemonProvider } from "@/lib/pokemon/social";
import { track } from "@/lib/track";

function ProviderIcon({ provider }: { provider: PokemonProvider }) {
  if (provider === "oauth_apple") return (
    <svg className="size-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M17.1 12.6c0-2.4 2-3.7 2.1-3.8a4.6 4.6 0 0 0-3.7-2c-1.6-.2-3 1-3.8 1s-1.9-.9-3.2-.9C6.9 7 5.2 8 4.3 9.6c-1.8 3.2-.5 8 1.3 10.5.8 1.3 1.7 2.6 3 2.5 1.2 0 1.7-.8 3.3-.8s2 .8 3.3.8 2.2-1.2 3-2.5a11 11 0 0 0 1.5-3.1c-.1-.1-2.6-1-2.6-4.4ZM14.7 5c.8-.9 1.3-2.1 1.2-3.4a5.1 5.1 0 0 0-3.3 1.7c-.7.8-1.3 2.1-1.2 3.3 1.2.1 2.5-.6 3.3-1.6Z"/>
    </svg>
  );
  return (
    <svg className="size-[18px]" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2q0-.96-.16-1.84H9v3.48h4.84a4.13 4.13 0 0 1-1.8 2.72v2.26h2.91c1.71-1.57 2.69-3.89 2.69-6.62Z"/>
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.81 5.95-2.18l-2.91-2.26c-.8.54-1.83.86-3.04.86a5.39 5.39 0 0 1-5.05-3.73h-3v2.33A9 9 0 0 0 9 18Z"/>
      <path fill="#FBBC05" d="M3.95 10.69a5.44 5.44 0 0 1 0-3.38V4.98h-3a9 9 0 0 0 0 8.04Z"/>
      <path fill="#EA4335" d="M9 3.58a4.89 4.89 0 0 1 3.44 1.35l2.58-2.58A8.66 8.66 0 0 0 9 0 9 9 0 0 0 .95 4.98l3 2.33A5.39 5.39 0 0 1 9 3.58Z"/>
    </svg>
  );
}

export function SocialSignIn({ next, disabled }: { next: string; disabled?: boolean }) {
  const clerk = useClerk();
  const { signIn } = useSignIn();
  const [providers, setProviders] = useState<PokemonProvider[]>([]);
  const [busy, setBusy] = useState<PokemonProvider | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!clerk.loaded || !clerk.frontendApi) return;
    const ctrl = new AbortController();
    const timeout = window.setTimeout(() => ctrl.abort(), 5000);
    void fetch("https://" + clerk.frontendApi + "/v1/environment", {
      credentials: "omit", redirect: "error", signal: ctrl.signal, cache: "no-store", referrerPolicy: "no-referrer",
    }).then(async (res) => {
      if (!res.ok) return;
      const enabled = availableProviders(await res.json());
      if (!ctrl.signal.aborted) setProviders(enabled);
    }).catch(() => { /* Email remains available when discovery fails. */ });
    return () => { clearTimeout(timeout); ctrl.abort(); };
  }, [clerk.loaded, clerk.frontendApi]);

  useEffect(() => {
    if (!busy) return;
    const cancel = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      endSocialLogin();
      setBusy(null);
    };
    window.addEventListener("pageshow", cancel);
    return () => window.removeEventListener("pageshow", cancel);
  }, [busy]);

  async function start(provider: PokemonProvider) {
    if (!signIn || disabled || busy) return;
    setBusy(provider);
    setFailed(false);
    try {
      const target = startSocialLogin(next, provider);
      track("pokemon_social_start", { provider });
      const { error } = await signIn.sso({ strategy: provider, redirectUrl: target, redirectCallbackUrl: target });
      if (error) throw error;
    } catch {
      endSocialLogin();
      track("pokemon_social_error", { provider });
      setFailed(true);
      setBusy(null);
    }
  }

  if (!providers.length || !clerk.loaded || !signIn) return null;
  return (
    <div className="mb-3 space-y-2">
      {providers.map((provider) => (
        <button type="button" key={provider} onClick={() => void start(provider)}
          className="btn btn-ghost min-h-11 w-full gap-2.5" disabled={!!busy || disabled} aria-busy={busy === provider}>
          {busy === provider ? <span className="spinner" aria-hidden="true" /> : <ProviderIcon provider={provider} />}
          Continue with {socialNames[provider]}
        </button>
      ))}
      {failed && <p role="alert" className="text-sm text-bad">Sign-in failed. Try email below.</p>}
      <div className="flex items-center gap-3 pt-1 text-xs text-ink-3">
        <span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}
